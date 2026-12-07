import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'

const root = new URL('../../', import.meta.url).href
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      context.parentURL?.startsWith(root) &&
      !context.parentURL.includes('/node_modules/') &&
      /^\.\.?\//.test(specifier) &&
      !/\.[a-z]+$/i.test(specifier)
    ) {
      return nextResolve(`${specifier}.ts`, context)
    }
    return nextResolve(specifier, context)
  },
})
const { default: app } = await import('../src/index.ts')
const { sign } = await import('hono/jwt')
const { ScryptPasswordHasher } = await import('../src/infra/auth/password.ts')
const secret = 'test-only-secret-for-school-api-32-bytes-minimum'

// 実際のSQLiteで、D1のprepare / batch（トランザクション）/ sessionを再現する。
class TestD1 {
  constructor() {
    this.sqlite = new DatabaseSync(':memory:')
    this.sqlite.exec('PRAGMA foreign_keys = ON')
    this.sqlite.exec(
      readFileSync(
        new URL('../migrations/0001_school_auth.sql', import.meta.url),
        'utf8',
      ),
    )
  }
  withSession() {
    return this
  }
  prepare(sql) {
    const db = this.sqlite
    let values = []
    const execute = () => {
      const statement = db.prepare(sql)
      const results = statement.columns().length ? statement.all(...values) : []
      let changes = 0
      if (!statement.columns().length)
        changes = Number(statement.run(...values).changes)
      else if (/^\s*(INSERT|UPDATE|DELETE)/i.test(sql))
        changes = Number(db.prepare('SELECT changes() AS n').get().n)
      return { success: true, results, meta: { changes } }
    }
    return {
      bind(...args) {
        values = args
        return this
      },
      execute,
      async first() {
        return execute().results[0] ?? null
      },
      async all() {
        return execute()
      },
      async run() {
        return execute()
      },
    }
  }
  async batch(statements) {
    this.sqlite.exec('BEGIN')
    try {
      const results = statements.map((statement) => statement.execute())
      this.sqlite.exec('COMMIT')
      return results
    } catch (error) {
      this.sqlite.exec('ROLLBACK')
      throw error
    }
  }
}
function setup() {
  const db = new TestD1()
  const bindings = { D1: db, JWT_SECRET: secret }
  const request = (
    path,
    { method = 'GET', body, token, raw, headers = {} } = {},
  ) =>
    app.request(
      path,
      {
        method,
        headers: {
          ...(body !== undefined || raw !== undefined
            ? { 'Content-Type': 'application/json' }
            : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...headers,
        },
        body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
      },
      bindings,
    )
  return { db, bindings, request }
}
const registration = {
  school_name: 'テスト大学',
  staff_name: '担当者',
  email: 'staff@example.com',
  password: ' test-password-123 ',
  password_confirmation: ' test-password-123 ',
}

test('登録→ログイン→所属学校取得・部分更新→ログアウトとJWT再利用拒否', async () => {
  const { db, request } = setup()
  try {
    const registered = await request('/auth/register', {
      method: 'POST',
      body: registration,
    })
    assert.equal(registered.status, 201)
    const me = await registered.json()
    assert.equal(me.client.name, registration.staff_name)
    assert.equal(me.colleges[0].name, registration.school_name)
    assert.equal('password_hash' in me.client, false)
    const stored = db.sqlite
      .prepare('SELECT password_hash FROM clients')
      .get().password_hash
    assert.match(stored, /^scrypt\$/)
    assert.notEqual(stored, registration.password)
    const login = await request('/auth/login', {
      method: 'POST',
      body: { email: 'STAFF@example.com', password: registration.password },
    })
    assert.equal(login.status, 200)
    const { access_token: token, token_type, expires_in } = await login.json()
    assert.equal(token_type, 'Bearer')
    assert.equal(expires_in, 3600)
    const self = await request('/me', { token })
    assert.equal(self.status, 200)
    assert.equal(self.headers.get('Cache-Control'), 'no-store')
    assert.equal(
      JSON.stringify(await self.json()).includes('password_hash'),
      false,
    )
    const initial = await request('/me/college', { token })
    assert.equal(initial.status, 200)
    const detail = await initial.json()
    assert.equal(detail.college.location, '')
    assert.deepEqual(detail.keywords, [])
    assert.deepEqual(detail.images, [])
    assert.deepEqual(detail.events, [])
    const patch = async (body) =>
      request('/me/college', { method: 'PATCH', token, body })
    const saved = await patch({
      location: '東京都',
      prefecture_code: '13',
      keywords: [' AI ', '実習'],
    })
    assert.equal(saved.status, 200)
    const updated = await saved.json()
    assert.equal(updated.college.name, registration.school_name)
    assert.equal(updated.college.search_revision, 1)
    assert.deepEqual(updated.keywords, ['AI', '実習'])
    assert.equal(
      db.sqlite.prepare('SELECT status FROM college_search_sync').get().status,
      'pending',
    )
    const same = await patch({ keywords: ['AI', '実習'] })
    assert.equal((await same.json()).college.search_revision, 1)
    const textOnly = await patch({ description: '紹介文' })
    assert.equal((await textOnly.json()).college.search_revision, 1)
    assert.equal(
      (await (await patch({ keywords: [] })).json()).college.search_revision,
      2,
    )
    for (const body of [
      {},
      { keywords: ['AI', ' AI '] },
      { keywords: ['a', 'b', 'c', 'd'] },
      { keywords: ['a'.repeat(16)] },
      { publication_status: 'published' },
      { id: 99 },
      { name: 'a'.repeat(101) },
      { description: 'a'.repeat(2001) },
      { prefecture_code: '48' },
      { site: 'javascript:alert(1)' },
    ]) {
      assert.equal(
        (await patch(body)).status,
        400,
        JSON.stringify(body).slice(0, 100),
      )
    }
    db.sqlite.exec("UPDATE colleges SET publication_status = 'published'")
    assert.equal((await patch({ keywords: ['変更不可'] })).status, 409)
    assert.equal(
      db.sqlite.prepare('SELECT count(*) AS n FROM college_keywords').get().n,
      0,
    )
    assert.equal(
      (await request('/auth/logout', { method: 'POST', token })).status,
      204,
    )
    for (const path of ['/me', '/me/college'])
      assert.equal((await request(path, { token })).status, 401)
    assert.equal(
      (await request('/auth/logout', { method: 'POST', token })).status,
      401,
    )
  } finally {
    db.sqlite.close()
  }
})

test('他校へのアクセス拒否と複数所属の明示選択、画像・イベントの集約', async () => {
  const { db, request } = setup()
  try {
    const a = await (
      await request('/auth/register', { method: 'POST', body: registration })
    ).json()
    const b = await (
      await request('/auth/register', {
        method: 'POST',
        body: { ...registration, email: 'other@example.com' },
      })
    ).json()
    const token = (
      await (
        await request('/auth/login', {
          method: 'POST',
          body: { email: registration.email, password: registration.password },
        })
      ).json()
    ).access_token
    const target = `/me/college?college_id=${b.colleges[0].id}`
    assert.equal((await request(target, { token })).status, 403)
    assert.equal(
      (
        await request(target, {
          token,
          method: 'PATCH',
          body: { name: '不正変更' },
        })
      ).status,
      403,
    )
    assert.equal(
      (await request('/me/college?college_id=invalid', { token })).status,
      400,
    )
    db.sqlite
      .prepare('INSERT INTO client_colleges VALUES (?, ?)')
      .run(a.client.id, b.colleges[0].id)
    assert.equal((await request('/me/college', { token })).status, 409)
    assert.equal((await request(target, { token })).status, 200)
    assert.equal(
      (await (await request('/me', { token })).json()).colleges.length,
      2,
    )
    db.sqlite
      .prepare(
        "INSERT INTO events (college_id, title, starts_at, ends_at) VALUES (?, '説明会', '2026-12-01T10:00:00+09:00', '2026-12-01T11:00:00+09:00')",
      )
      .run(b.colleges[0].id)
    db.sqlite
      .prepare(
        "INSERT INTO imgs (key, college_id, event_id) VALUES ('event.webp', ?, 1)",
      )
      .run(b.colleges[0].id)
    const detail = await (await request(target, { token })).json()
    assert.equal(detail.images[0].key, 'event.webp')
    assert.equal(detail.events[0].title, '説明会')
    db.sqlite
      .prepare('DELETE FROM client_colleges WHERE client_id = ?')
      .run(a.client.id)
    assert.equal((await request(target, { token })).status, 403)
    assert.equal((await request('/me/college', { token })).status, 404)
  } finally {
    db.sqlite.close()
  }
})

test('不正・期限切れ・異なる署名／audience／issuer・必須claim欠落を拒否', async () => {
  const { db, request } = setup()
  try {
    for (const path of ['/me', '/me/college'])
      assert.equal((await request(path)).status, 401)
    const now = Math.floor(Date.now() / 1000)
    const base = {
      sub: '1',
      jti: 'test-jti',
      iat: now,
      exp: now + 3600,
      iss: 'collegenavi-api',
      aud: 'collegenavi-school',
    }
    const variants = [
      { ...base, exp: now - 1 },
      { ...base, iss: 'other' },
      { ...base, aud: 'other' },
      { ...base, exp: undefined },
      { ...base, sub: '0' },
      { ...base, iat: now + 100 },
      { ...base, jti: undefined },
      { ...base, sub: '1e2' },
    ]
    const tokens = [
      'invalid',
      await sign(base, 'different-secret', 'HS256'),
      await sign(base, secret, 'HS512'),
    ]
    for (const payload of variants)
      tokens.push(await sign(payload, secret, 'HS256'))
    for (const token of tokens)
      assert.equal((await request('/me', { token })).status, 401)
    assert.equal(
      (await request('/me', { headers: { Authorization: 'Basic abc' } }))
        .status,
      401,
    )
  } finally {
    db.sqlite.close()
  }
})

test('メール重複、誤パスワード、存在しないメール、入力不正と設定不備', async () => {
  const { db, bindings, request } = setup()
  try {
    assert.equal(
      (await request('/auth/register', { method: 'POST', body: registration }))
        .status,
      201,
    )
    assert.equal(
      (
        await request('/auth/register', {
          method: 'POST',
          body: { ...registration, email: 'STAFF@example.com' },
        })
      ).status,
      409,
    )
    assert.equal(
      db.sqlite.prepare('SELECT count(*) AS n FROM colleges').get().n,
      1,
    )
    for (const body of [
      { email: registration.email, password: 'wrong-password' },
      { email: 'absent@example.com', password: registration.password },
    ]) {
      const response = await request('/auth/login', { method: 'POST', body })
      assert.equal(response.status, 401)
      assert.equal((await response.json()).error.code, 'INVALID_CREDENTIALS')
    }
    assert.equal(
      (
        await request('/auth/register', {
          method: 'POST',
          body: {
            ...registration,
            password: 'short',
            password_confirmation: 'short',
          },
        })
      ).status,
      400,
    )
    assert.equal(
      (
        await request('/auth/register', {
          method: 'POST',
          body: { ...registration, staff_name: ' ' },
        })
      ).status,
      400,
    )
    assert.equal(
      (await request('/auth/login', { method: 'POST', raw: '{invalid' }))
        .status,
      400,
    )
    assert.equal(
      (await request('/auth/login', { method: 'POST', body: {} })).status,
      400,
    )
    assert.equal(
      (
        await request('/auth/register', {
          method: 'POST',
          raw: 'a'.repeat(65537),
        })
      ).status,
      413,
    )
    const response = await app.request(
      '/auth/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: registration.email,
          password: registration.password,
        }),
      },
      { ...bindings, JWT_SECRET: 'short' },
    )
    assert.equal(response.status, 503)
    const hasher = new ScryptPasswordHasher()
    const first = await hasher.hash(registration.password)
    const second = await hasher.hash(registration.password)
    assert.notEqual(first, second)
    assert.equal(
      await hasher.verify(registration.password.trim(), first),
      false,
    )
  } finally {
    db.sqlite.close()
  }
})

