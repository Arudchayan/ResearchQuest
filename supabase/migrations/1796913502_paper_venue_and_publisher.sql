-- Keep the venue (journal, proceedings, ...) and publisher a paper lookup or
-- manual capture supplies. Both are optional free text, so existing rows are
-- unchanged and no backfill is needed.
ALTER TABLE public.papers
  ADD COLUMN IF NOT EXISTS venue text,
  ADD COLUMN IF NOT EXISTS publisher text;

ALTER TABLE public.papers
  ADD CONSTRAINT papers_venue_length_check CHECK (venue IS NULL OR char_length(venue) <= 500),
  ADD CONSTRAINT papers_publisher_length_check CHECK (publisher IS NULL OR char_length(publisher) <= 500);
