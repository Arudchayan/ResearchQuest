CREATE UNLOGGED TABLE request_limits (
    key TEXT PRIMARY KEY CHECK (char_length(key) <= 200),
    used INTEGER NOT NULL,
    resets_at TIMESTAMP WITH TIME ZONE NOT NULL
);
