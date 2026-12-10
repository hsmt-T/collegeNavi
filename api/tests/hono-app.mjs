import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
// Hono CLI専用。実際のD1/R2/AI/Vectorizeや本番の認証情報には接続しない。
import app from '../src/index.ts'
import { TestD1, TestR2, TestSearch } from './fixtures.mjs'
const db = new TestD1(resolve('migrations'))
db.sqlite.exec(
  "INSERT INTO colleges (name) VALUES ('CLI学校'), ('CLI他校'); INSERT INTO clients (name, email, password_hash) VALUES ('CLI担当', 'cli@example.com', 'unused'); INSERT INTO client_colleges VALUES (1, 1); INSERT INTO college_contracts (college_id, status, starts_at, ends_at) VALUES (1, 'active', '2020-01-01T00:00:00Z', '2099-01-01T00:00:00Z')",
)
db.sqlite
  .prepare('INSERT INTO auth_sessions VALUES (?, 1, ?)')
  .run(
    'cli-session',
    JSON.parse(readFileSync(resolve('tests/hono-state.json'), 'utf8'))
      .expiresAt,
  )
const index = new TestSearch()
const bindings = {
  D1: db,
  R2: new TestR2(),
  AI: index,
  VECTORIZE: index,
  JWT_SECRET: 'cli-test-only-secret-32-bytes-minimum',
}
// 各リクエストには正規の認証ミドルウェアが適用される。失効検証もDBを通る。
const fetch = app.fetch
app.fetch = (request, _env, context) => fetch(request, bindings, context)
export default app
