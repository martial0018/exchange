CREATE TABLE IF NOT EXISTS account_push_tokens (
    token TEXT PRIMARY KEY CHECK (length(token) BETWEEN 50 AND 4096),
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    platform TEXT NOT NULL DEFAULT 'android' CHECK (platform = 'android'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS account_push_tokens_user_updated_idx
    ON account_push_tokens (user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS account_push_events (
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    event_id TEXT NOT NULL CHECK (length(event_id) BETWEEN 1 AND 128),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, event_id)
);

CREATE INDEX IF NOT EXISTS account_push_events_user_created_idx
    ON account_push_events (user_id, created_at DESC);
