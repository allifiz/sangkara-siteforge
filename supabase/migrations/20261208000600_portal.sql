begin;

create table siteforge_private.portal_releases (
  preview_id uuid primary key references public.previews(id) on delete cascade,
  released_by uuid references auth.users(id) on delete set null,
  released_at timestamptz not null,
  expires_at timestamptz not null,
  revoked_at timestamptz
);

create table siteforge_private.portal_receipts (
  project_id uuid not null references public.projects(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  command text not null,
  key text not null check (char_length(key) between 1 and 200),
  input_digest bytea not null check (octet_length(input_digest) = 32),
  result jsonb not null,
  primary key (project_id, actor_id, command, key)
);

create table siteforge_private.portal_audit (
  id bigint generated always as identity primary key,
  project_id uuid not null references public.projects(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  command text not null,
  result jsonb not null,
  recorded_at timestamptz not null default clock_timestamp()
);

-- Check publication status and current rights to expose a URL every time it is projected.
create function siteforge_private.portal_live_previews(p_project uuid, p_origin text)
returns table (concept_id uuid, name text, direction text, url text)
language sql stable set search_path = ''
as $$
  select distinct on (c.id) c.id, c.name, c.specification->>'artDirection', p.url
  from public.previews p
  join siteforge_private.portal_releases r on r.preview_id = p.id
  join public.concepts c on c.project_id = p.project_id and c.id = p.concept_id
  join public.approved_preview_content a on a.project_id = p.project_id and a.id = p.approved_content_id
  where p.project_id = p_project and r.revoked_at is null and r.expires_at > statement_timestamp()
    and a.approved_by is not null and p.deployment_id is not null
    and p_origin is not null and split_part(p.url, '/', 1) || '//' || split_part(p.url, '/', 3) = p_origin
  order by c.id, r.released_at desc, p.id
$$;

-- The route verifies the session, schemas, and policy configuration before invoking this service-only RPC.
create function public.siteforge_portal(
  p_actor uuid, p_project uuid, p_command text, p_input jsonb,
  p_key text, p_origin text, p_release_hours integer, p_decisions boolean
) returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  member_role text;
  project_name text;
  target uuid;
  new_id uuid;
  outcome jsonb;
  input_digest bytea;
  prior siteforge_private.portal_receipts%rowtype;
  latest public.proposals%rowtype;
  current_proposal public.proposals%rowtype;
  next_version integer;
begin
  -- Serialize all portal mutations for a project, including send and decision races.
  if p_command not in ('read', 'openPreview') then
    perform 1 from public.projects where id = p_project for update;
  end if;

  select m.role, p.name into member_role, project_name
  from public.project_members m join public.projects p on p.id = m.project_id
  where m.project_id = p_project and m.user_id = p_actor
    and (m.role = 'client' or exists (select 1 from public.staff_accounts s where s.user_id = p_actor))
  for share of m;
  if not found then return '{"error":"NOT_FOUND"}'; end if;

  if p_command = 'openPreview' then
    select jsonb_build_object('url', l.url) into outcome
    from siteforge_private.portal_live_previews(p_project, p_origin) l
    where l.concept_id = (p_input->>'conceptId')::uuid;
    if not found then return '{"error":"NOT_FOUND"}'; end if;
    return jsonb_build_object('data', outcome);
  end if;

  if p_command = 'read' then
    select * into latest from public.proposals
    where project_id = p_project and status <> 'draft' order by version desc limit 1;

    outcome := jsonb_build_object(
      'id', p_project, 'name', project_name, 'role', member_role, 'decisionsEnabled', p_decisions,
      'concepts', coalesce((select jsonb_agg(jsonb_build_object(
        'id', l.concept_id, 'name', l.name, 'direction', coalesce(l.direction, ''),
        'previewUrl', '/api/v1/portal/' || p_project || '/previews/' || l.concept_id
      ) order by c.position, l.name, l.concept_id)
      from siteforge_private.portal_live_previews(p_project, p_origin) l
      join public.concepts c on c.id = l.concept_id), '[]'::jsonb),
      'selection', (select s.concept_id from public.client_selections s
        join siteforge_private.portal_live_previews(p_project, p_origin) l on l.concept_id = s.concept_id
        where s.project_id = p_project),
      'revisions', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.id, 'conceptId', r.concept_id, 'message', r.message, 'state', r.status, 'createdAt', r.created_at
      ) order by r.created_at desc, r.id) from public.revisions r where r.project_id = p_project
        and (member_role = 'staff' or exists (
          select 1 from siteforge_private.portal_live_previews(p_project, p_origin) l where l.concept_id = r.concept_id
        ))), '[]'::jsonb),
      'proposal', case when latest.id is not null then jsonb_build_object(
        'id', latest.id, 'version', latest.version, 'body', jsonb_build_object(
          'title', latest.body->>'title', 'scope', latest.body->>'scope',
          'investment', latest.body->>'investment', 'timeline', latest.body->>'timeline'
        ),
        'state', latest.status, 'decidedAt', latest.decided_at
      ) end
    );

    if member_role = 'staff' then
      outcome := outcome || jsonb_build_object('staff', jsonb_build_object(
        'proposals', coalesce((select jsonb_agg(jsonb_build_object(
          'id', q.id, 'version', q.version, 'body', q.body, 'state', q.status, 'decidedAt', q.decided_at
        ) order by q.version desc) from public.proposals q where q.project_id = p_project), '[]'::jsonb),
        'previews', coalesce((select jsonb_agg(jsonb_build_object(
          'id', p.id, 'name', c.name, 'published', p.deployment_id is not null,
          'released', coalesce(r.revoked_at is null and r.expires_at > clock_timestamp(), false)
        ) order by p.created_at desc, p.id)
        from public.previews p join public.concepts c on c.id = p.concept_id
        left join siteforge_private.portal_releases r on r.preview_id = p.id
        where p.project_id = p_project), '[]'::jsonb)
      ));
    end if;
    return jsonb_build_object('data', outcome);
  end if;

  if (p_command in ('selection', 'revisions', 'decision') and member_role <> 'client')
    or (p_command in ('draft', 'edit', 'send', 'approveContent', 'release', 'revoke', 'resolve') and member_role <> 'staff') then
    return '{"error":"FORBIDDEN"}';
  end if;
  if p_command = 'decision' and p_decisions is distinct from true then
    return '{"error":"FORBIDDEN"}';
  end if;

  if p_key is not null then
    input_digest := sha256(convert_to(p_input::text, 'UTF8'));
    select * into prior from siteforge_private.portal_receipts
    where project_id = p_project and actor_id = p_actor and command = p_command and key = p_key;
    if found then
      if prior.input_digest <> input_digest then return '{"error":"CONFLICT"}'; end if;
      return jsonb_build_object('data', prior.result);
    end if;
  end if;

  case p_command
    when 'selection', 'revisions' then
      target := (p_input->>'conceptId')::uuid;
      if not exists (select 1 from siteforge_private.portal_live_previews(p_project, p_origin) where concept_id = target) then
        return '{"error":"NOT_FOUND"}';
      end if;
      if p_command = 'selection' then
        insert into public.client_selections(project_id, concept_id, selected_by)
        values (p_project, target, p_actor)
        on conflict (project_id) do update set concept_id = excluded.concept_id,
          selected_by = excluded.selected_by, selected_at = clock_timestamp()
        where client_selections.concept_id <> excluded.concept_id;
        outcome := jsonb_build_object('conceptId', target);
      else
        insert into public.revisions(project_id, concept_id, requested_by, message)
        values (p_project, target, p_actor, p_input->>'message') returning id into new_id;
        outcome := jsonb_build_object('revisionId', new_id);
      end if;
    when 'draft' then
      select coalesce(max(version), 0) + 1 into next_version from public.proposals where project_id = p_project;
      insert into public.proposals(project_id, version, body)
      values (p_project, next_version, p_input->'body') returning id into new_id;
      outcome := jsonb_build_object('proposalId', new_id, 'version', next_version, 'state', 'draft');
    when 'edit', 'send', 'decision' then
      target := (p_input->>'proposalId')::uuid;
      select * into current_proposal from public.proposals where project_id = p_project and id = target for update;
      if not found or (p_command = 'decision' and current_proposal.status = 'draft') then
        return '{"error":"NOT_FOUND"}';
      end if;
      if current_proposal.version <> (p_input->>'expectedVersion')::integer then return '{"error":"CONFLICT"}'; end if;
      select * into latest from public.proposals
      where project_id = p_project and status <> 'draft' order by version desc limit 1;
      if p_command = 'decision' then
        if latest.id is distinct from target then return '{"error":"CONFLICT"}'; end if;
        if current_proposal.status <> 'sent' then
          if current_proposal.status = p_input->>'decision' and current_proposal.decided_by = p_actor then
            return jsonb_build_object('data', jsonb_build_object('proposalId', target, 'state', current_proposal.status));
          end if;
          return '{"error":"CONFLICT"}';
        end if;
        update public.proposals set status = p_input->>'decision', decided_by = p_actor,
          decided_at = clock_timestamp() where id = target returning status into current_proposal.status;
      elsif p_command = 'send' then
        if latest.id = target and current_proposal.status = 'sent' then
          return jsonb_build_object('data', jsonb_build_object('proposalId', target, 'state', 'sent'));
        end if;
        if current_proposal.status <> 'draft' or latest.version >= current_proposal.version then
          return '{"error":"CONFLICT"}';
        end if;
        update public.proposals set status = 'sent' where id = target returning status into current_proposal.status;
      else
        if current_proposal.status <> 'draft' then return '{"error":"CONFLICT"}'; end if;
        -- Increment the version on an edit so an earlier staff review cannot send changed copy.
        select max(version) + 1 into next_version from public.proposals where project_id = p_project;
        update public.proposals set body = p_input->'body', version = next_version where id = target;
        current_proposal.version := next_version;
      end if;
      outcome := jsonb_build_object('proposalId', target, 'state', current_proposal.status, 'version', current_proposal.version);
    when 'approveContent' then
      if p_input->'permissionsVerified' is distinct from 'true'::jsonb then return '{"error":"INVALID_INPUT"}'; end if;
      insert into public.approved_preview_content(project_id, content, approved_by)
      values (p_project, p_input->'content', p_actor) returning id into new_id;
      outcome := jsonb_build_object('approvedContentId', new_id);
    when 'release', 'revoke' then
      target := (p_input->>'previewId')::uuid;
      if not exists (select 1 from public.previews where project_id = p_project and id = target) then
        return '{"error":"NOT_FOUND"}';
      end if;
      if p_command = 'release' then
        if p_origin is null or p_release_hours is null or p_release_hours not between 1 and 720
          or not exists (
            select 1 from public.previews p join public.approved_preview_content a
              on a.project_id = p.project_id and a.id = p.approved_content_id
            where p.id = target and a.approved_by is not null and p.deployment_id is not null
              and split_part(p.url, '/', 1) || '//' || split_part(p.url, '/', 3) = p_origin
          ) then return '{"error":"CONFLICT"}'; end if;
        insert into siteforge_private.portal_releases(preview_id, released_by, released_at, expires_at)
        values (target, p_actor, clock_timestamp(), clock_timestamp() + make_interval(hours => p_release_hours))
        on conflict (preview_id) do update set released_by = excluded.released_by, released_at = excluded.released_at,
          expires_at = excluded.expires_at, revoked_at = null;
      else
        update siteforge_private.portal_releases set revoked_at = clock_timestamp()
        where preview_id = target and revoked_at is null;
      end if;
      outcome := jsonb_build_object('previewId', target, 'released', p_command = 'release');
    when 'resolve' then
      target := (p_input->>'revisionId')::uuid;
      update public.revisions set status = 'resolved' where project_id = p_project and id = target;
      if not found then return '{"error":"NOT_FOUND"}'; end if;
      outcome := jsonb_build_object('revisionId', target, 'state', 'resolved');
    else return '{"error":"INVALID_INPUT"}';
  end case;

  insert into siteforge_private.portal_audit(project_id, actor_id, command, result)
  values (p_project, p_actor, p_command, outcome);
  if p_key is not null then
    insert into siteforge_private.portal_receipts(project_id, actor_id, command, key, input_digest, result)
    values (p_project, p_actor, p_command, p_key, input_digest, outcome);
  end if;
  return jsonb_build_object('data', outcome);
end;
$$;

revoke all on function public.siteforge_portal(uuid, uuid, text, jsonb, text, text, integer, boolean)
  from public, anon, authenticated;
grant execute on function public.siteforge_portal(uuid, uuid, text, jsonb, text, text, integer, boolean)
  to service_role;
revoke all on function siteforge_private.portal_live_previews(uuid, text) from public, anon, authenticated;

commit;
