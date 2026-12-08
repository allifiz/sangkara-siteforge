begin;

-- Extend the private durable queue. Generation work is claimed only by its own RPC.
alter table siteforge_private.jobs drop constraint jobs_kind_check,
  add constraint jobs_kind_check check (kind in
    ('analyze', 'generate_concepts', 'render_preview', 'publish_preview', 'codex_cloud'));

create table siteforge_private.generation_tasks (
  id uuid primary key references siteforge_private.jobs(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  requested_by uuid not null,
  approved_content_id uuid not null,
  parent_task_id uuid,
  repository text not null,
  source_root text not null check (source_root ~ '^[a-zA-Z0-9_-]+(/[a-zA-Z0-9_-]+)*$'),
  base_commit text not null check (base_commit ~ '^[a-f0-9]{40}$'),
  brief jsonb not null check (jsonb_typeof(brief) = 'object'),
  state text not null default 'queued' check (state in
    ('queued','running','reconciling','validating','succeeded','failed','cancel_requested','canceled')),
  created_at timestamptz not null default clock_timestamp(),
  unique (project_id, id),
  foreign key (project_id, approved_content_id) references public.approved_preview_content(project_id, id),
  foreign key (project_id, parent_task_id) references siteforge_private.generation_tasks(project_id, id)
);

create table siteforge_private.generation_attempts (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references siteforge_private.generation_tasks(id) on delete cascade,
  number integer not null check (number > 0),
  state text not null check (state in
    ('running','reconciling','validating','succeeded','failed','cancel_requested','canceled')),
  repository text not null,
  base_commit text not null check (base_commit ~ '^[a-f0-9]{40}$'),
  branch text not null,
  thread_id uuid,
  thread_observed_at timestamptz,
  event_cursor integer not null default 0 check (event_cursor between 0 and 2000),
  launch_reserved boolean not null default false,
  launch_outcome jsonb,
  terminal_status jsonb,
  verified_source jsonb,
  observed_source jsonb,
  artifact jsonb,
  delivery jsonb,
  resolution_code text,
  created_at timestamptz not null default clock_timestamp(),
  unique (task_id, number),
  unique (repository, branch),
  check (branch = 'siteforge/generation/' || task_id::text || '/' || id::text),
  check ((thread_id is null) = (thread_observed_at is null))
);

create table siteforge_private.generation_events (
  attempt_id uuid not null references siteforge_private.generation_attempts(id) on delete cascade,
  sequence integer not null check (sequence > 0),
  observed_at timestamptz not null,
  event jsonb not null,
  primary key (attempt_id, sequence)
);
alter table siteforge_private.generation_tasks enable row level security;
alter table siteforge_private.generation_attempts enable row level security;
alter table siteforge_private.generation_events enable row level security;
create index generation_slots_idx on siteforge_private.generation_tasks (project_id, state);

create function public.siteforge_generation_enqueue(
  p_actor uuid, p_project uuid, p_snapshot uuid, p_parent uuid, p_key text,
  p_repository text, p_base text, p_concept uuid, p_root text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare task_id uuid;
declare saved_brief jsonb;
begin
  perform 1 from public.staff_accounts s
    join public.project_members m on s.user_id = m.user_id
    join public.approved_preview_content c on c.project_id = m.project_id
    where m.user_id = p_actor and m.role = 'staff' and c.project_id = p_project and c.id = p_snapshot
      and c.approved_by is not null
    for share of s, m, c;
  if not found or (p_parent is not null and not exists (
    select from siteforge_private.generation_tasks where project_id = p_project and id = p_parent
  )) then return null; end if;

  select jsonb_build_object('conceptId', c.id, 'specification', c.specification, 'title', c.name)
    into saved_brief from public.concepts c where c.project_id = p_project and c.id = p_concept for share;
  if not found then return null; end if;
  task_id := siteforge_private.enqueue(p_project, p_key, jsonb_build_object(
    'kind', 'codex_cloud', 'actor', p_actor, 'snapshot', p_snapshot, 'parent', p_parent,
    'repository', p_repository, 'base', p_base, 'concept', p_concept, 'root', p_root));
  insert into siteforge_private.generation_tasks (id, project_id, requested_by, approved_content_id,
    parent_task_id, repository, base_commit, brief, source_root)
    values (task_id, p_project, p_actor, p_snapshot, p_parent, p_repository, p_base, saved_brief, p_root)
    on conflict (id) do nothing;
  return task_id;
end $$;

create function siteforge_private.generation_lease(p_id uuid)
returns jsonb language sql stable set search_path = '' set timezone = 'UTC' as $$
  select jsonb_build_object(
    'token', j.lease_token, 'expiresAt', j.lease_expires_at,
    'task', jsonb_build_object('id', t.id, 'projectId', t.project_id, 'requestedBy', t.requested_by,
      'approvedContentId', t.approved_content_id, 'parentTaskId', t.parent_task_id,
      'provider', 'codex_cloud', 'state', t.state, 'createdAt', t.created_at),
    'attempt', jsonb_build_object('id', a.id, 'taskId', a.task_id, 'number', a.number,
      'state', a.state, 'repository', a.repository, 'baseCommit', a.base_commit, 'branch', a.branch,
      'createdAt', a.created_at))
  from siteforge_private.jobs j join siteforge_private.generation_tasks t on t.id = j.id
  join siteforge_private.generation_attempts a on a.task_id = j.id and a.number = j.attempt
  where j.id = p_id
$$;

create function public.siteforge_generation_claim(p_global integer, p_project integer, p_seconds integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare job siteforge_private.jobs;
declare attempt_id uuid;
declare phase text;
begin
  if p_global is null or p_global not between 1 and 100 or p_project is null or p_project not between 1 and 100
    or p_seconds is null or p_seconds not between 1 and 3600 then raise exception 'Invalid worker limits'; end if;
  -- Serialize admission only. Every later mutation locks its own jobs row.
  perform pg_advisory_xact_lock(195384427, 50010);
  select j.* into job from siteforge_private.jobs j
    join siteforge_private.generation_tasks t on t.id = j.id
    where ((j.state = 'queued' and j.available_at <= clock_timestamp())
      or (j.state = 'running' and j.lease_expires_at <= clock_timestamp()))
      and (t.state in ('running','reconciling','validating','cancel_requested')
        or (t.state = 'queued' and j.attempt < j.max_attempts
          and (select count(*) from siteforge_private.generation_tasks
            where state in ('running','reconciling','validating','cancel_requested')) < p_global
          and (select count(*) from siteforge_private.generation_tasks g
            where g.project_id = t.project_id and g.state in ('running','reconciling','validating','cancel_requested')) < p_project))
    order by (t.state = 'queued'), j.available_at, j.id
    limit 1 for update of j skip locked;
  if not found then return null; end if;
  select state into strict phase from siteforge_private.generation_tasks where id = job.id;
  if phase = 'queued' then
    attempt_id := gen_random_uuid();
    insert into siteforge_private.generation_attempts (id, task_id, number, state, repository, base_commit, branch)
      select attempt_id, id, job.attempt + 1, 'running', repository, base_commit,
        'siteforge/generation/' || id::text || '/' || attempt_id::text
      from siteforge_private.generation_tasks where id = job.id;
    phase := 'running';
    job.attempt := job.attempt + 1;
  elsif phase = 'running' and exists (select from siteforge_private.generation_attempts
    where task_id = job.id and number = job.attempt and launch_reserved) then
    -- The previous observer may have submitted, even without a thread.
    phase := 'reconciling';
  end if;

  update siteforge_private.generation_tasks set state = phase where id = job.id;
  update siteforge_private.generation_attempts set state = phase where task_id = job.id and number = job.attempt;
  update siteforge_private.jobs j set state = 'running', attempt = job.attempt,
    lease_token = gen_random_uuid(), lease_expires_at = clock_timestamp() + make_interval(secs => p_seconds)
    where j.id = job.id;
  return siteforge_private.generation_lease(job.id);
end $$;

create function siteforge_private.generation_lock(p_id uuid, p_token uuid)
returns siteforge_private.jobs language plpgsql set search_path = '' as $$
declare job siteforge_private.jobs;
begin
  select * into job from siteforge_private.jobs where id = p_id and kind = 'codex_cloud' for update;
  if not found or job.state <> 'running' or job.lease_token is distinct from p_token
    or job.lease_expires_at <= clock_timestamp() then raise sqlstate 'SF001' using message = 'Generation lease lost'; end if;
  return job;
end $$;

create function public.siteforge_generation_renew(p_id uuid, p_token uuid, p_seconds integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_seconds is null or p_seconds not between 1 and 3600 then raise exception 'Invalid lease duration'; end if;
  perform siteforge_private.generation_lock(p_id, p_token);
  update siteforge_private.jobs set lease_expires_at = clock_timestamp() + make_interval(secs => p_seconds)
    where id = p_id and lease_expires_at > clock_timestamp();
  if not found then raise sqlstate 'SF001'; end if;
  return siteforge_private.generation_lease(p_id);
end $$;

create function public.siteforge_generation_context(p_id uuid, p_token uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare job siteforge_private.jobs;
begin
  job := siteforge_private.generation_lock(p_id, p_token);
  return (select jsonb_build_object('approvedContent', c.content, 'brief', t.brief,
      'launchOutcome', a.launch_outcome, 'source', a.verified_source, 'threadId', a.thread_id, 'launchReserved', a.launch_reserved,
      'terminalStatus', a.terminal_status, 'sourceRoot', t.source_root,
      'authorized', exists(select from public.staff_accounts s join public.project_members m on m.user_id = s.user_id
        where s.user_id = t.requested_by and m.project_id = t.project_id and m.role = 'staff'))
    from siteforge_private.generation_tasks t
    join public.approved_preview_content c on c.project_id = t.project_id and c.id = t.approved_content_id
    join siteforge_private.generation_attempts a on a.task_id = t.id and a.number = job.attempt
    where t.id = p_id and c.approved_by is not null);
end $$;

create function public.siteforge_generation_event(p_id uuid, p_token uuid, p_event jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare job siteforge_private.jobs;
declare observed uuid;
declare a siteforge_private.generation_attempts;
declare stamp timestamptz := clock_timestamp();
begin
  job := siteforge_private.generation_lock(p_id, p_token);
  select * into strict a from siteforge_private.generation_attempts where task_id = p_id and number = job.attempt;
  if a.state not in ('running','cancel_requested') or not a.launch_reserved then raise exception 'Attempt is not observing'; end if;
  if p_event->>'kind' = 'thread_observed' and p_event = jsonb_build_object('kind','thread_observed','threadId',p_event->>'threadId') then
    observed := (p_event->>'threadId')::uuid;
    if observed is null then raise exception 'Missing thread'; end if;
    if a.thread_id = observed then return; end if;
    if a.thread_id is not null then raise exception 'Conflicting thread'; end if;
  elsif (p_event->>'kind' = 'activity' and p_event->>'stage' in
    ('turn_started','working','command','file_change','turn_completed','turn_failed')
    and p_event = jsonb_build_object('kind','activity','stage',p_event->>'stage')) is not true then
    raise exception 'Invalid activity event';
  end if;

  insert into siteforge_private.generation_events values (a.id, a.event_cursor + 1, stamp, p_event);
  update siteforge_private.generation_attempts set event_cursor = a.event_cursor + 1,
    thread_id = coalesce(observed, thread_id),
    thread_observed_at = case when observed is not null then stamp else thread_observed_at end
    where id = a.id;
  perform siteforge_private.generation_lock(p_id, p_token);
end $$;

create function public.siteforge_generation_arm(p_id uuid, p_token uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare job siteforge_private.jobs;
declare armed boolean;
begin
  job := siteforge_private.generation_lock(p_id, p_token);
  perform 1 from siteforge_private.generation_tasks t
    join public.staff_accounts s on s.user_id = t.requested_by
    join public.project_members m on m.user_id = s.user_id and m.project_id = t.project_id
    where t.id = p_id and m.role = 'staff' for share of s, m;
  if not found then return false; end if;
  update siteforge_private.generation_attempts set launch_reserved = true
    where task_id = p_id and number = job.attempt and state = 'running' and not launch_reserved;
  armed := found;
  perform siteforge_private.generation_lock(p_id, p_token);
  return armed;
end $$;

create function public.siteforge_generation_transition(
  p_id uuid, p_token uuid, p_action text, p_data jsonb
) returns void language plpgsql security definer set search_path = '' as $$
declare job siteforge_private.jobs;
declare a siteforge_private.generation_attempts;
declare phase text;
declare queue_state text := 'queued';
declare delay_seconds integer := 30;
declare code text;
declare completed boolean;
begin
  job := siteforge_private.generation_lock(p_id, p_token);
  select * into strict a from siteforge_private.generation_attempts where task_id = p_id and number = job.attempt;
  phase := a.state;
  completed := a.thread_id is not null and (
    (a.launch_outcome->>'kind' = 'reported_complete' and a.thread_id = (a.launch_outcome->>'threadId')::uuid)
    or (a.terminal_status->>'state' = 'completed' and a.thread_id = (a.terminal_status->>'threadId')::uuid)
  ) is true;
  case p_action
    when 'preflight' then
      if phase <> 'running' or a.launch_reserved
        or coalesce(p_data->>'reason','') not in ('context_denied','branch_exists','mapping_denied','preflight_unavailable')
      then raise exception 'Invalid preflight transition'; end if;
      phase := 'failed'; queue_state := 'failed'; code := p_data->>'reason';
      if code = 'preflight_unavailable' and job.attempt < job.max_attempts then
        phase := 'queued'; queue_state := 'queued';
        delay_seconds := extract(epoch from siteforge_private.retry_delay(job.attempt))::integer;
      end if;

    when 'launch' then
      if phase not in ('running','cancel_requested') or not a.launch_reserved or a.launch_outcome is not null
        then raise exception 'Launch outcome already observed'; end if;
      if p_data->>'kind' = 'not_started' and a.event_cursor = 0 then
        phase := 'failed'; queue_state := 'failed';
        if a.state = 'cancel_requested' then phase := 'canceled';
        elsif p_data->>'reason' in ('version_unavailable','spawn_failed','aborted') and job.attempt < job.max_attempts then
          phase := 'queued'; queue_state := 'queued';
          delay_seconds := extract(epoch from siteforge_private.retry_delay(job.attempt))::integer;
        end if;
      elsif p_data->>'kind' = 'reported_complete' and a.thread_id is not null
        and a.thread_id = (p_data->>'threadId')::uuid and exists (
          select from siteforge_private.generation_events where attempt_id = a.id
            and event = '{"kind":"activity","stage":"turn_completed"}'
        ) and not exists (
          select from siteforge_private.generation_events where attempt_id = a.id
            and event = '{"kind":"activity","stage":"turn_failed"}'
        ) then
        phase := case when phase = 'cancel_requested' then phase else 'reconciling' end;
        delay_seconds := 0;
      else
        phase := case when phase = 'cancel_requested' then phase else 'reconciling' end;
        if p_data->>'kind' is distinct from 'reconciliation_required' then
          p_data := jsonb_build_object('kind','reconciliation_required','reason','incomplete_stream',
            'threadId', p_data->>'threadId');
        end if;
        -- Recover a safe thread observation that could not be written during streaming.
        if a.thread_id is null and a.event_cursor < 2000 and p_data->>'threadId' is not null then
          perform public.siteforge_generation_event(p_id, p_token,
            jsonb_build_object('kind','thread_observed','threadId',p_data->>'threadId'));
        end if;
      end if;
      update siteforge_private.generation_attempts set launch_outcome = p_data where id = a.id;

    when 'wait' then
      if phase not in ('reconciling','validating','cancel_requested') then raise exception 'Cannot defer this attempt'; end if;
      code := 'reconciliation_required';
      if p_data <> '{}'::jsonb then
        if p_data->>'repository' is distinct from a.repository or p_data->>'name' is distinct from a.branch
          or p_data->>'baseCommit' is distinct from a.base_commit then raise exception 'Observed source mismatch'; end if;
        update siteforge_private.generation_attempts set observed_source = p_data where id = a.id;
      end if;

    when 'terminal_status' then
      if phase not in ('reconciling','cancel_requested') or a.terminal_status is not null or completed
        or a.thread_id is null or a.thread_id is distinct from (p_data->>'threadId')::uuid
        or coalesce(p_data->>'state','') not in ('completed','failed','canceled')
      then raise exception 'Invalid terminal observation'; end if;
      update siteforge_private.generation_attempts set terminal_status = p_data where id = a.id;
      if phase = 'cancel_requested' or p_data->>'state' = 'canceled' then
        phase := 'canceled'; queue_state := 'failed';
      elsif p_data->>'state' = 'failed' then
        phase := 'failed'; queue_state := 'failed'; code := 'remote_failed';
      else
        phase := 'reconciling'; delay_seconds := 0;
      end if;

    when 'source' then
      if phase not in ('reconciling','validating') or not completed
        or p_data->>'repository' is distinct from a.repository or p_data->>'name' is distinct from a.branch
        or p_data->>'baseCommit' is distinct from a.base_commit
        or coalesce(p_data->>'commit','') !~ '^[0-9a-f]{40}$' or p_data->>'commit' = a.base_commit
        or (a.verified_source is not null and a.verified_source->>'commit' is distinct from p_data->>'commit')
      then raise exception 'Source is not supported by durable launch evidence'; end if;
      update siteforge_private.generation_attempts set verified_source = coalesce(verified_source, p_data) where id = a.id;
      phase := 'validating'; delay_seconds := 0;

    when 'reject_source' then
      if phase <> 'reconciling' or not completed
        then raise exception 'Cannot reject an unresolved launch'; end if;
      phase := 'failed'; queue_state := 'failed'; code := 'source_rejected';

    when 'deny_validation' then
      if phase <> 'validating' then raise exception 'Attempt is not validating'; end if;
      phase := 'failed'; queue_state := 'failed'; code := 'validation_authorization_denied';

    when 'validated' then
      if phase <> 'validating' or a.verified_source is null or p_data->'source' is distinct from a.verified_source
        or (p_data->>'attemptId')::uuid is distinct from a.id
        or (p_data->>'projectId')::uuid is distinct from job.project_id
      then raise exception 'Artifact does not match verified source'; end if;
      if p_data#>>'{validation,security}' = 'passed' and p_data#>>'{validation,build}' = 'passed'
        and p_data#>>'{validation,responsive}' = 'passed' then
        phase := 'succeeded'; queue_state := 'succeeded';
      else
        phase := 'failed'; queue_state := 'failed'; code := 'validation_failed';
      end if;
      update siteforge_private.generation_attempts set artifact = p_data,
        delivery = jsonb_build_object('state','withheld','artifactId',p_data->>'id','reason',
          case when code = 'validation_failed' then 'validation_failed'
            when p_data#>>'{validation,policyVersion}' = 'fixture-only-v1' then 'policy_denied'
            else 'approval_required' end)
        where id = a.id;

    when 'cancel_observed' then
      if phase <> 'cancel_requested' or (a.launch_reserved and not completed)
      then raise exception 'Remote termination is unconfirmed'; end if;
      phase := 'canceled'; queue_state := 'failed';
    else raise exception 'Invalid generation transition';
  end case;

  update siteforge_private.generation_tasks set state = phase where id = p_id;
  update siteforge_private.generation_attempts set state = case when phase = 'queued' then 'failed' else phase end,
    resolution_code = code where id = a.id;
  update siteforge_private.jobs set state = queue_state, lease_token = null, lease_expires_at = null,
    available_at = clock_timestamp() + make_interval(secs => delay_seconds)
    where id = p_id and state = 'running' and lease_token = p_token and lease_expires_at > clock_timestamp();
  if not found then raise sqlstate 'SF001'; end if;
end $$;

create function public.siteforge_generation_cancel(p_actor uuid, p_project uuid, p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare phase text;
begin
  perform 1 from public.staff_accounts s join public.project_members m on m.user_id = s.user_id
    where s.user_id = p_actor and m.project_id = p_project and m.role = 'staff' for share of s, m;
  if not found then return false; end if;
  perform 1 from siteforge_private.jobs where id = p_id and project_id = p_project and kind = 'codex_cloud' for update;
  if not found then return false; end if;
  select state into strict phase from siteforge_private.generation_tasks where id = p_id;
  if phase = 'queued' then
    update siteforge_private.generation_tasks set state = 'canceled' where id = p_id;
    update siteforge_private.jobs set state = 'failed' where id = p_id;
  elsif phase in ('running','reconciling','validating') then
    update siteforge_private.generation_tasks set state = 'cancel_requested' where id = p_id;
    update siteforge_private.generation_attempts set state = 'cancel_requested' where id = (
      select id from siteforge_private.generation_attempts where task_id = p_id order by number desc limit 1);
  end if;
  return true;
end $$;

create function public.siteforge_generation_progress(
  p_actor uuid, p_project uuid, p_id uuid, p_attempt uuid, p_after integer
) returns jsonb language sql stable security definer set search_path = '' set timezone = 'UTC' as $$
  select jsonb_build_object(
    'id', t.id, 'state', t.state, 'parentTaskId', t.parent_task_id,
    'attemptId', a.id, 'attemptNumber', a.number, 'source', a.verified_source, 'delivery', a.delivery,
    'resolutionCode', a.resolution_code, 'validation', a.artifact->'validation',
    'events', coalesce((select jsonb_agg(jsonb_build_object(
       'sequence', page.sequence, 'observedAt', page.observed_at, 'stage', page.event->>'stage') order by page.sequence)
     from (select e.sequence, e.observed_at, e.event from siteforge_private.generation_events e
       where e.attempt_id = a.id and e.event->>'kind' = 'activity'
       and e.sequence > case when p_attempt = a.id then greatest(p_after,0) else 0 end
       order by e.sequence limit 100) page), '[]'::jsonb))
  from siteforge_private.generation_tasks t
    join public.staff_accounts s on s.user_id = p_actor
    join public.project_members m on m.user_id = s.user_id and m.project_id = t.project_id
    left join lateral (select * from siteforge_private.generation_attempts
      where task_id = t.id order by number desc limit 1) a on true
  where t.id = p_id and t.project_id = p_project and m.role = 'staff'
$$;

revoke execute on function siteforge_private.generation_lease(uuid), siteforge_private.generation_lock(uuid,uuid)
  from public, anon, authenticated;
revoke execute on function public.siteforge_generation_enqueue(uuid,uuid,uuid,uuid,text,text,text,uuid,text),
  public.siteforge_generation_claim(integer,integer,integer), public.siteforge_generation_renew(uuid,uuid,integer),
  public.siteforge_generation_context(uuid,uuid), public.siteforge_generation_event(uuid,uuid,jsonb),
  public.siteforge_generation_arm(uuid,uuid),
  public.siteforge_generation_transition(uuid,uuid,text,jsonb), public.siteforge_generation_cancel(uuid,uuid,uuid),
  public.siteforge_generation_progress(uuid,uuid,uuid,uuid,integer)
  from public, anon, authenticated;
grant execute on function public.siteforge_generation_enqueue(uuid,uuid,uuid,uuid,text,text,text,uuid,text),
  public.siteforge_generation_claim(integer,integer,integer), public.siteforge_generation_renew(uuid,uuid,integer),
  public.siteforge_generation_context(uuid,uuid), public.siteforge_generation_event(uuid,uuid,jsonb),
  public.siteforge_generation_arm(uuid,uuid),
  public.siteforge_generation_transition(uuid,uuid,text,jsonb), public.siteforge_generation_cancel(uuid,uuid,uuid),
  public.siteforge_generation_progress(uuid,uuid,uuid,uuid,integer)
  to service_role;

commit;
