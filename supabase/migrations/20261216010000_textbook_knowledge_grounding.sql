-- ============================================================================
-- BoardsBuddy - Migration: Official Textbook Knowledge Grounding (₹0 RAG Index)
-- Stores page-level plain text extracted from published official textbook PDFs
-- so the AI Study Assistant grounds answers strictly in the student's actual
-- Board Textbook & Chapter (definitions, activities, exercises, terminology).
-- Safe and idempotent to run in Supabase Dashboard -> SQL Editor.
-- ============================================================================

create table if not exists public.textbook_chapter_extracts (
  id uuid primary key default gen_random_uuid(),
  resource_id uuid references public.resources(id) on delete cascade unique not null,
  board_id uuid references public.boards(id) on delete cascade,
  class_id uuid references public.classes(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete cascade,
  chapter_id uuid references public.chapters(id) on delete cascade,
  chapter_title text,
  subject_name text,
  pages_json jsonb not null default '[]'::jsonb,
  total_pages integer not null default 0,
  extracted_chars integer not null default 0,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_textbook_extracts_chapter
  on public.textbook_chapter_extracts(chapter_id);

create index if not exists idx_textbook_extracts_subject
  on public.textbook_chapter_extracts(subject_id);

alter table public.textbook_chapter_extracts enable row level security;

revoke all on public.textbook_chapter_extracts from public, anon;
grant select, insert, update, delete on public.textbook_chapter_extracts to authenticated;

drop policy if exists "Authenticated users can read textbook extracts" on public.textbook_chapter_extracts;
create policy "Authenticated users can read textbook extracts"
  on public.textbook_chapter_extracts for select to authenticated
  using (true);

drop policy if exists "Admins can insert textbook extracts" on public.textbook_chapter_extracts;
create policy "Admins can insert textbook extracts"
  on public.textbook_chapter_extracts for insert to authenticated
  with check (public.is_admin());

drop policy if exists "Admins can update textbook extracts" on public.textbook_chapter_extracts;
create policy "Admins can update textbook extracts"
  on public.textbook_chapter_extracts for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admins can delete textbook extracts" on public.textbook_chapter_extracts;
create policy "Admins can delete textbook extracts"
  on public.textbook_chapter_extracts for delete to authenticated
  using (public.is_admin());
