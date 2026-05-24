-- FleetPanda Meeting Summary Agent
-- Run this in Supabase SQL editor to initialize the schema.

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- PM user accounts
CREATE TABLE IF NOT EXISTS pms (
    id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email               TEXT UNIQUE NOT NULL,
    name                TEXT NOT NULL,
    google_sub          TEXT UNIQUE,
    slack_user_id       TEXT,
    onboarding_complete BOOLEAN NOT NULL DEFAULT FALSE,
    is_admin            BOOLEAN NOT NULL DEFAULT FALSE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Backfill for existing deployments where the column didn't exist yet.
ALTER TABLE pms ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT FALSE;

-- BYOK: each PM may supply their own Anthropic API key.
-- Stored Fernet-encrypted (same TOKEN_ENCRYPTION_KEY as OAuth refresh tokens).
-- NULL means "no key set" — backend falls back to the deployment's env-var key.
ALTER TABLE pms ADD COLUMN IF NOT EXISTS anthropic_api_key_encrypted TEXT;
ALTER TABLE pms ADD COLUMN IF NOT EXISTS anthropic_api_key_last4    TEXT;

-- Workspace-wide config (Avoma key, future Slack tokens, etc.).
-- Values Fernet-encrypted (same TOKEN_ENCRYPTION_KEY as PM tokens).
-- last4 is non-sensitive and shown in the admin UI to identify the active key.
-- Only admins (g.is_admin) may read/write these rows via the API.
CREATE TABLE IF NOT EXISTS app_config (
    key             TEXT PRIMARY KEY,
    value_encrypted TEXT NOT NULL,
    last4           TEXT,
    updated_by      UUID REFERENCES pms(id) ON DELETE SET NULL,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Tasks board (the source of /dashboard/tasks). Statuses expanded to 5 lanes.
CREATE TABLE IF NOT EXISTS tasks (
    id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    pm_id         UUID NOT NULL REFERENCES pms(id) ON DELETE CASCADE,
    draft_id      UUID REFERENCES draft_history(id) ON DELETE SET NULL,
    client_name   TEXT,
    description   TEXT NOT NULL,
    status        TEXT NOT NULL DEFAULT 'pending',
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at  TIMESTAMPTZ
);

-- Replace any pre-existing CHECK on tasks.status with the new 5-lane list.
ALTER TABLE tasks DROP CONSTRAINT IF EXISTS tasks_status_check;
ALTER TABLE tasks ADD CONSTRAINT tasks_status_check CHECK (
    status IN ('pending', 'in_progress', 'blocked', 'done', 'archived')
);

-- OAuth tokens — one row per PM, refresh token encrypted at rest
CREATE TABLE IF NOT EXISTS oauth_tokens (
    id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    pm_id         UUID NOT NULL REFERENCES pms(id) ON DELETE CASCADE,
    access_token  TEXT NOT NULL,
    refresh_token TEXT NOT NULL,  -- Fernet encrypted
    token_expiry  TIMESTAMPTZ NOT NULL,
    scopes        TEXT[] NOT NULL DEFAULT '{}',
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS oauth_tokens_pm_id_idx ON oauth_tokens(pm_id);

-- Style samples — past emails pasted in by PM during onboarding
CREATE TABLE IF NOT EXISTS style_samples (
    id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    pm_id        UUID NOT NULL REFERENCES pms(id) ON DELETE CASCADE,
    meeting_type TEXT NOT NULL CHECK (meeting_type IN (
        'onboarding', 'weekly_sync', 'qbr', 'kickoff', 'escalation', 'other'
    )),
    email_body   TEXT NOT NULL,
    client_name  TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Draft history — every draft the agent generates
CREATE TABLE IF NOT EXISTS draft_history (
    id                 UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    pm_id              UUID NOT NULL REFERENCES pms(id),
    avoma_meeting_id   TEXT NOT NULL,
    client_name        TEXT,
    meeting_type       TEXT,
    meeting_date       TIMESTAMPTZ,
    transcript         TEXT,
    agent_draft        TEXT,
    sent_draft         TEXT,
    gmail_draft_id     TEXT,
    status             TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (
        'pending', 'sent', 'discarded'
    )),
    was_edited         BOOLEAN,
    edit_diff          JSONB,
    slack_notified_at  TIMESTAMPTZ,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Client contact book
CREATE TABLE IF NOT EXISTS clients (
    id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    pm_id      UUID NOT NULL REFERENCES pms(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    email      TEXT NOT NULL,
    company    TEXT,
    UNIQUE (email, pm_id)
);

-- Sessions table for Flask session tokens
CREATE TABLE IF NOT EXISTS sessions (
    id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    pm_id      UUID NOT NULL REFERENCES pms(id) ON DELETE CASCADE,
    token      TEXT UNIQUE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '30 days')
);
