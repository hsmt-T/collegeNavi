-- 契約は運営が管理する。学校担当者向けAPIからは更新させない。
CREATE TABLE college_contracts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  college_id INTEGER NOT NULL REFERENCES colleges(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK(status IN ('active', 'cancelled')),
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  CHECK(julianday(starts_at) IS NOT NULL AND julianday(ends_at) IS NOT NULL AND julianday(ends_at) > julianday(starts_at))
);
CREATE INDEX college_contracts_by_college ON college_contracts(college_id, status);
-- 外部処理中断・遅延にも備え、送信したrevisionごとのキーを保持する。
CREATE TABLE college_search_vectors (
  college_id INTEGER NOT NULL REFERENCES colleges(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  vector_id TEXT NOT NULL UNIQUE,
  PRIMARY KEY(college_id, revision)
);
