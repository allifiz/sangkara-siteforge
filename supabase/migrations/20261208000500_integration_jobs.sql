begin;

create function siteforge_private.enqueue(p_project uuid, p_key text, p_payload jsonb)
returns uuid language plpgsql set search_path = '' as $$
declare job siteforge_private.jobs;
begin
  insert into siteforge_private.jobs (project_id, idempotency_key, schema_version, kind, payload, max_attempts)
    values (p_project, p_key, 1, p_payload->>'kind', p_payload,
      case when p_payload->>'kind' = 'publish_preview' then 9 else 3 end)
    on conflict (project_id, idempotency_key) do nothing returning * into job;
  if not found then
    select * into strict job from siteforge_private.jobs
      where project_id = p_project and idempotency_key = p_key;
    if job.payload is distinct from p_payload then
      raise exception using errcode = '23505', message = 'Idempotency conflict';
    end if;
  end if;
  return job.id;
end $$;

create function public.siteforge_enqueue(p_project uuid, p_key text, p_payload jsonb)
returns uuid language sql security definer set search_path = '' as $$
  select siteforge_private.enqueue(p_project, p_key, p_payload)
$$;

create function public.siteforge_enqueue_publication(p_actor uuid, p_project uuid, p_preview uuid, p_key text)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.staff_accounts s
    join public.project_members m on m.user_id = s.user_id
    join public.previews p on p.project_id = m.project_id
    where s.user_id = p_actor and m.role = 'staff' and m.project_id = p_project and p.id = p_preview
    for share of s, m, p;
  if not found then return null; end if;
  return siteforge_private.enqueue(p_project, p_key, jsonb_build_object('kind', 'publish_preview', 'previewId', p_preview));
end $$;

create function siteforge_private.retry_delay(p_attempt integer)
returns interval language sql immutable set search_path = '' as $$
  select make_interval(secs => power(2, least(p_attempt, 8)))
$$;

create function siteforge_private.lease_json(job siteforge_private.jobs)
returns jsonb language sql stable set search_path = '' set timezone = 'UTC' as $$
  select jsonb_build_object('id', job.id, 'token', job.lease_token,
    'expiresAt', job.lease_expires_at, 'attempt', job.attempt,
    'request', jsonb_build_object('projectId', job.project_id, 'schemaVersion', job.schema_version,
      'idempotencyKey', job.idempotency_key, 'payload', job.payload))
$$;

