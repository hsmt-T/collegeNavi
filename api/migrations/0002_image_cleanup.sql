-- R2削除はDBと同時にコミットできないため、削除意図を永続化する。
CREATE TABLE r2_cleanup (
  key TEXT PRIMARY KEY NOT NULL,
  ready_at TEXT NOT NULL
);
CREATE TRIGGER imgs_cleanup AFTER DELETE ON imgs
BEGIN
  INSERT INTO r2_cleanup (key, ready_at) VALUES (OLD.key, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  ON CONFLICT(key) DO UPDATE SET ready_at = excluded.ready_at;
END;
