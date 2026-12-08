begin;

alter table siteforge_private.generation_events
  add column dashboard_cursor bigint generated always as identity;
create unique index generation_event_dashboard_cursor
  on siteforge_private.generation_events (dashboard_cursor);

-- Keep private evidence and provider thread IDs outside the staff dashboard projection.
create function public.siteforge_generation_dashboard(p_actor uuid, p_project uuid, p_after bigint)
returns jsonb language sql stable security definer set search_path = '' set timezone = 'UTC' as $$
  with tasks as (
    select t.* from siteforge_private.generation_tasks t
    where t.project_id = p_project order by t.created_at desc, t.id desc limit 50
  ), activity as (
    select e.dashboard_cursor as cursor, t.id as "taskId", a.id as "attemptId",
      e.observed_at as "observedAt", e.event->>'stage' as stage
    from tasks t join siteforge_private.generation_attempts a on a.task_id = t.id
    join siteforge_private.generation_events e on e.attempt_id = a.id
    where e.dashboard_cursor > p_after and e.event->>'kind' = 'activity'
    order by e.dashboard_cursor limit 41
  ), page as (
    select * from activity order by cursor limit 40
  )
  select jsonb_build_object(
    'enabled', true, 'durable', true,
    'tasks', coalesce((select jsonb_agg(jsonb_build_object(
      'id', t.id, 'approvedContentId', t.approved_content_id, 'parentTaskId', t.parent_task_id,
      'provider', 'codex_cloud', 'createdAt', t.created_at, 'state', t.state, 'conceptCount', 1,
      'canRetry', false, 'canCancel', t.state in ('queued','running','reconciling','validating'),
      'attempts', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'number', a.number, 'state', a.state, 'createdAt', a.created_at,
        'sessionObserved', a.thread_id is not null, 'durationMs', null,
        'verification', case when a.artifact is null then null else jsonb_build_object(
          'source', a.verified_source, 'validation', a.artifact->'validation') end
      ) order by a.number) from siteforge_private.generation_attempts a where a.task_id = t.id), '[]'::jsonb)
    ) order by t.created_at desc, t.id desc) from tasks t), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(to_jsonb(page) order by cursor) from page), '[]'::jsonb),
    'nextCursor', coalesce((select max(cursor) from page), p_after),
    'hasMore', (select count(*) > 40 from activity),
    'reset', false
  )
  where exists (
    select 1 from public.staff_accounts s join public.project_members m on m.user_id = s.user_id
    where s.user_id = p_actor and m.project_id = p_project and m.role = 'staff'
  );
$$;

revoke execute on function public.siteforge_generation_dashboard(uuid, uuid, bigint)
  from public, anon, authenticated;
grant execute on function public.siteforge_generation_dashboard(uuid, uuid, bigint)
  to service_role;

commit;
