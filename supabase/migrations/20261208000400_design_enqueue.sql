begin;

create function public.enqueue_design_concepts(
  p_project_id uuid,
  p_analysis_id uuid,
  p_idempotency_key text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  job_id uuid;
  existing_kind text;
  expected_payload jsonb := jsonb_build_object('kind', 'generate_concepts', 'analysisId', p_analysis_id);
  existing_payload jsonb;
begin
  if actor is null then
    return jsonb_build_object('status', 'unauthenticated');
  end if;

  if p_idempotency_key is null or char_length(btrim(p_idempotency_key)) not between 1 and 200 then
    raise exception 'Invalid idempotency key' using errcode = '22023';
  end if;

  if not exists (select 1 from public.staff_accounts where user_id = actor)
    or not exists (
      select 1 from public.project_members
      where project_id = p_project_id and user_id = actor and role = 'staff'
    )
    or not exists (
      select 1 from public.analyses where project_id = p_project_id and id = p_analysis_id
    ) then
    return jsonb_build_object('status', 'missing');
  end if;

  insert into siteforge_private.jobs (project_id, idempotency_key, schema_version, kind, payload)
  values (p_project_id, btrim(p_idempotency_key), 1, 'generate_concepts', expected_payload)
  on conflict (project_id, idempotency_key) do nothing
  returning id into job_id;

  if job_id is null then
    select id, kind, payload into strict job_id, existing_kind, existing_payload
    from siteforge_private.jobs
    where project_id = p_project_id and idempotency_key = btrim(p_idempotency_key);
    if existing_kind <> 'generate_concepts' or existing_payload <> expected_payload then
      return jsonb_build_object('status', 'conflict');
    end if;
  end if;

  return jsonb_build_object('status', 'queued', 'jobId', job_id);
end;
$$;

revoke all on function public.enqueue_design_concepts(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.enqueue_design_concepts(uuid, uuid, text) to authenticated;

commit;
