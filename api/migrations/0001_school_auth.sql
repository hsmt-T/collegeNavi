-- 初期構築用。旧 clients.college_id を持つDBには直接適用しない。
CREATE TABLE colleges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 100),
  location TEXT NOT NULL DEFAULT '',
  field TEXT NOT NULL DEFAULT '',
  site TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  features TEXT NOT NULL DEFAULT '',
  prefecture_code TEXT NOT NULL DEFAULT '' CHECK(prefecture_code = '' OR (prefecture_code GLOB '[0-4][0-9]' AND prefecture_code BETWEEN '01' AND '47')),
  publication_status TEXT NOT NULL DEFAULT 'draft' CHECK(publication_status IN ('draft', 'published', 'archived')),
  search_revision INTEGER NOT NULL DEFAULT 0 CHECK(search_revision >= 0)
);
CREATE TABLE clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 100),
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password_hash TEXT NOT NULL
);
CREATE TABLE client_colleges (
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  college_id INTEGER NOT NULL REFERENCES colleges(id) ON DELETE CASCADE,
  PRIMARY KEY(client_id, college_id)
);
CREATE INDEX client_colleges_by_college ON client_colleges(college_id, client_id);
CREATE TABLE auth_sessions (
  jti TEXT PRIMARY KEY NOT NULL,
  client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL CHECK(expires_at > 0)
);
CREATE INDEX auth_sessions_by_expiry ON auth_sessions(expires_at);
CREATE INDEX auth_sessions_by_client ON auth_sessions(client_id);
CREATE TABLE college_keywords (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  college_id INTEGER NOT NULL REFERENCES colleges(id) ON DELETE CASCADE,
  keyword TEXT NOT NULL CHECK(length(trim(keyword)) BETWEEN 1 AND 15),
  UNIQUE(college_id, keyword)
);
CREATE TRIGGER college_keywords_limit_insert BEFORE INSERT ON college_keywords
WHEN (SELECT count(*) FROM college_keywords WHERE college_id = NEW.college_id) >= 3
BEGIN SELECT RAISE(ABORT, 'keywords_limit'); END;
CREATE TRIGGER college_keywords_limit_update BEFORE UPDATE OF college_id ON college_keywords
WHEN NEW.college_id <> OLD.college_id AND (SELECT count(*) FROM college_keywords WHERE college_id = NEW.college_id) >= 3
BEGIN SELECT RAISE(ABORT, 'keywords_limit'); END;
CREATE TABLE events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  college_id INTEGER NOT NULL REFERENCES colleges(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  publication_status TEXT NOT NULL DEFAULT 'draft' CHECK(publication_status IN ('draft', 'published', 'archived')),
  CHECK(julianday(starts_at) IS NOT NULL AND julianday(ends_at) IS NOT NULL AND julianday(ends_at) > julianday(starts_at)),
  UNIQUE(college_id, id)
);
CREATE TABLE imgs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,
  alt TEXT NOT NULL DEFAULT '',
  college_id INTEGER NOT NULL REFERENCES colleges(id) ON DELETE CASCADE,
  event_id INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK(sort_order >= 0),
  FOREIGN KEY(college_id, event_id) REFERENCES events(college_id, id) ON DELETE CASCADE
);
CREATE INDEX events_by_college ON events(college_id, id);
CREATE INDEX imgs_by_college ON imgs(college_id, sort_order, id);
CREATE TABLE college_search_sync (
  college_id INTEGER PRIMARY KEY REFERENCES colleges(id) ON DELETE CASCADE,
  desired_revision INTEGER NOT NULL CHECK(desired_revision >= 0),
  indexed_revision INTEGER CHECK(indexed_revision >= 0),
  index_version TEXT NOT NULL,
  content_hash TEXT,
  status TEXT NOT NULL CHECK(status IN ('pending', 'submitted', 'ready', 'failed', 'deleting')),
  mutation_id TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK(attempt_count >= 0),
  last_error TEXT,
  updated_at TEXT NOT NULL
);
