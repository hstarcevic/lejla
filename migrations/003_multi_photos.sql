-- Migration: Multiple photos per timeline entry
-- Run this in Supabase SQL Editor (or via Management API)

-- 1. Add photos array column (JSONB array of Storage URLs / base64 fallbacks)
ALTER TABLE timeline_entries
  ADD COLUMN IF NOT EXISTS photos JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 2. Backfill: wrap existing single photo into the array
UPDATE timeline_entries
SET photos = jsonb_build_array(photo)
WHERE photo IS NOT NULL AND photos = '[]'::jsonb;

-- NOTE: the legacy `photo` column is intentionally kept for now so stale
-- PWA clients keep working during rollout. Drop it in a later cleanup:
--   ALTER TABLE timeline_entries DROP COLUMN photo;
