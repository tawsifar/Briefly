-- ============================================================
-- Briefly: Supabase Database Schema (Production Reference)
-- Matches live tables, RLS policies, and cross-device sharing
-- ============================================================

-- 1. Private user briefs table
CREATE TABLE IF NOT EXISTS public.briefs (
  id TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'NEEDS REVIEW',
  source_text TEXT,
  brief_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_shared BOOLEAN NOT NULL DEFAULT false,
  shared_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (id, user_id)
);

ALTER TABLE public.briefs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own briefs"
  ON public.briefs FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

CREATE POLICY "Users can insert their own briefs"
  ON public.briefs FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

CREATE POLICY "Users can update their own briefs"
  ON public.briefs FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

CREATE POLICY "Users can delete their own briefs"
  ON public.briefs FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = user_id);

CREATE INDEX IF NOT EXISTS idx_briefs_user_id ON public.briefs(user_id);
CREATE INDEX IF NOT EXISTS idx_briefs_updated_at ON public.briefs(updated_at DESC);

-- 2. Publicly shared briefs table (sanitized snapshots, no raw private source)
CREATE TABLE IF NOT EXISTS public.shared_briefs (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'NEEDS REVIEW',
  brief_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.shared_briefs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read shared briefs"
  ON public.shared_briefs FOR SELECT
  TO anon, authenticated
  USING (true);

CREATE POLICY "Users can insert own shared briefs"
  ON public.shared_briefs FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

CREATE POLICY "Users can update own shared briefs"
  ON public.shared_briefs FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

CREATE POLICY "Users can delete own shared briefs"
  ON public.shared_briefs FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = user_id);

CREATE INDEX IF NOT EXISTS idx_shared_briefs_user_id ON public.shared_briefs(user_id);
