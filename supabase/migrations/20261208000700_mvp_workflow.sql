begin;

create function public.siteforge_workflow(p_project uuid, p_concept uuid default null,
  p_snapshot uuid default null, p_key text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
begin
  if not exists (select from public.project_members m join public.staff_accounts s using(user_id)
    where m.project_id = p_project and m.user_id = actor and m.role = 'staff') then
    return null;
  end if;
  if p_concept is not null then
    if not exists (
      select from public.concepts c join public.approved_preview_content a on a.project_id = c.project_id
      where c.project_id = p_project and c.id = p_concept and a.id = p_snapshot and a.approved_by is not null
    ) then return null; end if;
    return jsonb_build_object('jobId', siteforge_private.enqueue(p_project, p_key,
      jsonb_build_object('kind', 'render_preview', 'conceptId', p_concept, 'approvedContentId', p_snapshot)));
  end if;
  return jsonb_build_object(
    'analysis', (select jsonb_build_object('id', a.id, 'result', a.result) from public.analyses a
      join public.projects p on p.id = a.project_id and p.source_version = a.source_version where p.id = p_project),
    'concepts', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by c.position)
      from public.concepts c join public.analyses a on a.id = c.analysis_id
      join public.projects p on p.id = c.project_id and p.source_version = a.source_version
      where p.id = p_project), '[]'::jsonb),
    'snapshots', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'approvedAt', a.approved_at)
      order by a.approved_at desc) from public.approved_preview_content a
      where a.project_id = p_project and a.approved_by is not null), '[]'::jsonb),
    'previews', coalesce((select jsonb_agg(jsonb_build_object(
      'id', v.id, 'conceptId', v.concept_id, 'approvedContentId', v.approved_content_id, 'published', v.deployment_id is not null))
      from public.previews v where v.project_id = p_project), '[]'::jsonb));
end $$;

create function public.siteforge_worker_source(p_project uuid, p_analysis uuid default null,
  p_concept uuid default null, p_snapshot uuid default null)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select case when p_concept is not null then
    (select jsonb_build_object('projectId', c.project_id, 'conceptId', c.id, 'approvedContentId', a.id,
      'specification', c.specification, 'approvedContent', a.content)
    from public.concepts c join public.approved_preview_content a on a.project_id = c.project_id
    where c.project_id = p_project and c.id = p_concept and a.id = p_snapshot and a.approved_by is not null)
  else
    (select jsonb_build_object('project', jsonb_build_object('id', p.id, 'name', p.name,
      'createdAt', p.created_at, 'sourceVersion', p.source_version, 'input',
      case when p.source_kind = 'website' then jsonb_build_object('kind', 'website', 'url', p.source_value)
        else jsonb_build_object('kind', 'manual', 'description', p.source_value) end),
      'analysis', (select jsonb_build_object('id', a.id, 'result', a.result)
        from public.analyses a where a.project_id = p.id and a.id = p_analysis))
      from public.projects p where p.id = p_project)
  end
$$;

revoke all on function public.siteforge_workflow(uuid, uuid, uuid, text),
  public.siteforge_worker_source(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.siteforge_workflow(uuid, uuid, uuid, text) to authenticated;
grant execute on function public.siteforge_worker_source(uuid, uuid, uuid, uuid) to service_role;

commit;