create function public.siteforge_claim(p_kinds text[], p_seconds integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare job siteforge_private.jobs;
begin
  if p_seconds is null or p_seconds not between 1 and 3600 then raise exception 'Invalid lease duration'; end if;

  with expired as (
    select id from siteforge_private.jobs
      where state = 'running' and kind = any(p_kinds) and lease_expires_at <= clock_timestamp()
      order by lease_expires_at, id limit 100 for update skip locked
  )
  update siteforge_private.jobs j set
    state = case when attempt < max_attempts then 'queued' else 'failed' end,
    available_at = lease_expires_at + siteforge_private.retry_delay(attempt),
    lease_token = null, lease_expires_at = null, error_code = 'LEASE_EXPIRED'
    from expired where j.id = expired.id;

  select * into job from siteforge_private.jobs
    where state = 'queued' and available_at <= clock_timestamp() and kind = any(p_kinds)
      and attempt < max_attempts
    order by available_at, id limit 1 for update skip locked;
  if not found then return null; end if;

  update siteforge_private.jobs set state = 'running', attempt = attempt + 1,
    lease_token = gen_random_uuid(), lease_expires_at = clock_timestamp() + make_interval(secs => p_seconds)
    where id = job.id returning * into job;
  return siteforge_private.lease_json(job);
end $$;

create function public.siteforge_renew(p_id uuid, p_token uuid, p_seconds integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare job siteforge_private.jobs;
begin
  if p_seconds is null or p_seconds not between 1 and 3600 then raise exception 'Invalid lease duration'; end if;
  perform 1 from siteforge_private.jobs where id = p_id for update;
  update siteforge_private.jobs set lease_expires_at = clock_timestamp() + make_interval(secs => p_seconds)
    where id = p_id and state = 'running' and lease_token = p_token and lease_expires_at > clock_timestamp()
    returning * into job;
  if not found then return null; end if;
  return siteforge_private.lease_json(job);
end $$;

create function public.siteforge_fail(p_id uuid, p_token uuid, p_code text, p_retry boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_code is null or p_code !~ '^[A-Z][A-Z0-9_]{0,63}$' then raise exception 'Invalid failure code'; end if;
  perform 1 from siteforge_private.jobs where id = p_id for update;
  update siteforge_private.jobs set
    state = case when p_retry and attempt < max_attempts then 'queued' else 'failed' end,
    available_at = clock_timestamp() + siteforge_private.retry_delay(attempt),
    lease_token = null, lease_expires_at = null, error_code = p_code
    where id = p_id and state = 'running' and lease_token = p_token and lease_expires_at > clock_timestamp();
  return found;
end $$;

create function public.siteforge_complete(p_id uuid, p_token uuid, p_result jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare
  job siteforge_private.jobs;
  item jsonb;
  position_index integer;
  version integer;
begin
  select * into job from siteforge_private.jobs where id = p_id for update;
  if not found or job.state <> 'running' or job.lease_token is distinct from p_token
    or job.lease_expires_at <= clock_timestamp() then
    return 'lease_lost';
  end if;
  if job.kind is distinct from p_result->>'kind' then raise exception 'Result kind mismatch'; end if;

  case job.kind
    when 'analyze' then
      version := (job.payload->>'sourceVersion')::integer;
      perform 1 from public.projects where id = job.project_id and source_version = version for update;
      if not found then raise exception using errcode = '23505', message = 'Source version changed'; end if;
      insert into public.analyses as a (project_id, source_version, result)
        values (job.project_id, version, p_result->'analysis')
        on conflict (project_id, source_version) do update set result = excluded.result
          where a.result = excluded.result;
      if not found then raise exception using errcode = '23505', message = 'Analysis conflict'; end if;

    when 'generate_concepts' then
      if jsonb_array_length(p_result->'concepts') is distinct from 3 then raise exception 'Expected three concepts'; end if;
      for item, position_index in select value, ordinality from jsonb_array_elements(p_result->'concepts') with ordinality
      loop
        if job.project_id is distinct from (item->>'projectId')::uuid
          or (job.payload->>'analysisId')::uuid is distinct from (item->>'analysisId')::uuid then
          raise exception 'Concept references do not match job';
        end if;
        insert into public.concepts as c (id, project_id, analysis_id, position, name, specification)
          values ((item->>'id')::uuid, job.project_id, (job.payload->>'analysisId')::uuid, position_index,
            item->>'name', item->'specification')
          on conflict (project_id, analysis_id, position) do update set specification = excluded.specification
            where c.id = excluded.id and c.name = excluded.name and c.specification = excluded.specification;
        if not found then raise exception using errcode = '23505', message = 'Concept conflict'; end if;
      end loop;

    when 'render_preview' then
      item := p_result->'artifact';
      if job.project_id is distinct from (item->>'projectId')::uuid
        or (job.payload->>'conceptId')::uuid is distinct from (item->>'conceptId')::uuid
        or (job.payload->>'approvedContentId')::uuid is distinct from (item->>'approvedContentId')::uuid then
        raise exception 'Artifact references do not match job';
      end if;
      insert into public.previews as p (project_id, concept_id, approved_content_id, artifact_key, artifact_sha256)
        values (job.project_id, (job.payload->>'conceptId')::uuid, (job.payload->>'approvedContentId')::uuid,
          item->>'artifactKey', item->>'sha256')
        on conflict (project_id, concept_id, approved_content_id) do update set artifact_key = excluded.artifact_key
          where p.artifact_key = excluded.artifact_key and p.artifact_sha256 = excluded.artifact_sha256;
      if not found then raise exception using errcode = '23505', message = 'Artifact conflict'; end if;

    when 'publish_preview' then
      item := p_result->'deployment';
      if nullif(item->>'deploymentId', '') is null or nullif(item->>'url', '') is null then
        raise exception 'Invalid deployment';
      end if;
      update public.previews set deployment_id = item->>'deploymentId', url = item->>'url'
        where project_id = job.project_id and id = (job.payload->>'previewId')::uuid
          and (deployment_id is null or (deployment_id = item->>'deploymentId' and url = item->>'url'));
      if not found then raise exception using errcode = '23505', message = 'Preview missing or deployment conflict'; end if;
  end case;

  update siteforge_private.jobs set state = 'succeeded', lease_token = null, lease_expires_at = null, error_code = null
    where id = p_id and state = 'running' and lease_token = p_token and lease_expires_at > clock_timestamp();
  -- The exception block creates a subtransaction. Roll back domain writes on final fence failure.
  if not found then raise sqlstate 'SF001'; end if;
  return 'committed';
exception when sqlstate 'SF001' then
  return 'lease_lost';
end $$;

create function public.siteforge_job_state(p_id uuid)
returns text language sql security definer set search_path = '' as $$
  select state from siteforge_private.jobs where id = p_id
$$;

create function public.siteforge_publication_input(p_id uuid, p_token uuid)
returns jsonb language sql security definer set search_path = '' as $$
  select jsonb_build_object(
    'artifact', jsonb_build_object('projectId', p.project_id, 'conceptId', p.concept_id,
      'approvedContentId', p.approved_content_id, 'artifactKey', p.artifact_key, 'sha256', p.artifact_sha256),
    'approvedContent', c.content,
    'deployment', case when p.deployment_id is not null then
      jsonb_build_object('deploymentId', p.deployment_id, 'url', p.url) end)
  from siteforge_private.jobs j
  join public.previews p on p.project_id = j.project_id and p.id = (j.payload->>'previewId')::uuid
  join public.approved_preview_content c on c.project_id = p.project_id and c.id = p.approved_content_id
  where j.id = p_id and j.kind = 'publish_preview' and j.state = 'running'
    and j.lease_token = p_token and j.lease_expires_at > clock_timestamp()
$$;

create table siteforge_private.deployment_operations (
  operation_id text primary key check (operation_id ~ '^[0-9a-f]{64}$')
);
alter table siteforge_private.deployment_operations enable row level security;

create function public.siteforge_reserve_deployment(p_id uuid, p_token uuid, p_operation text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare job siteforge_private.jobs;
begin
  select * into job from siteforge_private.jobs where id = p_id for update;
  if not found or job.kind <> 'publish_preview' or job.state <> 'running'
    or job.lease_token is distinct from p_token or job.lease_expires_at <= clock_timestamp() then
    return null;
  end if;
  insert into siteforge_private.deployment_operations values (p_operation) on conflict do nothing;
  if not found then return false; end if;
  if job.lease_expires_at <= clock_timestamp() then raise sqlstate 'SF001'; end if;
  return true;
exception when sqlstate 'SF001' then
  return null;
end $$;

revoke all on function siteforge_private.enqueue(uuid, text, jsonb),
  siteforge_private.retry_delay(integer), siteforge_private.lease_json(siteforge_private.jobs)
  from public, anon, authenticated;

revoke all on function public.siteforge_enqueue(uuid, text, jsonb),
  public.siteforge_enqueue_publication(uuid, uuid, uuid, text), public.siteforge_claim(text[], integer),
  public.siteforge_renew(uuid, uuid, integer), public.siteforge_fail(uuid, uuid, text, boolean),
  public.siteforge_complete(uuid, uuid, jsonb), public.siteforge_job_state(uuid),
  public.siteforge_publication_input(uuid, uuid), public.siteforge_reserve_deployment(uuid, uuid, text)
  from public, anon, authenticated;

grant execute on function public.siteforge_enqueue(uuid, text, jsonb),
  public.siteforge_enqueue_publication(uuid, uuid, uuid, text), public.siteforge_claim(text[], integer),
  public.siteforge_renew(uuid, uuid, integer), public.siteforge_fail(uuid, uuid, text, boolean),
  public.siteforge_complete(uuid, uuid, jsonb), public.siteforge_job_state(uuid),
  public.siteforge_publication_input(uuid, uuid), public.siteforge_reserve_deployment(uuid, uuid, text)
  to service_role;

commit;
