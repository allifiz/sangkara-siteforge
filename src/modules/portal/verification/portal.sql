-- Run against an empty disposable database after the foundation and portal migrations.
-- The transaction rolls back the test fixtures.
begin;

do $$
declare
  staff constant uuid := '10000000-0000-4000-8000-000000000001';
  invited constant uuid := '10000000-0000-4000-8000-000000000002';
  stranger constant uuid := '10000000-0000-4000-8000-000000000003';
  unrostered constant uuid := '10000000-0000-4000-8000-000000000004';
  project constant uuid := '20000000-0000-4000-8000-000000000001';
  other constant uuid := '20000000-0000-4000-8000-000000000002';
  review_origin constant text := 'https://protected.example.test';
  analysis_id uuid;
  concept_id uuid;
  hidden_concept uuid;
  snapshot uuid;
  preview uuid;
  hidden_preview uuid;
  proposal uuid;
  newer uuid;
  draft_body constant jsonb := '{"body":{"title":"Proposal","scope":"Design","investment":"IDR 1","timeline":"1 week"}}';
  args jsonb;
  result jsonb;
  retry jsonb;
begin
  if has_function_privilege('authenticated', 'public.siteforge_portal(uuid, uuid, text, jsonb, text, text, integer, boolean)', 'execute')
    or has_function_privilege('anon', 'public.siteforge_portal(uuid, uuid, text, jsonb, text, text, integer, boolean)', 'execute') then
    raise exception 'RPC must be service-only';
  end if;
  if has_table_privilege('authenticated', 'public.approved_preview_content', 'select') then
    raise exception 'Internal approval snapshots must be private';
  end if;

  insert into auth.users (id) values (staff), (invited), (stranger), (unrostered);
  insert into public.staff_accounts values (staff);
  insert into public.projects (id, name, source_kind, source_value)
  values (project, 'Project One', 'manual', 'Brief'), (other, 'Project Two', 'manual', 'Brief');
  insert into public.project_members values (project, staff, 'staff'), (project, invited, 'client'),
    (other, stranger, 'client'), (project, unrostered, 'staff');

  insert into public.analyses(project_id, source_version, result)
  values (project, 1, '{"schemaVersion":1}') returning id into analysis_id;
  insert into public.concepts(project_id, analysis_id, position, name, specification)
  values (project, analysis_id, 1, 'Released direction', '{"schemaVersion":1,"artDirection":"Editorial"}') returning id into concept_id;
  insert into public.concepts(project_id, analysis_id, position, name, specification)
  values (project, analysis_id, 2, 'Unreleased direction', '{"schemaVersion":1}') returning id into hidden_concept;

  result := public.siteforge_portal(staff, project, 'approveContent',
    '{"content":{"schemaVersion":1,"privatePermission":"test-internal-reference"},"permissionsVerified":true}',
    'approval', review_origin, 1, true);
  snapshot := (result #>> '{data,approvedContentId}')::uuid;
  insert into public.previews(project_id, concept_id, approved_content_id, artifact_key, artifact_sha256, deployment_id, url)
  values (project, concept_id, snapshot, 'private/render-1', repeat('a', 64), 'd1', review_origin || '/one') returning id into preview;
  insert into public.previews(project_id, concept_id, approved_content_id, artifact_key, artifact_sha256, deployment_id, url)
  values (project, hidden_concept, snapshot, 'private/render-2', repeat('a', 64), 'd2', review_origin || '/two') returning id into hidden_preview;

  if public.siteforge_portal(invited, other, 'read', '{}', null, review_origin, 1, true) <> '{"error":"NOT_FOUND"}'
    or public.siteforge_portal(stranger, project, 'read', '{}', null, review_origin, 1, true) <> '{"error":"NOT_FOUND"}'
    or public.siteforge_portal(null, project, 'read', '{}', null, review_origin, 1, true) <> '{"error":"NOT_FOUND"}'
    or public.siteforge_portal(unrostered, project, 'read', '{}', null, review_origin, 1, true) <> '{"error":"NOT_FOUND"}'
    or public.siteforge_portal(staff, other, 'release', jsonb_build_object('previewId', preview), null, review_origin, 1, true) <> '{"error":"NOT_FOUND"}'
    or public.siteforge_portal(invited, project, 'release', jsonb_build_object('previewId', preview), null, review_origin, 1, true) <> '{"error":"FORBIDDEN"}' then
    raise exception 'Membership/role isolation failed';
  end if;
  if public.siteforge_portal(staff, project, 'release', jsonb_build_object('previewId', preview), null, null, 1, true) <> '{"error":"CONFLICT"}' then
    raise exception 'Missing preview policy must block release';
  end if;
  perform public.siteforge_portal(staff, project, 'release', jsonb_build_object('previewId', preview), null, review_origin, 1, true);

  result := public.siteforge_portal(staff, project, 'draft', draft_body, 'first-proposal', review_origin, 1, true);
  proposal := (result #>> '{data,proposalId}')::uuid;
  args := jsonb_build_object('proposalId', proposal, 'expectedVersion', 1, 'decision', 'approved');
  if public.siteforge_portal(invited, project, 'decision', args, null, review_origin, 1, true) <> '{"error":"NOT_FOUND"}' then
    raise exception 'Draft visibility failed';
  end if;
  result := public.siteforge_portal(invited, project, 'read', '{}', null, review_origin, 1, true)->'data';
  if result->'proposal' is distinct from 'null'::jsonb or result ? 'staff'
    or jsonb_array_length(result->'concepts') is distinct from 1
    or result #>> '{concepts,0,previewUrl}' is distinct from '/api/v1/portal/' || project || '/previews/' || concept_id
    or result::text like '%test-internal-reference%' or result::text like '%private/render%' then
    raise exception 'Unsafe client projection: %', result;
  end if;
  if public.siteforge_portal(invited, project, 'openPreview', jsonb_build_object('conceptId', concept_id),
    null, review_origin, 1, true) #>> '{data,url}' is distinct from review_origin || '/one'
    or public.siteforge_portal(invited, project, 'openPreview', jsonb_build_object('conceptId', hidden_concept),
    null, review_origin, 1, true) <> '{"error":"NOT_FOUND"}'
    or public.siteforge_portal(stranger, project, 'openPreview', jsonb_build_object('conceptId', concept_id),
    null, review_origin, 1, true) <> '{"error":"NOT_FOUND"}' then
    raise exception 'Preview access failed';
  end if;
  if public.siteforge_portal(invited, project, 'selection', jsonb_build_object('conceptId', hidden_concept),
    null, review_origin, 1, true) <> '{"error":"NOT_FOUND"}' then
    raise exception 'Unreleased concept accepted';
  end if;
  perform public.siteforge_portal(invited, project, 'selection', jsonb_build_object('conceptId', concept_id),
    null, review_origin, 1, true);
  args := jsonb_build_object('conceptId', concept_id, 'message', 'Adjust the opening');
  result := public.siteforge_portal(invited, project, 'revisions', args, 'revision-1', review_origin, 1, true);
  retry := public.siteforge_portal(invited, project, 'revisions', args, 'revision-1', review_origin, 1, true);
  if result is distinct from retry or (select count(*) from public.revisions where project_id = project) <> 1
    or public.siteforge_portal(invited, project, 'revisions', args || '{"message":"Different"}', 'revision-1', review_origin, 1, true) <> '{"error":"CONFLICT"}' then
    raise exception 'Revision deduplication failed';
  end if;

  perform public.siteforge_portal(staff, project, 'send', jsonb_build_object('proposalId', proposal, 'expectedVersion', 1), null, review_origin, 1, true);
  result := public.siteforge_portal(staff, project, 'draft', draft_body, 'second-proposal', review_origin, 1, true);
  newer := (result #>> '{data,proposalId}')::uuid;
  perform public.siteforge_portal(staff, project, 'edit', draft_body || jsonb_build_object('proposalId', newer, 'expectedVersion', 2), null, review_origin, 1, true);
  if public.siteforge_portal(staff, project, 'send', jsonb_build_object('proposalId', newer, 'expectedVersion', 2), null, review_origin, 1, true) <> '{"error":"CONFLICT"}' then
    raise exception 'Staff sent a stale draft';
  end if;
  perform public.siteforge_portal(staff, project, 'send', jsonb_build_object('proposalId', newer, 'expectedVersion', 3), null, review_origin, 1, true);
  if public.siteforge_portal(invited, project, 'decision', jsonb_build_object('proposalId', proposal, 'expectedVersion', 1, 'decision', 'approved'),
    null, review_origin, 1, true) <> '{"error":"CONFLICT"}' then
    raise exception 'Client approved a superseded proposal';
  end if;
  args := jsonb_build_object('proposalId', newer, 'expectedVersion', 3, 'decision', 'approved');
  if public.siteforge_portal(invited, project, 'decision', args, null, review_origin, 1, false) <> '{"error":"FORBIDDEN"}' then
    raise exception 'Decision policy bypassed';
  end if;
  result := public.siteforge_portal(invited, project, 'decision', args, null, review_origin, 1, true);
  retry := public.siteforge_portal(invited, project, 'decision', args, null, review_origin, 1, true);
  if result #>> '{data,state}' is distinct from 'approved' or result #>> '{data,state}' is distinct from retry #>> '{data,state}'
    or public.siteforge_portal(invited, project, 'decision', args || '{"decision":"declined"}', null, review_origin, 1, true) <> '{"error":"CONFLICT"}'
    or not exists (select 1 from public.proposals where id = newer and decided_by = invited and decided_at is not null)
    or (select count(*) from siteforge_private.portal_audit where project_id = project and command = 'decision') <> 1 then
    raise exception 'Decision atomicity/idempotency failed';
  end if;

  perform public.siteforge_portal(staff, project, 'revoke', jsonb_build_object('previewId', preview), null, review_origin, 1, true);
  result := public.siteforge_portal(invited, project, 'read', '{}', null, review_origin, 1, true)->'data';
  if result->'concepts' is distinct from '[]'::jsonb or result->'selection' is distinct from 'null'::jsonb
    or public.siteforge_portal(invited, project, 'openPreview', jsonb_build_object('conceptId', concept_id),
      null, review_origin, 1, true) <> '{"error":"NOT_FOUND"}' then
    raise exception 'Revoked preview is visible';
  end if;

  perform public.siteforge_portal(staff, project, 'release', jsonb_build_object('previewId', preview), null, review_origin, 1, true);
  update siteforge_private.portal_releases set expires_at = now() - interval '1 second' where preview_id = preview;
  if public.siteforge_portal(invited, project, 'read', '{}', null, review_origin, 1, true) #> '{data,concepts}' is distinct from '[]'::jsonb then
    raise exception 'Expired preview is visible';
  end if;
end;
$$;

rollback;
