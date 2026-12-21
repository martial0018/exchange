CREATE TABLE IF NOT EXISTS users (
    id BIGSERIAL PRIMARY KEY,
    username TEXT NOT NULL,
    email TEXT NOT NULL,
    full_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
    wallet JSONB NOT NULL DEFAULT '[]'::jsonb,
    funding_wallet JSONB NOT NULL DEFAULT '[]'::jsonb,
    futures_wallet JSONB NOT NULL DEFAULT '[]'::jsonb,
    transactions JSONB NOT NULL DEFAULT '[]'::jsonb,
    notifications JSONB NOT NULL DEFAULT '[]'::jsonb,
    balance_jobs JSONB NOT NULL DEFAULT '[]'::jsonb,
    open_orders JSONB NOT NULL DEFAULT '[]'::jsonb,
    order_history JSONB NOT NULL DEFAULT '[]'::jsonb,
    futures_positions JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_login_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS users_username_ci_idx ON users (LOWER(username));
CREATE UNIQUE INDEX IF NOT EXISTS users_email_ci_idx ON users (LOWER(email));
CREATE UNIQUE INDEX IF NOT EXISTS users_single_admin_idx ON users (role) WHERE role = 'admin';

CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS sessions_expires_at_idx ON sessions (expires_at);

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

CREATE TABLE IF NOT EXISTS login_attempts (
    identifier TEXT PRIMARY KEY,
    attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admin_audit_log (
    id BIGSERIAL PRIMARY KEY,
    actor_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
    target_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
    action TEXT NOT NULL CHECK (action IN ('balance_adjustment', 'balance_credit', 'wallet_reset', 'price_adjustment', 'deposit_address_update')),
    before_wallet JSONB NOT NULL,
    after_wallet JSONB NOT NULL,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    request_id TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (actor_id, request_id)
);

CREATE INDEX IF NOT EXISTS admin_audit_log_created_at_idx ON admin_audit_log (created_at DESC);
CREATE INDEX IF NOT EXISTS admin_audit_log_target_user_idx ON admin_audit_log (target_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS market_price_adjustments (
    market_type TEXT NOT NULL CHECK (market_type IN ('spot', 'futures')),
    symbol TEXT NOT NULL CHECK (symbol ~ '^[A-Z0-9]{2,30}$'),
    percentage NUMERIC(7, 3) NOT NULL CHECK (percentage >= -99.990 AND percentage <= 1000.000),
    updated_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (market_type, symbol)
);

CREATE TABLE IF NOT EXISTS crypto_deposit_addresses (
    asset TEXT NOT NULL CHECK (asset IN ('USDT', 'BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'ADA', 'DOGE', 'AVAX')),
    network TEXT NOT NULL CHECK (network IN ('Algorand', 'Aptos', 'Arbitrum One', 'Avalanche C-Chain', 'Base', 'Bitcoin', 'Bitcoin Cash', 'BNB Smart Chain (BEP-20)', 'Cardano', 'Celo', 'Cosmos Hub', 'Cronos', 'Dogecoin', 'Ethereum (ERC-20)', 'Filecoin', 'Gnosis Chain', 'Hedera', 'Injective', 'Litecoin', 'Linea', 'Mantle', 'NEAR', 'Optimism', 'Osmosis', 'Polkadot', 'Polygon PoS', 'Scroll', 'Sei', 'Solana', 'Stellar', 'Sui', 'Tezos', 'TON', 'Tron (TRC-20)', 'XRP Ledger', 'zkSync Era')),
    address TEXT NOT NULL CHECK (length(address) BETWEEN 1 AND 200),
    memo TEXT NOT NULL DEFAULT '' CHECK (length(memo) <= 120),
    updated_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (asset, network)
);

CREATE TABLE IF NOT EXISTS support_threads (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS support_threads_one_open_per_user_idx
    ON support_threads (user_id) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS support_threads_updated_at_idx ON support_threads (updated_at DESC);

CREATE TABLE IF NOT EXISTS support_messages (
    id BIGSERIAL PRIMARY KEY,
    thread_id BIGINT NOT NULL REFERENCES support_threads(id) ON DELETE CASCADE,
    sender_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    sender_role TEXT NOT NULL CHECK (sender_role IN ('user', 'admin')),
    body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS support_messages_thread_created_idx
    ON support_messages (thread_id, created_at, id);

CREATE TABLE IF NOT EXISTS identity_verification_submissions (
    id BIGSERIAL PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    document_type TEXT NOT NULL CHECK (document_type IN ('Identity card', 'Driver''s license', 'Passport')),
    document_mime_type TEXT NOT NULL CHECK (document_mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
    document_image BYTEA NOT NULL,
    document_back_mime_type TEXT CHECK (document_back_mime_type IS NULL OR document_back_mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
    document_back_image BYTEA,
    face_mime_type TEXT NOT NULL CHECK (face_mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
    face_image BYTEA NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    reviewed_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK ((document_back_image IS NULL) = (document_back_mime_type IS NULL))
);

CREATE INDEX IF NOT EXISTS identity_verification_submissions_created_at_idx
    ON identity_verification_submissions (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS identity_verification_submissions_user_created_idx
    ON identity_verification_submissions (user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS identity_verification_submissions_status_created_idx
    ON identity_verification_submissions (status, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS identity_verification_upload_chunks (
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    upload_id TEXT NOT NULL CHECK (upload_id ~ '^[0-9a-f-]{36}$'),
    chunk_index INTEGER NOT NULL CHECK (chunk_index >= 0),
    chunk_count INTEGER NOT NULL CHECK (chunk_count BETWEEN 1 AND 3),
    mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
    chunk_data BYTEA NOT NULL CHECK (octet_length(chunk_data) BETWEEN 1 AND 2500000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, upload_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS identity_verification_upload_chunks_created_at_idx
    ON identity_verification_upload_chunks (created_at);
