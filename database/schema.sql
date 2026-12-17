-- ASTRA AI CLOUD reference schema for Supabase PostgreSQL.
-- Apply this only after connecting a Supabase project. The current app still uses
-- Firebase Authentication/Firestore until the Supabase adapter is configured.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public.user_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_uid TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL DEFAULT 'ASTRA User',
  theme TEXT NOT NULL DEFAULT 'dark' CHECK (theme IN ('dark', 'light')),
  access_mode TEXT NOT NULL DEFAULT 'free_cloud' CHECK (access_mode IN ('free_local', 'free_cloud', 'personal_key')),
  allow_paid_fallback BOOLEAN NOT NULL DEFAULT FALSE,
  default_provider TEXT NOT NULL DEFAULT 'gemini',
  default_model_id TEXT NOT NULL DEFAULT 'provider-discovery-required',
  ollama_endpoint TEXT NOT NULL DEFAULT 'http://127.0.0.1:11434',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.project_folders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  system_instruction TEXT NOT NULL DEFAULT '',
  default_provider TEXT NOT NULL DEFAULT 'gemini',
  default_model_id TEXT NOT NULL DEFAULT 'provider-discovery-required',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  project_id UUID REFERENCES public.project_folders(id) ON DELETE SET NULL,
  title TEXT NOT NULL DEFAULT 'New Conversation',
  pinned BOOLEAN NOT NULL DEFAULT FALSE,
  provider TEXT NOT NULL DEFAULT 'gemini',
  model_id TEXT NOT NULL DEFAULT 'provider-discovery-required',
  thinking_config JSONB NOT NULL DEFAULT '{"level":"auto","responseLength":"balanced","streaming":true}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content TEXT NOT NULL,
  provider TEXT,
  model_id TEXT,
  thinking_level TEXT,
  thinking_summary TEXT,
  attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
  grounding_sources JSONB NOT NULL DEFAULT '[]'::jsonb,
  usage_stats JSONB,
  latency_ms INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.usage_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  model_id TEXT NOT NULL,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  estimated_cost_usd NUMERIC(12, 6) NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  access_mode TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Provider credentials are service-role-only. Never grant direct browser access
-- to ciphertext or encryption metadata.
CREATE TABLE IF NOT EXISTS public.encrypted_provider_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('openai', 'gemini', 'anthropic', 'xai', 'deepseek')),
  ciphertext_b64 TEXT NOT NULL,
  iv_b64 TEXT NOT NULL,
  auth_tag_b64 TEXT NOT NULL,
  masked_preview TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, provider)
);

CREATE INDEX IF NOT EXISTS project_folders_user_id_idx ON public.project_folders(user_id);
CREATE INDEX IF NOT EXISTS conversations_user_updated_idx ON public.conversations(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS messages_conversation_created_idx ON public.messages(conversation_id, created_at);
CREATE INDEX IF NOT EXISTS usage_records_user_created_idx ON public.usage_records(user_id, created_at DESC);

ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usage_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.encrypted_provider_keys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_profiles_self ON public.user_profiles;
CREATE POLICY user_profiles_self ON public.user_profiles
  FOR ALL TO authenticated
  USING (auth_uid = (SELECT auth.uid())::text)
  WITH CHECK (auth_uid = (SELECT auth.uid())::text);

DROP POLICY IF EXISTS project_folders_owner ON public.project_folders;
CREATE POLICY project_folders_owner ON public.project_folders
  FOR ALL TO authenticated
  USING (
    user_id IN (SELECT id FROM public.user_profiles WHERE auth_uid = (SELECT auth.uid())::text)
  )
  WITH CHECK (
    user_id IN (SELECT id FROM public.user_profiles WHERE auth_uid = (SELECT auth.uid())::text)
  );

DROP POLICY IF EXISTS conversations_owner ON public.conversations;
CREATE POLICY conversations_owner ON public.conversations
  FOR ALL TO authenticated
  USING (
    user_id IN (SELECT id FROM public.user_profiles WHERE auth_uid = (SELECT auth.uid())::text)
  )
  WITH CHECK (
    user_id IN (SELECT id FROM public.user_profiles WHERE auth_uid = (SELECT auth.uid())::text)
  );

DROP POLICY IF EXISTS messages_owner ON public.messages;
CREATE POLICY messages_owner ON public.messages
  FOR ALL TO authenticated
  USING (
    user_id IN (SELECT id FROM public.user_profiles WHERE auth_uid = (SELECT auth.uid())::text)
    AND EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = messages.conversation_id AND c.user_id = messages.user_id
    )
  )
  WITH CHECK (
    user_id IN (SELECT id FROM public.user_profiles WHERE auth_uid = (SELECT auth.uid())::text)
    AND EXISTS (
      SELECT 1 FROM public.conversations c
      WHERE c.id = messages.conversation_id AND c.user_id = messages.user_id
    )
  );

DROP POLICY IF EXISTS usage_records_owner ON public.usage_records;
CREATE POLICY usage_records_owner ON public.usage_records
  FOR ALL TO authenticated
  USING (
    user_id IN (SELECT id FROM public.user_profiles WHERE auth_uid = (SELECT auth.uid())::text)
  )
  WITH CHECK (
    user_id IN (SELECT id FROM public.user_profiles WHERE auth_uid = (SELECT auth.uid())::text)
  );

-- No authenticated/anon policies for encrypted_provider_keys. Only the backend
-- service role may access this table. Keep SUPABASE_SERVICE_ROLE_KEY server-side.
REVOKE ALL ON public.encrypted_provider_keys FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.encrypted_provider_keys TO service_role;

-- Private user-library bucket. Store objects under <auth.uid()>/<filename>.
INSERT INTO storage.buckets (id, name, public)
VALUES ('astra-user-library', 'astra-user-library', FALSE)
ON CONFLICT (id) DO UPDATE SET public = FALSE;

DROP POLICY IF EXISTS astra_library_read_own ON storage.objects;
CREATE POLICY astra_library_read_own ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'astra-user-library' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);

DROP POLICY IF EXISTS astra_library_insert_own ON storage.objects;
CREATE POLICY astra_library_insert_own ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'astra-user-library' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);

DROP POLICY IF EXISTS astra_library_update_own ON storage.objects;
CREATE POLICY astra_library_update_own ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'astra-user-library' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text)
  WITH CHECK (bucket_id = 'astra-user-library' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);

DROP POLICY IF EXISTS astra_library_delete_own ON storage.objects;
CREATE POLICY astra_library_delete_own ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'astra-user-library' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);
