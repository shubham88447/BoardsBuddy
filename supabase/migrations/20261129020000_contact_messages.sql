-- ============================================================================
-- BoardsBuddy Migration: Contact Form Messages Backend
-- Enables authenticated and guest students to submit support/feedback messages
-- with insert-only public access and strict admin-only read/management RLS.
-- ============================================================================

create table if not exists public.contact_messages (
  id uuid default uuid_generate_v4() primary key,
  user_id uuid references auth.users(id) on delete set null,
  name text not null check (char_length(trim(name)) between 1 and 120),
  email text not null check (char_length(trim(email)) between 3 and 254),
  topic text not null check (char_length(trim(topic)) between 1 and 120),
  board_class_context text,
  message text not null check (char_length(trim(message)) between 5 and 5000),
  status text not null default 'new' check (status in ('new', 'reviewed', 'resolved')),
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

create index if not exists idx_contact_messages_created
  on public.contact_messages(status, created_at desc);

alter table public.contact_messages enable row level security;

drop policy if exists "Anyone can submit contact messages" on public.contact_messages;
create policy "Anyone can submit contact messages"
  on public.contact_messages for insert
  with check (
    status = 'new'
    and (user_id is null or auth.uid() = user_id)
  );

drop policy if exists "Admin can view contact messages" on public.contact_messages;
create policy "Admin can view contact messages"
  on public.contact_messages for select
  using (public.is_admin());

drop policy if exists "Admin can update contact messages" on public.contact_messages;
create policy "Admin can update contact messages"
  on public.contact_messages for update
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Admin can delete contact messages" on public.contact_messages;
create policy "Admin can delete contact messages"
  on public.contact_messages for delete
  using (public.is_admin());
