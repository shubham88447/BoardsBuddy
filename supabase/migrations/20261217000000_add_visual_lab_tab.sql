-- ============================================================================
-- Migration: Add Built-In Public "Visual Lab" Study Tab
-- Surfaces Mind Maps, 2-Min Diagram Guides & Interactive Concept Animations
-- directly in the Study Navigation bar (publicly accessible without sign-in).
-- Safe and idempotent to run in Supabase Dashboard -> SQL Editor.
-- ============================================================================

insert into public.study_tabs (
  tab_key,
  label,
  icon_key,
  resource_type,
  target_url,
  is_built_in,
  is_visible,
  requires_auth,
  display_order
)
values (
  'visual-lab',
  'Visual Lab',
  'star',
  null,
  'pages/visual-lab.html',
  true,
  true,
  false,
  15
)
on conflict (tab_key) do nothing;
