-- +goose Up
CREATE TABLE daily_letters (
  user_id BIGINT UNSIGNED NOT NULL,
  day DATE NOT NULL,
  selection JSON NOT NULL,
  created_at DATETIME(6) NOT NULL,
  finished_at DATETIME(6) NULL,
  PRIMARY KEY (user_id, day),
  CONSTRAINT fk_daily_letters_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- +goose Down
DROP TABLE daily_letters;
