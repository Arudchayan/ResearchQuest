CREATE TABLE feed_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    source_id UUID REFERENCES feed_sources(id) ON DELETE SET NULL,
    type TEXT NOT NULL CHECK (type IN ('paper', 'job', 'news', 'custom')),
    title TEXT NOT NULL,
    summary TEXT,
    url TEXT,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'triaged', 'archived', 'promoted')),
    external_id TEXT,
    published_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    triage_note TEXT CHECK (triage_note IS NULL OR char_length(triage_note) <= 1000),
    dismiss_reason TEXT CHECK (dismiss_reason IS NULL OR dismiss_reason IN ('outside_scope', 'already_considered', 'insufficient_detail', 'other')),
    pinned_at TIMESTAMP WITH TIME ZONE,
    snoozed_until DATE
);
