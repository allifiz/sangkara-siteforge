-- Run as the owner after all migrations on a disposable local Supabase stack.
begin;

insert into auth.users (id) values
  ('10000000-0000-4000-8000-000000000041'),
  ('10000000-0000-4000-8000-000000000042');
insert into public.staff_accounts (user_id)
  values ('10000000-0000-4000-8000-000000000041');
insert into public.projects (id, name, source_kind, source_value) values
  ('20000000-0000-4000-8000-000000000041', 'QA permitted project', 'manual', 'Fixture'),
  ('20000000-0000-4000-8000-000000000042', 'QA separate project', 'manual', 'Fixture');
insert into public.project_members (project_id, user_id, role) values
  ('20000000-0000-4000-8000-000000000041', '10000000-0000-4000-8000-000000000041', 'staff'),
  ('20000000-0000-4000-8000-000000000041', '10000000-0000-4000-8000-000000000042', 'client');

insert into public.analyses (id, project_id, source_version, result) values
  ('30000000-0000-4000-8000-000000000041', '20000000-0000-4000-8000-000000000041', 1, '{"schemaVersion":1}');
insert into public.concepts (id, project_id, analysis_id, position, name, specification) values
  ('40000000-0000-4000-8000-000000000041', '20000000-0000-4000-8000-000000000041',
   '30000000-0000-4000-8000-000000000041', 1, 'Fixture concept', '{"schemaVersion":1}');
insert into public.approved_preview_content (id, project_id, content) values
  ('50000000-0000-4000-8000-000000000041', '20000000-0000-4000-8000-000000000041', '{"schemaVersion":1}'),
  ('50000000-0000-4000-8000-000000000042', '20000000-0000-4000-8000-000000000042', '{"schemaVersion":1}');

do $$
begin
  begin
    insert into public.concepts (project_id, analysis_id, position, name, specification) values
      ('20000000-0000-4000-8000-000000000042', '30000000-0000-4000-8000-000000000041', 1, 'Unrelated concept', '{"schemaVersion":1}');
    raise exception 'Concept references must remain inside their project';
  exception when foreign_key_violation then null;
  end;
  begin
    insert into public.previews (project_id, concept_id, approved_content_id, artifact_key, artifact_sha256) values
      ('20000000-0000-4000-8000-000000000041', '40000000-0000-4000-8000-000000000041',
       '50000000-0000-4000-8000-000000000042', 'fixture', repeat('a', 64));
    raise exception 'Preview snapshots must remain inside their project';
  exception when foreign_key_violation then null;
  end;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000041', true);
do $$
begin
  if (select array_agg(name order by name) from public.projects)
    is distinct from array['QA permitted project'] then
    raise exception 'Staff RLS must expose only assigned projects';
  end if;
  if public.siteforge_workflow(
    '20000000-0000-4000-8000-000000000041',
    '40000000-0000-4000-8000-000000000041',
    '50000000-0000-4000-8000-000000000041',
    'unapproved-snapshot'
  ) is not null then
    raise exception 'Render requests must require a recorded approval';
  end if;
end $$;

select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000042', true);
do $$
begin
  if exists(select from public.projects) then
    raise exception 'Client must use the restricted portal projection';
  end if;
end $$;

rollback;
