-- Optional paper details: where in a journal the work is (volume, issue,
-- pages), the citation key an import carried, how far the reader has got, how
-- the record was captured, and further labelled links. Every column is
-- nullable, so existing rows and older clients are unaffected and the existing
-- owner-only row-level security covers them.
ALTER TABLE public.papers
  ADD COLUMN IF NOT EXISTS volume text,
  ADD COLUMN IF NOT EXISTS issue text,
  ADD COLUMN IF NOT EXISTS pages text,
  ADD COLUMN IF NOT EXISTS citation_key text,
  ADD COLUMN IF NOT EXISTS reading_position text,
  ADD COLUMN IF NOT EXISTS captured_from text,
  ADD COLUMN IF NOT EXISTS access_links jsonb;

ALTER TABLE public.papers
  DROP CONSTRAINT IF EXISTS papers_locators_length_check,
  DROP CONSTRAINT IF EXISTS papers_citation_key_check,
  DROP CONSTRAINT IF EXISTS papers_reading_position_check,
  DROP CONSTRAINT IF EXISTS papers_captured_from_check,
  DROP CONSTRAINT IF EXISTS papers_access_links_check;

ALTER TABLE public.papers
  ADD CONSTRAINT papers_locators_length_check CHECK (
    (volume IS NULL OR char_length(volume) <= 50)
    AND (issue IS NULL OR char_length(issue) <= 50)
    AND (pages IS NULL OR char_length(pages) <= 50)
  ),
  ADD CONSTRAINT papers_citation_key_check CHECK (
    citation_key IS NULL
    OR (char_length(citation_key) BETWEEN 1 AND 200 AND citation_key !~ '[[:space:],{}\\]')
  ),
  -- A page ("14", "14 of 32") or a percentage ("45%").
  ADD CONSTRAINT papers_reading_position_check CHECK (
    reading_position IS NULL
    OR reading_position ~ '^((100|[0-9]{1,2})%|[0-9]{1,6}( of [0-9]{1,6})?)$'
  ),
  ADD CONSTRAINT papers_captured_from_check CHECK (
    captured_from IS NULL
    OR captured_from IN ('manual', 'crossref', 'datacite', 'bibtex', 'ris', 'deep-research')
  ),
  -- At most ten {label, url} objects with web addresses. Counting the elements
  -- that match, so anything of another shape is refused.
  ADD CONSTRAINT papers_access_links_check CHECK (
    access_links IS NULL
    OR CASE
      WHEN jsonb_typeof(access_links) = 'array' AND octet_length(access_links::text) <= 30000
      THEN jsonb_array_length(access_links) <= 10
        AND jsonb_array_length(access_links) = jsonb_array_length(jsonb_path_query_array(
          access_links,
          'strict $[*] ? (@.type() == "object" && @.label.type() == "string" && @.url.type() == "string" && @.url like_regex "^https?://" flag "i")',
          '{}', true))
      ELSE false
    END
  );
