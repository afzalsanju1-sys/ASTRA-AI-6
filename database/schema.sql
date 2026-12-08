-- ASTRA AI 6 Reference Database Schema (PostgreSQL / Supabase RLS)
-- Stores user profiles, folders, conversations, messages, model preferences, and usage logs.
-- Personal API keys remain encrypted server-side and are never returned to the client.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS user_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_uid TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL DEFAULT 'ASTRA User',
  theme TEXT NOT NULL DEFAULT 'dark' CHECK (theme IN ('dark', 'light')),
  access_mode TEXT NOT NULL DEFAULT 'free_cloud' CHECK (access_mode IN ('free_local', 'free_cloud', 'personal_key')),
  allow_paid_fallback BOOLEAN NOT NULL DEFAULT FALSE,
  default_provider TEXT NOT NULL DEFAULT 'gemini',
  default_model_id TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
  ollama_endpoint TEXT NOT NULL DEFAULT 'http://127.0.0.1:11434',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS project_folders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  system_instruction TEXT NOT NULL DEFAULT '',
  default_provider TEXT NOT NULL DEFAULT 'gemini',
  default_model_id TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
  project_id UUID REFERENCES project_folders(id) ON DELETE SET NULL,
  title TEXT NOT NULL DEFAULT 'New Conversation',
  pinned BOOLEAN NOT NULL DEFAULT FALSE,
  provider TEXT NOT NULL DEFAULT 'gemini',
  model_id TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
  thinking_config JSONB NOT NULL DEFAULT '{"level":"auto","responseLength":"balanced","streaming":true}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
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

CREATE TABLE IF NOT EXISTS usage_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  model_id TEXT NOT NULL,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  estimated_cost_usd NUMERIC(12, 6) NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  access_mode TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS encrypted_provider_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES user_profiles(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('openai', 'gemini', 'anthropic', 'xai', 'deepseek')),
  ciphertext_b64 TEXT NOT NULL,
  iv_b64 TEXT NOT NULL,
  auth_tag_b64 TEXT NOT NULL,
  masked_preview TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, provider)
);

-- Enable Row Level Security (RLS)
ALTER TABLE user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE usage_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE encrypted_provider_keys ENABLE ROW LEVEL SECURITY;

-- Policies enforce strict user ownership
CREATE POLICY user_profiles_self ON user_profiles
  USING (auth_uid = current_setting('app.current_user_uid', TRUE));

CREATE POLICY project_folders_owner ON project_folders
  USING (user_id IN (SELECT id FROM user_profiles WHERE auth_uid = current_setting('app.current_user_uid', TRUE)));

CREATE POLICY conversations_owner ON conversations
  USING (user_id IN (SELECT id FROM user_profiles WHERE auth_uid = current_setting('app.current_user_uid', TRUE)));

CREATE POLICY messages_owner ON messages
  USING (user_id IN (SELECT id FROM user_profiles WHERE auth_uid = current_setting('app.current_user_uid', TRUE)));

CREATE POLICY usage_records_owner ON usage_records
  USING (user_id IN (SELECT id FROM user_profiles WHERE auth_uid = current_setting('app.current_user_uid', TRUE)));

CREATE POLICY encrypted_keys_owner ON encrypted_provider_keys
  USING (user_id IN (SELECT id FROM user_profiles WHERE auth_uid = current_setting('app.current_user_uid', TRUE)));
