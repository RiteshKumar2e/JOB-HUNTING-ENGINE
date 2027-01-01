-- Columns used to join, filter or sort that had no index of their own.
CREATE INDEX jobs_state_score ON jobs (state, score DESC);
CREATE INDEX jobs_first_seen ON jobs (first_seen_at);
CREATE INDEX applications_status ON applications (status, updated_at DESC);
CREATE INDEX applications_follow_up ON applications (follow_up_at) WHERE follow_up_done = 0;
CREATE INDEX applications_resume ON applications (resume_id);
CREATE INDEX application_events_application ON application_events (application_id, id DESC);
CREATE INDEX drafts_application ON drafts (application_id);
CREATE INDEX emails_received ON emails (received_at DESC);
CREATE INDEX audit_log_entity ON audit_log (entity, entity_id);
