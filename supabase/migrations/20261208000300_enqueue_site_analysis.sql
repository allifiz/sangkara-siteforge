begin;

create function public.enqueue_site_analysis(requested_project_id uuid, requested_key text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  current_version integer;
  job_payload jsonb;
  queued_job siteforge_private.jobs%rowtype;
begin
  if requested_key is null or char_length(btrim(requested_key)) not between 1 and 200 then
    raise invalid_parameter_value using message = 'Invalid idempotency key';
  end if;
  requested_key := btrim(requested_key);

  select p.source_version into current_version
  from public.projects p
  join public.project_members m on m.project_id = p.id and m.user_id = actor and m.role = 'staff'
  join public.staff_accounts s on s.user_id = actor
  where p.id = requested_project_id
  for share of p, m, s;
  if not found then
    raise no_data_found using message = 'Project not found';
  end if;

  job_payload := jsonb_build_object('kind', 'analyze', 'sourceVersion', current_version);

  insert into siteforge_private.jobs (project_id, idempotency_key, schema_version, kind, payload)
  values (requested_project_id, requested_key, 1, 'analyze', job_payload)
  on conflict (project_id, idempotency_key) do nothing
  returning * into queued_job;

  if not found then
    select * into strict queued_job
    from siteforge_private.jobs
    where project_id = requested_project_id and idempotency_key = requested_key;
    if queued_job.schema_version <> 1 or queued_job.kind <> 'analyze' or queued_job.payload <> job_payload then
      raise unique_violation using message = 'Idempotency conflict';
    end if;
  end if;

  return queued_job.id;
end;
$$;

revoke all on function public.enqueue_site_analysis(uuid, text) from public, anon, authenticated;
grant execute on function public.enqueue_site_analysis(uuid, text) to authenticated;

commit;