test('DB制約とトランザクション: 登録・キーワード更新の失敗は全体を巻き戻す', async () => {
  const { db, request } = setup()
  try {
    db.sqlite.exec(
      "CREATE TRIGGER reject_college BEFORE INSERT ON colleges BEGIN SELECT RAISE(ABORT, 'test_failure'); END",
    )
    assert.equal(
      (await request('/auth/register', { method: 'POST', body: registration }))
        .status,
      500,
    )
    assert.equal(
      db.sqlite.prepare('SELECT count(*) AS n FROM clients').get().n,
      0,
    )
    db.sqlite.exec('DROP TRIGGER reject_college')
    await request('/auth/register', { method: 'POST', body: registration })
    const token = (
      await (
        await request('/auth/login', {
          method: 'POST',
          body: { email: registration.email, password: registration.password },
        })
      ).json()
    ).access_token
    await request('/me/college', {
      method: 'PATCH',
      token,
      body: { keywords: ['元の値'] },
    })
    db.sqlite.exec(
      "CREATE TRIGGER reject_keyword BEFORE INSERT ON college_keywords WHEN NEW.keyword = '失敗' BEGIN SELECT RAISE(ABORT, 'test_failure'); END",
    )
    assert.equal(
      (
        await request('/me/college', {
          method: 'PATCH',
          token,
          body: { name: '保存されない', keywords: ['新しい値', '失敗'] },
        })
      ).status,
      500,
    )
    const detail = await (await request('/me/college', { token })).json()
    assert.equal(detail.college.name, registration.school_name)
    assert.deepEqual(detail.keywords, ['元の値'])
    assert.equal(detail.college.search_revision, 1)
    db.sqlite.exec(
      "INSERT INTO college_keywords (college_id, keyword) VALUES (1, '二件目'), (1, '三件目')",
    )
    assert.throws(
      () =>
        db.sqlite.exec(
          "INSERT INTO college_keywords (college_id, keyword) VALUES (1, '四件目')",
        ),
      /keywords_limit/,
    )
  } finally {
    db.sqlite.close()
  }
})

