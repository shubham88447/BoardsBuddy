-- ============================================================================
-- BoardsBuddy - Migration: Enable AI Vision for Diagrams, Crosswords & Regional Scans
-- Enables `vision_enabled = true` on `public.ai_settings` so cropped regions
-- from "Scan Question" (crosswords, geometry/science diagrams, Hindi/Marathi papers)
-- can be sent alongside extracted text to eligible free-tier multimodal models.
-- Administrators can still toggle this off anytime in Admin Panel -> AI Assistant.
-- Safe and idempotent to run in Supabase Dashboard -> SQL Editor.
-- ============================================================================

update public.ai_settings
set
  vision_enabled = true,
  updated_at = timezone('utc'::text, now())
where id = 'default';
