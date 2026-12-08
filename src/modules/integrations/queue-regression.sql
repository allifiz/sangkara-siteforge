-- Run as the database owner against a disposable database with both migrations applied.
begin;

create function pg_temp.assert_true(value boolean, description text)
returns void language plpgsql as $$
begin
  if value is distinct from true then raise exception 'Assertion failed: %', description; end if;
end $$;

create function pg_temp.delay_analysis() returns trigger language plpgsql as $$
begin
  perform pg_sleep(0.1);
  return new;
end $$;

do $$
declare
  project uuid := gen_random_uuid();
  other_project uuid := gen_random_uuid();
  analysis_id uuid := gen_random_uuid();
  concept_id uuid := gen_random_uuid();
  snapshot uuid := gen_random_uuid();
  preview uuid;
  actor uuid := gen_random_uuid();
  job_id uuid;
  lease jsonb;
  payload jsonb := '{"kind":"analyze","sourceVersion":1}';
  result jsonb := '{"kind":"analyze","analysis":{"schemaVersion":1}}';
  outcome text;
begin
  perform pg_temp.assert_true(not has_function_privilege('authenticated', 'public.siteforge_complete(uuid,uuid,jsonb)', 'EXECUTE'), 'completion is private');
  perform pg_temp.assert_true(has_function_privilege('service_role', 'public.siteforge_complete(uuid,uuid,jsonb)', 'EXECUTE'), 'trusted RPC access');
  insert into public.projects (id, name, source_kind, source_value)
    values (project, 'Job test', 'manual', 'Fixture'), (other_project, 'Other project', 'manual', 'Fixture');
  job_id := public.siteforge_enqueue(project, 'test', payload);
  perform pg_temp.assert_true(job_id = public.siteforge_enqueue(project, 'test', payload), 'duplicate enqueue');
  begin
    perform public.siteforge_enqueue(project, 'test', '{"kind":"analyze","sourceVersion":2}');
    raise exception 'Expected idempotency conflict';
  exception when unique_violation then null;
  end;

  lease := public.siteforge_claim(array['analyze'], 60);
  perform pg_temp.assert_true((lease->>'id')::uuid = job_id and (lease->>'attempt')::int = 1, 'claimed with first attempt');
  perform pg_temp.assert_true(public.siteforge_complete(job_id, gen_random_uuid(), result) = 'lease_lost', 'stale completion');
  perform pg_temp.assert_true(public.siteforge_renew(job_id, gen_random_uuid(), 60) is null, 'stale renewal');
  perform pg_temp.assert_true(not public.siteforge_fail(job_id, gen_random_uuid(), 'TEST', true), 'stale failure');

  begin
    perform public.siteforge_complete(job_id, (lease->>'token')::uuid, '{"kind":"analyze","analysis":{}}');
    raise exception 'Expected persistence failure';
  exception when check_violation then null;
  end;
  perform pg_temp.assert_true(public.siteforge_job_state(job_id) = 'running', 'failed persistence keeps lease');
  perform pg_temp.assert_true(not exists(select from public.analyses where project_id = project), 'failed persistence writes nothing');

  create trigger slow_analysis before insert on public.analyses
    for each row execute function pg_temp.delay_analysis();
  update siteforge_private.jobs set lease_expires_at = clock_timestamp() + interval '50 milliseconds' where id = job_id;
  outcome := public.siteforge_complete(job_id, (lease->>'token')::uuid, result);
  perform pg_temp.assert_true(outcome = 'lease_lost', 'expiry during persistence loses lease');
  perform pg_temp.assert_true(not exists(select from public.analyses where project_id = project), 'final fence rolls back insert');
  perform pg_temp.assert_true(public.siteforge_job_state(job_id) = 'running', 'final fence leaves expired job recoverable');
  drop trigger slow_analysis on public.analyses;

  update siteforge_private.jobs set lease_expires_at = clock_timestamp() - interval '10 seconds' where id = job_id;
  lease := public.siteforge_claim(array['analyze'], 60);
  perform pg_temp.assert_true((lease->>'attempt')::int = 2, 'expired lease is reclaimed');
  perform pg_temp.assert_true(public.siteforge_fail(job_id, (lease->>'token')::uuid, 'TEST', true), 'retryable failure');
  perform pg_temp.assert_true(public.siteforge_claim(array['analyze'], 60) is null, 'backoff prevents early claim');
  update siteforge_private.jobs set available_at = clock_timestamp() where id = job_id;
  lease := public.siteforge_claim(array['analyze'], 60);
  perform pg_temp.assert_true(public.siteforge_complete(job_id, (lease->>'token')::uuid, result) = 'committed', 'completion succeeds');
  perform pg_temp.assert_true(public.siteforge_job_state(job_id) = 'succeeded', 'terminal state is committed');
  select id into strict analysis_id from public.analyses where project_id = project;

  job_id := public.siteforge_enqueue(project, 'expired-at-limit', payload);
  update siteforge_private.jobs set max_attempts = 1 where id = job_id;
  lease := public.siteforge_claim(array['analyze'], 60);
  update siteforge_private.jobs set lease_expires_at = clock_timestamp() - interval '10 seconds' where id = job_id;
  perform pg_temp.assert_true(public.siteforge_claim(array['analyze'], 60) is null, 'exhausted lease cannot be reclaimed');
  perform pg_temp.assert_true(public.siteforge_job_state(job_id) = 'failed', 'exhausted lease fails terminally');

  payload := jsonb_build_object('kind', 'generate_concepts', 'analysisId', analysis_id);
  job_id := public.siteforge_enqueue(project, 'concepts', payload);
  lease := public.siteforge_claim(array['generate_concepts'], 60);
  result := jsonb_build_object('kind', 'generate_concepts', 'concepts', (
    select jsonb_agg(jsonb_build_object('id', case when n = 1 then concept_id else gen_random_uuid() end,
      'projectId', project, 'analysisId', analysis_id, 'name', n::text,
      'specification', '{"schemaVersion":1}'::jsonb) order by n)
    from generate_series(1,3) as n
  ));
  begin
    perform public.siteforge_complete(job_id, (lease->>'token')::uuid, result #- '{concepts,1,name}');
    raise exception 'Expected failure on second concept';
  exception when not_null_violation then null;
  end;
  perform pg_temp.assert_true(not exists(select from public.concepts where project_id = project), 'partial set rolls back');
  perform pg_temp.assert_true(public.siteforge_complete(job_id, (lease->>'token')::uuid, result) = 'committed', 'complete concept set');

  insert into public.approved_preview_content (id, project_id, content) values (snapshot, project, '{"schemaVersion":1}');
  payload := jsonb_build_object('kind', 'render_preview', 'conceptId', concept_id, 'approvedContentId', snapshot);
  job_id := public.siteforge_enqueue(project, 'render', payload);
  lease := public.siteforge_claim(array['render_preview'], 60);
  result := jsonb_build_object('kind', 'render_preview', 'artifact', (payload - 'kind') ||
    jsonb_build_object('projectId', project, 'artifactKey', 'artifact.json', 'sha256', repeat('a', 64)));
  perform pg_temp.assert_true(public.siteforge_complete(job_id, (lease->>'token')::uuid, result) = 'committed', 'complete artifact');
  select id into strict preview from public.previews where project_id = project;
  perform pg_temp.assert_true(public.siteforge_enqueue_publication(actor, project, preview, 'publish') is null, 'unauthorized enqueue');
  insert into auth.users (id) values (actor);
  insert into public.staff_accounts values (actor);
  insert into public.project_members values (project, actor, 'staff');
  insert into public.project_members values (other_project, actor, 'staff');
  perform pg_temp.assert_true(public.siteforge_enqueue_publication(actor, other_project, preview, 'publish') is null, 'cross-project preview is hidden');
  job_id := public.siteforge_enqueue_publication(actor, project, preview, 'publish');
  lease := public.siteforge_claim(array['publish_preview'], 60);
  perform pg_temp.assert_true(public.siteforge_publication_input(job_id, gen_random_uuid()) is null, 'stale token cannot read artifact');
  perform pg_temp.assert_true(public.siteforge_publication_input(job_id, (lease->>'token')::uuid)->'artifact'->>'artifactKey' = 'artifact.json', 'fenced publication input');
  perform pg_temp.assert_true(public.siteforge_reserve_deployment(job_id, gen_random_uuid(), repeat('a', 64)) is null, 'stale reservation');
  perform pg_temp.assert_true(public.siteforge_reserve_deployment(job_id, (lease->>'token')::uuid, repeat('a', 64)), 'first external reservation');
  perform pg_temp.assert_true(not public.siteforge_reserve_deployment(job_id, (lease->>'token')::uuid, repeat('a', 64)), 'duplicate external reservation');
  perform pg_temp.assert_true(public.siteforge_complete(job_id, (lease->>'token')::uuid,
    '{"kind":"publish_preview","deployment":{"deploymentId":"test","url":"https://preview.example.invalid"}}') = 'committed', 'complete deployment');
  perform pg_temp.assert_true(exists(select from public.previews where id = preview and deployment_id = 'test'
    and url = 'https://preview.example.invalid'), 'deployment pair persisted');
end $$;
rollback;