test('同時登録のメール重複でも学校・担当者の孤立レコードを作らない', async () => {
  const { db, request } = setup()
  try {
    db.sqlite.exec("INSERT INTO colleges (name) VALUES ('既存学校')")
    const responses = await Promise.all([
      request('/auth/register', { method: 'POST', body: registration }),
      request('/auth/register', { method: 'POST', body: registration }),
    ])
    assert.deepEqual(
      responses.map((response) => response.status).sort(),
      [201, 409],
    )
    assert.equal(
      db.sqlite.prepare('SELECT count(*) AS n FROM clients').get().n,
      1,
    )
    assert.equal(
      db.sqlite.prepare('SELECT count(*) AS n FROM colleges').get().n,
      2,
    )
    const membership = db.sqlite
      .prepare('SELECT client_id, college_id FROM client_colleges')
      .get()
    assert.equal(membership.client_id, 1)
    assert.equal(membership.college_id, 2)
  } finally {
    db.sqlite.close()
  }
})

test('ログアウトは現在のセッションだけ失効し、他端末と期限切れを区別する', async () => {
  const { db, request } = setup()
  try {
    await request('/auth/register', { method: 'POST', body: registration })
    const login = async () =>
      (
        await (
          await request('/auth/login', {
            method: 'POST',
            body: {
              email: registration.email,
              password: registration.password,
            },
          })
        ).json()
      ).access_token
    const first = await login()
    const second = await login()
    await request('/auth/logout', { method: 'POST', token: first })
    assert.equal((await request('/me', { token: first })).status, 401)
    assert.equal((await request('/me', { token: second })).status, 200)
    db.sqlite.exec('UPDATE auth_sessions SET expires_at = 1')
    assert.equal((await request('/me', { token: second })).status, 401)
    await login()
    assert.equal(
      db.sqlite.prepare('SELECT count(*) AS n FROM auth_sessions').get().n,
      1,
    )
  } finally {
    db.sqlite.close()
  }
})

test('OpenAPIは6本の業務APIとBearer認証を公開し、既存ルートを維持', async () => {
  const { db, request } = setup()
  try {
    const spec = await (await request('/openapi.json')).json()
    for (const [path, method] of [
      ['/auth/register', 'post'],
      ['/auth/login', 'post'],
      ['/auth/logout', 'post'],
      ['/me', 'get'],
      ['/me/college', 'get'],
      ['/me/college', 'patch'],
    ]) {
      assert.ok(spec.paths[path][method])
    }
    assert.deepEqual(spec.paths['/me'].get.security, [{ bearerAuth: [] }])
    assert.equal(spec.components.securitySchemes.bearerAuth.scheme, 'bearer')
    assert.equal((await request('/docs')).status, 200)
    assert.deepEqual(await (await request('/health/db')).json(), {
      connected: 1,
    })
  } finally {
    db.sqlite.close()
  }
})
