-- Which migrations newer than the history map a database has, judged by what they
-- leave behind and not by the names in the ledger. Reads the catalog only.
WITH probe (migration, kind, object, detail) AS (VALUES
  ('1765800000_xp_integrity_hardening.sql', 'column', 'user_profiles', 'streak_tz_lo_min'),
  ('1765900000_read_backup_snapshot.sql', 'function', 'read_backup_snapshot', ''),
  ('1765900010_task_subtasks.sql', 'column', 'tasks', 'subtasks'),
  ('1765900011_api_key_active_limit.sql', 'function', 'enforce_api_key_active_limit', ''),
  ('1796912600_research_goal_progress_source.sql', 'column', 'research_goals', 'progress_source'),
  ('1796912602_atomic_research_backup_clear.sql', 'function', 'research_clear_snapshot', ''),
  ('1796912603_track_idea_task_promotions.sql', 'column', 'tasks', 'source_idea_id'),
  ('1796912604_read_backup_snapshot_with_projects.sql', 'function', 'read_backup_snapshot_with_projects', ''),
  ('1796912605_restore_project_backup_pair.sql', 'function', 'restore_project_backup_pair', ''),
  ('1796912606_research_milestone_project_fk.sql', 'constraint', 'research_milestones', 'research_milestones_project_owner_fkey'),
  ('1796912607_idea_research_details.sql', 'column', 'ideas', 'success_criteria'),
  ('1796913400_global_search_tags_and_phrases.sql', 'function', 'global_search', 'websearch_to_tsquery'),
  ('1796913500_grant_achievements.sql', 'function', 'grant_achievements', ''),
  ('1796913501_topic_paper_roles.sql', 'column', 'topic_papers', 'role'),
  ('1796913502_paper_venue_and_publisher.sql', 'column', 'papers', 'venue'),
  ('1796913503_paper_work_type.sql', 'column', 'papers', 'work_type'),
  ('1796913504_restore_workspace_backup.sql', 'function', 'restore_workspace_backup', ''),
  ('1796913700_save_idea_if_current.sql', 'function', 'save_idea_with_links_if_current', ''),
  ('1796913701_api_idempotent_create.sql', 'function', 'api_create_idempotent', ''),
  ('1796913710_global_search_scopes_weights_matched_field.sql', 'function', 'global_search', 'p_entity_types'),
  ('1796913720_idea_priority_and_pins.sql', 'column', 'ideas', 'pin_order'),
  ('1796914100_promote_feed_item_transaction.sql', 'function', 'promote_feed_item', ''),
  ('1796914300_notes_archived_at.sql', 'column', 'notes', 'archived_at'),
  ('1796914600_topic_kind_memo_pins.sql', 'column', 'topics', 'kind'),
  ('1796914920_feed_triage_fields.sql', 'column', 'feed_items', 'triage_note'),
  ('1796914960_paper_locators_position_links.sql', 'column', 'papers', 'citation_key'),
  ('1796915300_realtime_delete_owner_notes.sql', 'replica identity', 'notes', 'notes_id_user_id_key'),
  ('1796915301_realtime_delete_owner_papers.sql', 'replica identity', 'papers', 'papers_id_user_id_key'),
  ('1796915302_realtime_delete_owner_ideas.sql', 'replica identity', 'ideas', 'ideas_id_user_id_key'),
  ('1796915303_realtime_delete_owner_tasks.sql', 'replica identity', 'tasks', 'tasks_id_user_id_key'),
  ('1796915304_realtime_delete_owner_feed_items.sql', 'replica identity', 'feed_items', 'feed_items_id_user_id_key'),
  ('1796915400_shared_request_limits.sql', 'function', 'consume_request_limit', ''),
  ('1796915500_clear_without_table_locks.sql', 'function', 'research_clear_if_current', 'pg_try_advisory_xact_lock'),
  ('1796915600_pin_definer_search_path.sql', 'search_path', 'evaluate_user_streaks', 'search_path=public'),
  ('1796915700_idea_evidence_place_quote.sql', 'function', 'save_idea_with_links', '''locator''')
)
SELECT migration, CASE kind
  WHEN 'column' THEN EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = to_regclass('public.' || object) AND attname = detail AND NOT attisdropped)
  WHEN 'constraint' THEN EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = to_regclass('public.' || object) AND conname = detail)
  WHEN 'replica identity' THEN EXISTS (
    SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
    WHERE i.indrelid = to_regclass('public.' || object) AND c.relname = detail AND i.indisreplident AND i.indisvalid)
  WHEN 'function' THEN EXISTS (
    SELECT 1 FROM pg_proc
    WHERE pronamespace = 'public'::regnamespace AND proname = object AND position(detail IN prosrc) > 0)
  WHEN 'search_path' THEN EXISTS (
    SELECT 1 FROM pg_proc
    WHERE pronamespace = 'public'::regnamespace AND proname = object AND detail = ANY (proconfig))
END AS applied
FROM probe
ORDER BY migration;
