begin;

create schema siteforge_private;
revoke all on schema siteforge_private from public, anon, authenticated;

create table public.staff_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  source_kind text not null check (source_kind in ('website', 'manual')),
  source_value text not null check (char_length(btrim(source_value)) between 1 and 10000),
  source_version integer not null default 1 check (source_version > 0),
  created_at timestamptz not null default now()
);

create table public.project_members (
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('staff', 'client')),
  primary key (project_id, user_id)
);
create index project_members_user_id_idx on public.project_members (user_id);

create table public.analyses (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  source_version integer not null check (source_version > 0),
  result jsonb not null check ((jsonb_typeof(result) = 'object' and result->'schemaVersion' = '1'::jsonb) is true),
  created_at timestamptz not null default now(),
  unique (project_id, source_version),
  unique (project_id, id)
);

create table public.concepts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  analysis_id uuid not null,
  position smallint not null check (position between 1 and 3),
  name text not null,
  specification jsonb not null check ((jsonb_typeof(specification) = 'object' and specification->'schemaVersion' = '1'::jsonb) is true),
  foreign key (project_id, analysis_id) references public.analyses(project_id, id) on delete cascade,
  unique (project_id, analysis_id, position),
  unique (project_id, id)
);

create table public.approved_preview_content (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  content jsonb not null check ((jsonb_typeof(content) = 'object' and content->'schemaVersion' = '1'::jsonb) is true),
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz not null default now(),
  unique (project_id, id)
);

create table public.previews (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  concept_id uuid not null,
  approved_content_id uuid not null,
  artifact_key text not null,
  artifact_sha256 text not null check (artifact_sha256 ~ '^[0-9a-f]{64}$'),
  deployment_id text,
  url text,
  created_at timestamptz not null default now(),
  foreign key (project_id, concept_id) references public.concepts(project_id, id) on delete cascade,
  foreign key (project_id, approved_content_id) references public.approved_preview_content(project_id, id) on delete no action,
  unique (project_id, concept_id, approved_content_id),
  check ((deployment_id is null) = (url is null))
);
create index previews_approved_content_idx on public.previews (project_id, approved_content_id);

create table public.client_selections (
  project_id uuid primary key,
  concept_id uuid not null,
  selected_by uuid references auth.users(id) on delete set null,
  selected_at timestamptz not null default now(),
  foreign key (project_id, concept_id) references public.concepts(project_id, id) on delete cascade
);

create table public.revisions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  concept_id uuid not null,
  requested_by uuid references auth.users(id) on delete set null,
  message text not null check (char_length(btrim(message)) between 1 and 4000),
  status text not null default 'open' check (status in ('open', 'resolved')),
  created_at timestamptz not null default now(),
  foreign key (project_id, concept_id) references public.concepts(project_id, id) on delete cascade
);
create index revisions_concept_idx on public.revisions (project_id, concept_id);

create table public.proposals (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  version integer not null check (version > 0),
  body jsonb not null check (jsonb_typeof(body) = 'object'),
  status text not null default 'draft' check (status in ('draft', 'sent', 'approved', 'declined')),
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  unique (project_id, version),
  check ((status in ('approved', 'declined')) = (decided_at is not null))
);

create table siteforge_private.jobs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  idempotency_key text not null check (char_length(btrim(idempotency_key)) between 1 and 200),
  schema_version integer not null check (schema_version = 1),
  kind text not null check (kind in ('analyze', 'generate_concepts', 'render_preview', 'publish_preview')),
  payload jsonb not null check ((jsonb_typeof(payload) = 'object' and payload->>'kind' = kind) is true),
  state text not null default 'queued' check (state in ('queued', 'running', 'succeeded', 'failed')),
  attempt integer not null default 0,
  max_attempts integer not null default 3 check (max_attempts > 0),
  available_at timestamptz not null default now(),
  lease_token uuid,
  lease_expires_at timestamptz,
  error_code text,
  created_at timestamptz not null default now(),
  unique (project_id, idempotency_key),
  check (attempt between 0 and max_attempts),
  check ((state = 'running') = (lease_token is not null)),
  check ((lease_token is null) = (lease_expires_at is null))
);
create index jobs_available_idx on siteforge_private.jobs (kind, available_at, id) where state = 'queued';
create index jobs_expired_idx on siteforge_private.jobs (lease_expires_at) where state = 'running';

alter table public.staff_accounts enable row level security;
alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.analyses enable row level security;
alter table public.concepts enable row level security;
alter table public.approved_preview_content enable row level security;
alter table public.previews enable row level security;
alter table public.client_selections enable row level security;
alter table public.revisions enable row level security;
alter table public.proposals enable row level security;
alter table siteforge_private.jobs enable row level security;

revoke all on public.staff_accounts, public.projects, public.project_members, public.analyses,
  public.concepts, public.approved_preview_content, public.previews, public.client_selections, public.revisions, public.proposals
  from public, anon, authenticated;

grant select on public.staff_accounts, public.project_members, public.projects,
  public.analyses, public.concepts, public.previews to authenticated;

create policy staff_accounts_read_self on public.staff_accounts
  for select to authenticated using (user_id = (select auth.uid()));
create policy project_members_read_self on public.project_members
  for select to authenticated using (user_id = (select auth.uid()));

create policy projects_staff_read on public.projects for select to authenticated using (
  exists (select 1 from public.staff_accounts)
  and exists (select 1 from public.project_members m where m.project_id = projects.id and m.role = 'staff')
);
create policy analyses_staff_read on public.analyses for select to authenticated using (
  exists (select 1 from public.projects p where p.id = analyses.project_id)
);
create policy concepts_staff_read on public.concepts for select to authenticated using (
  exists (select 1 from public.projects p where p.id = concepts.project_id)
);
create policy previews_staff_read on public.previews for select to authenticated using (
  exists (select 1 from public.projects p where p.id = previews.project_id)
);

commit;
