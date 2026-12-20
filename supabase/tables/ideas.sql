CREATE TABLE ideas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT,
    stage VARCHAR(50) DEFAULT 'Seed',
    linked_note_ids TEXT[] DEFAULT '{}',
    linked_paper_ids TEXT[] DEFAULT '{}',
    success_criteria TEXT,
    falsification_criteria TEXT,
    evidence_annotations JSONB NOT NULL DEFAULT '{}'::jsonb,
    stage_history JSONB NOT NULL DEFAULT '[]'::jsonb,
    next_review_date DATE,
    archived_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);