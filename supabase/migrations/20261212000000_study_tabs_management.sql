-- ============================================================================
-- BoardsBuddy - Migration: Dynamic Study Tabs Management (Add / Hide Tabs)
-- Run once in Supabase Dashboard -> SQL Editor (idempotent & non-destructive).
-- ============================================================================

create extension if not exists "uuid-ossp";

-- 1. Create study_tabs table to allow admins to add, reorder, rename, or hide tabs
create table if not exists public.study_tabs (
  id uuid default uuid_generate_v4() primary key,
  tab_key text not null unique check (tab_key ~ '^[a-z0-9-]{2,48}$'),
  label text not null,
  icon_key text not null default 'file',
  resource_type text check (resource_type is null or resource_type ~ '^[a-z0-9_]{2,48}$'),
  target_url text,
  is_built_in boolean not null default false,
  is_visible boolean not null default true,
  requires_auth boolean not null default true,
  display_order integer not null default 100,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_study_tabs_visible_order
  on public.study_tabs(is_visible, display_order);

-- 2. Seed the 8 built-in study navigation tabs idempotently
insert into public.study_tabs (tab_key, label, icon_key, resource_type, target_url, is_built_in, is_visible, requires_auth, display_order)
values
  ('textbooks', 'TextBooks', 'book', 'textbook', 'pages/textbooks.html', true, true, false, 10),
  ('notes', 'Notes', 'notes', 'notes', 'pages/notes.html', true, true, true, 20),
  ('short-notes', 'Short Notes', 'bolt', 'short_notes', 'pages/short-notes.html', true, true, true, 30),
  ('pyqs', 'PYQs', 'calendar', 'pyq', 'pages/pyqs.html', true, true, true, 40),
  ('chapterwise-pyqs', 'Chapterwise PYQs', 'list', 'chapterwise_pyq', 'pages/chapterwise-pyqs.html', true, true, true, 50),
  ('pyq-solutions', 'PYQ Solutions', 'check', 'pyq_solution', 'pages/pyq-solutions.html', true, true, true, 60),
  ('quiz', 'Quiz', 'quiz', null, 'pages/quiz.html', true, true, true, 70),
  ('bookmarks', 'Bookmarks', 'bookmark', null, 'pages/bookmarks.html', true, true, true, 80)
on conflict (tab_key) do nothing;

-- 3. Enable RLS on study_tabs
alter table public.study_tabs enable row level security;

drop policy if exists "Public can view visible study tabs" on public.study_tabs;
create policy "Public can view visible study tabs"
  on public.study_tabs for select to public
  using (is_visible = true);

drop policy if exists "Admins can view all study tabs" on public.study_tabs;
create policy "Admins can view all study tabs"
  on public.study_tabs for select to authenticated
  using (public.is_admin());

drop policy if exists "Admin can insert study tabs" on public.study_tabs;
create policy "Admin can insert study tabs"
  on public.study_tabs for insert to authenticated
  with check (public.is_admin());

drop policy if exists "Admin can update study tabs" on public.study_tabs;
create policy "Admin can update study tabs"
  on public.study_tabs for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admin can delete custom study tabs" on public.study_tabs;
create policy "Admin can delete custom study tabs"
  on public.study_tabs for delete to authenticated
  using (public.is_admin() and is_built_in = false);

-- 4. Allow custom slug resource types in public.resources for admin-added tabs
--    while keeping strict RLS (only 'textbook' is public; all custom types require auth).
do $$
declare
  con record;
begin
  for con in
    select conname
    from pg_constraint
    where conrelid = 'public.resources'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%type%'
  loop
    execute format('alter table public.resources drop constraint if exists %I', con.conname);
  end loop;
end $$;

alter table public.resources
  add constraint resources_type_slug_check
  check (type ~ '^[a-z0-9_]{2,48}$');
