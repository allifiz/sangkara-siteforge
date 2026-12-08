begin;

create index projects_dashboard_order_idx on public.projects (created_at desc, id desc);
create index jobs_dashboard_project_idx on siteforge_private.jobs (project_id, created_at desc, id desc);

create function public.dashboard_create_project(project_name text, intake_kind text, intake_value text)
returns setof public.projects
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  created public.projects;
begin
  perform 1 from public.staff_accounts where user_id = actor for key share;
  if not found then
    raise exception 'Staff access required' using errcode = '42501';
  end if;
  if project_name is null or char_length(btrim(project_name)) not between 1 and 200
    or intake_kind is null or intake_kind not in ('website', 'manual')
    or intake_value is null or char_length(btrim(intake_value)) not between 1 and 10000
    or (intake_kind = 'website' and (
      char_length(intake_value) > 2048 or intake_value !~* '^https?://[^/?#[:space:]@]+([/?#]|$)'
    ))
  then
    raise exception 'Invalid project intake' using errcode = '22023';
  end if;
  insert into public.projects (name, source_kind, source_value)
    values (btrim(project_name), intake_kind, intake_value)
    returning * into created;
  insert into public.project_members (project_id, user_id, role)
    values (created.id, actor, 'staff');
  return next created;
end;
$$;

create function public.dashboard_job_status(job_id uuid)
returns table (id uuid, state text)
language sql stable security definer set search_path = ''
as $$
  select j.id, j.state from siteforge_private.jobs j
  join public.project_members m on m.project_id = j.project_id and m.role = 'staff'
  join public.staff_accounts s on s.user_id = m.user_id
  where j.id = job_id and s.user_id = (select auth.uid());
$$;

create function public.dashboard_project_jobs(requested_project uuid)
returns table (id uuid, state text)
language sql stable security definer set search_path = ''
as $$
  select j.id, j.state from siteforge_private.jobs j
  join public.project_members m on m.project_id = j.project_id and m.role = 'staff'
  join public.staff_accounts s on s.user_id = m.user_id
  where j.project_id = requested_project and s.user_id = (select auth.uid())
  order by j.created_at desc, j.id desc limit 20;
$$;

revoke all on function public.dashboard_create_project(text, text, text),
  public.dashboard_job_status(uuid), public.dashboard_project_jobs(uuid) from public, anon;
grant execute on function public.dashboard_create_project(text, text, text),
  public.dashboard_job_status(uuid), public.dashboard_project_jobs(uuid) to authenticated;

commit;
