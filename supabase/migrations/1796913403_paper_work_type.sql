-- Keep the kind of work a paper is (journal article, conference paper, ...)
-- so bibliography exports can emit the matching entry type. Existing rows keep
-- NULL and continue to export as articles.
ALTER TABLE public.papers
  ADD COLUMN IF NOT EXISTS work_type text;

ALTER TABLE public.papers
  ADD CONSTRAINT papers_work_type_check CHECK (
    work_type IS NULL OR work_type IN (
      'journal-article', 'proceedings-article', 'book-chapter', 'book',
      'preprint', 'dissertation', 'report', 'other'
    )
  );
