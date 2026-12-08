-- +goose Up
ALTER TABLE user_entries
  ADD COLUMN later_at DATETIME(6) NULL,
  ADD KEY idx_user_entries_later (user_id, later_at);

-- +goose Down
ALTER TABLE user_entries DROP INDEX idx_user_entries_later, DROP COLUMN later_at;
