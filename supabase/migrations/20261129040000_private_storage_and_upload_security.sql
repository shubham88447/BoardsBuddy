-- ============================================================================
-- Migration: Private Storage Separation, Bucket Security Limits & Backfill
-- Secures SEC-01, SEC-07, and SEC-11 without deleting existing storage files.
-- Safe and idempotent to run on an existing production Supabase project.
-- ============================================================================

-- 1. Provision public-materials (textbooks), harden study-materials (private),
--    and enforce file size & MIME type allowlists at the bucket level.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('public-materials', 'public-materials', true, 26214400, array['application/pdf']),
  ('study-materials', 'study-materials', false, 26214400, array['application/pdf']),
  ('chapter-thumbnails', 'chapter-thumbnails', true, 5242880, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- 2. Add normalized storage columns on public.resources
alter table public.resources
  add column if not exists storage_bucket text,
  add column if not exists storage_path text;

create index if not exists idx_resources_storage_bucket_path
  on public.resources(storage_bucket, storage_path);

-- 3. Non-destructive backfill for storage_bucket and storage_path from existing file_url values
update public.resources
set
  storage_bucket = coalesce(
    storage_bucket,
    case
      when file_url ~ '/storage/v1/object/(?:public|authenticated|sign)/([^/]+)/([^?#]+)' then
        (regexp_match(file_url, '/storage/v1/object/(?:public|authenticated|sign)/([^/]+)/([^?#]+)'))[1]
      when file_url ~ '^(public-materials|study-materials|chapter-thumbnails)/(.+)$' then
        (regexp_match(file_url, '^(public-materials|study-materials|chapter-thumbnails)/(.+)$'))[1]
      else null
    end
  ),
  storage_path = coalesce(
    storage_path,
    case
      when file_url ~ '/storage/v1/object/(?:public|authenticated|sign)/([^/]+)/([^?#]+)' then
        (regexp_match(file_url, '/storage/v1/object/(?:public|authenticated|sign)/([^/]+)/([^?#]+)'))[2]
      when file_url ~ '^(public-materials|study-materials|chapter-thumbnails)/(.+)$' then
        (regexp_match(file_url, '^(public-materials|study-materials|chapter-thumbnails)/(.+)$'))[2]
      else null
    end
  )
where file_url is not null
  and (storage_bucket is null or storage_path is null);

-- 4. Strip permanent /object/public/study-materials/ URLs from non-textbook resource rows
--    (preserves the object reference as bucket/path so StorageService loads it via .download() / signed URLs)
update public.resources
set file_url = storage_bucket || '/' || storage_path
where storage_bucket = 'study-materials'
  and storage_path is not null
  and type <> 'textbook'
  and file_url like '%/storage/v1/object/public/%';

-- 5. Enforce least-privilege Supabase Storage policies across public and private buckets
drop policy if exists "Public read access for textbooks and thumbnails" on storage.objects;
drop policy if exists "Public read access for study assets" on storage.objects;
drop policy if exists "Authenticated users can read private study materials" on storage.objects;
drop policy if exists "Public read access for public-materials and thumbnails" on storage.objects;
drop policy if exists "Legacy public read access for existing textbook objects" on storage.objects;
drop policy if exists "Admins can upload study assets" on storage.objects;
drop policy if exists "Admins can update study assets" on storage.objects;
drop policy if exists "Admins can delete study assets" on storage.objects;

-- 5a. Intentionally public buckets: public-materials (textbooks) and chapter-thumbnails
create policy "Public read access for public-materials and thumbnails"
  on storage.objects for select to public
  using (bucket_id in ('public-materials', 'chapter-thumbnails'));

-- 5b. Transitional non-destructive policy keeping previously uploaded textbook files accessible
create policy "Legacy public read access for existing textbook objects"
  on storage.objects for select to public
  using (bucket_id = 'study-materials' and name like 'textbooks/%');

-- 5c. Authenticated read access for private protected materials (notes, short notes, PYQs, solutions)
create policy "Authenticated users can read private study materials"
  on storage.objects for select to authenticated
  using (bucket_id = 'study-materials');

-- 5d. Strictly admin-only upload, update, and delete permissions across all study buckets
create policy "Admins can upload study assets"
  on storage.objects for insert to authenticated
  with check (
    bucket_id in ('public-materials', 'study-materials', 'chapter-thumbnails')
    and public.is_admin()
  );

create policy "Admins can update study assets"
  on storage.objects for update to authenticated
  using (
    bucket_id in ('public-materials', 'study-materials', 'chapter-thumbnails')
    and public.is_admin()
  )
  with check (
    bucket_id in ('public-materials', 'study-materials', 'chapter-thumbnails')
    and public.is_admin()
  );

create policy "Admins can delete study assets"
  on storage.objects for delete to authenticated
  using (
    bucket_id in ('public-materials', 'study-materials', 'chapter-thumbnails')
    and public.is_admin()
  );
