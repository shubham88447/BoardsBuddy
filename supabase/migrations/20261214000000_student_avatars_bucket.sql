-- ============================================================================
-- Migration: Student Profile Avatars Bucket & User-Scoped Storage RLS
-- Allows authenticated students to upload/update/delete ONLY their own avatar
-- inside `avatars/<auth.uid()>/...` while keeping avatars publicly readable.
-- Safe and idempotent to run on an existing production Supabase project.
-- ============================================================================

-- 1. Provision public `avatars` bucket (max 2 MB, PNG/JPEG/WEBP only)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('avatars', 'avatars', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- 2. Storage RLS policies scoped to `avatars` bucket and caller's own UID folder
drop policy if exists "Public read access for student avatars" on storage.objects;
drop policy if exists "Students can upload own avatar" on storage.objects;
drop policy if exists "Students can update own avatar" on storage.objects;
drop policy if exists "Students can delete own avatar" on storage.objects;

create policy "Public read access for student avatars"
  on storage.objects for select to public
  using (bucket_id = 'avatars');

create policy "Students can upload own avatar"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "Students can update own avatar"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "Students can delete own avatar"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
