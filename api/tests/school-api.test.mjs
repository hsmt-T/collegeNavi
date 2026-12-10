import { TestD1, TestR2, TestSearch } from './fixtures.mjs'
import { Buffer } from 'node:buffer'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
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

function setup() {
  const db = new TestD1()
  const bindings = { D1: db, R2: new TestR2(), JWT_SECRET: secret }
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

test('OpenAPIは追加7本を含む業務APIとBearer認証を公開し、既存ルートを維持', async () => {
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
      ['/me/college/images', 'post'],
      ['/me/college/images/{imageId}', 'patch'],
      ['/me/college/images/{imageId}', 'delete'],
      ['/me/college/events', 'post'],
      ['/me/college/events/{eventId}', 'patch'],
      ['/me/college/events/{eventId}', 'delete'],
      ['/me/college/publication', 'put'],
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

async function mediaSetup() {
  const context = setup()
  context.db.sqlite.exec(
    "INSERT INTO colleges (name) VALUES ('学校'), ('他校'); INSERT INTO clients (name, email, password_hash) VALUES ('担当', 'test@example.com', 'unused'); INSERT INTO client_colleges VALUES (1, 1); INSERT INTO college_contracts (college_id, status, starts_at, ends_at) VALUES (1, 'active', '2020-01-01T00:00:00Z', '2099-01-01T00:00:00Z')",
  )
  const now = Math.floor(Date.now() / 1000)
  context.db.sqlite
    .prepare('INSERT INTO auth_sessions VALUES (?, 1, ?)')
    .run('media-test', now + 3600)
  context.token = await sign(
    {
      sub: '1',
      jti: 'media-test',
      iat: now,
      exp: now + 3600,
      iss: 'collegenavi-api',
      aud: 'collegenavi-school',
    },
    secret,
    'HS256',
  )
  context.upload = (fields = {}, file = pngFile(), token = context.token) => {
    const form = new FormData()
    form.append('file', file)
    for (const [key, value] of Object.entries(fields))
      form.append(key, String(value))
    return app.request(
      '/me/college/images',
      {
        method: 'POST',
        body: form,
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      },
      context.bindings,
    )
  }
  return context
}
function pngFile() {
  return new File(
    [
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a/ZkAAAAASUVORK5CYII=',
        'base64',
      ),
    ],
    'test.png',
    { type: 'image/png' },
  )
}

test('画像保存: 所属・形式・サイズ、プレビューと公開判定', async () => {
  const { db, bindings, request, upload, token } = await mediaSetup()
  try {
    assert.equal((await upload({}, pngFile(), '')).status, 401)
    const response = await upload({ alt: ' 校舎 ', sort_order: 3 })
    assert.equal(response.status, 201)
    const image = await response.json()
    assert.equal(image.alt, '校舎')
    assert.equal(image.sort_order, 3)
    assert.equal(bindings.R2.objects.size, 1)
    assert.equal((await request(image.url)).status, 404)
    const preview = await request(image.preview_url, { token })
    assert.equal(preview.status, 200)
    assert.equal(preview.headers.get('Content-Type'), 'image/png')
    assert.deepEqual(
      Buffer.from(await preview.arrayBuffer()),
      Buffer.from(await pngFile().arrayBuffer()),
    )
    assert.equal(
      (await request(`/me/college/images/${image.id}?college_id=2`, { token }))
        .status,
      403,
    )
    db.sqlite.exec(
      "UPDATE colleges SET publication_status = 'published' WHERE id = 1",
    )
    assert.equal((await request(image.url)).status, 200)
    db.sqlite.exec(
      "INSERT INTO events (college_id, title, starts_at, ends_at) VALUES (1, '説明会', '2026-12-10T00:00:00Z', '2026-12-11T00:00:00Z'), (2, '他校', '2026-12-10T00:00:00Z', '2026-12-11T00:00:00Z')",
    )
    assert.equal((await upload({ event_id: 2 })).status, 404)
    const eventImage = await (await upload({ event_id: 1 })).json()
    assert.equal((await request(eventImage.url)).status, 404)
    db.sqlite.exec(
      "UPDATE events SET publication_status = 'published' WHERE id = 1",
    )
    assert.equal((await request(eventImage.url)).status, 200)
    for (const file of [
      new File(['fake'], 'fake.png', { type: 'image/png' }),
      new File(['<svg/>'], 'a.svg', { type: 'image/svg+xml' }),
      new File([], 'empty.png', { type: 'image/png' }),
      new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'large.png', {
        type: 'image/png',
      }),
    ])
      assert.equal((await upload({}, file)).status, 400)
    assert.equal((await upload({ alt: 'x'.repeat(301) })).status, 400)
    assert.equal((await upload({ sort_order: -1 })).status, 400)
    assert.equal((await upload({ event_id: 999 })).status, 404)
    assert.equal(
      (
        await upload(
          {},
          new File([new Uint8Array(6 * 1024 * 1024)], 'huge.png', {
            type: 'image/png',
          }),
        )
      ).status,
      413,
    )
    assert.equal(
      (await (await request('/me/college', { token })).json()).images.find(
        (row) => row.id === image.id,
      ).url,
      image.url,
    )
  } finally {
    db.sqlite.close()
  }
})

test('画像保存失敗: R2・DB・補償削除障害を永続予約から復旧', async () => {
  const { db, bindings, request, upload, token } = await mediaSetup()
  try {
    bindings.R2.failPut = true
    assert.equal((await upload()).status, 500)
    assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM imgs').get().n, 0)
    bindings.R2.failPut = false
    db.sqlite.exec(
      "CREATE TRIGGER reject_image BEFORE INSERT ON imgs BEGIN SELECT RAISE(ABORT, 'failure'); END",
    )
    assert.equal((await upload()).status, 500)
    assert.equal(bindings.R2.objects.size, 0)
    bindings.R2.failDelete = true
    assert.equal((await upload()).status, 500)
    assert.equal(bindings.R2.objects.size, 1)
    assert.equal(
      db.sqlite.prepare('SELECT count(*) AS n FROM r2_cleanup').get().n,
      1,
    )
    bindings.R2.failDelete = false
    await request('/me/college', { token })
    assert.equal(bindings.R2.objects.size, 0)
    assert.equal(
      db.sqlite.prepare('SELECT count(*) AS n FROM r2_cleanup').get().n,
      0,
    )
    await bindings.R2.put('abandoned', new ArrayBuffer(0), {
      httpMetadata: { contentType: 'image/png' },
    })
    db.sqlite.exec(
      "INSERT INTO r2_cleanup VALUES ('abandoned', '2020-01-01T00:00:00Z')",
    )
    await request('/me/college', { token })
    assert.equal(bindings.R2.objects.size, 0)
  } finally {
    db.sqlite.close()
  }
})

test('画像部分更新: altと表示順だけ変更し、他校・空更新・不正入力を拒否', async () => {
  const { db, bindings, request, upload, token } = await mediaSetup()
  try {
    const image = await (await upload()).json()
    const patch = (body, id = image.id) =>
      request(`/me/college/images/${id}`, { method: 'PATCH', token, body })
    const updated = await patch({ alt: '新しい説明', sort_order: 2 })
    assert.equal(updated.status, 200)
    assert.equal((await updated.json()).alt, '新しい説明')
    assert.equal((await patch({ alt: '' })).status, 200)
    assert.equal((await (await patch({ sort_order: 0 })).json()).sort_order, 0)
    assert.equal(bindings.R2.objects.size, 1)
    for (const body of [
      {},
      { alt: 'x'.repeat(301) },
      { sort_order: -1 },
      { sort_order: 1.5 },
      { key: 'hijack' },
      { event_id: 1 },
    ])
      assert.equal((await patch(body)).status, 400)
    db.sqlite.exec("INSERT INTO imgs (key, college_id) VALUES ('other', 2)")
    assert.equal((await patch({ alt: '不正' }, 2)).status, 404)
    assert.equal((await patch({ alt: '不明' }, 999)).status, 404)
    assert.equal((await patch({ alt: '不正' }, 'invalid')).status, 400)
    assert.equal(
      (
        await request(`/me/college/images/${image.id}`, {
          method: 'PATCH',
          body: { alt: '不正' },
        })
      ).status,
      401,
    )
  } finally {
    db.sqlite.close()
  }
})

test('画像削除: DBとR2の削除、他校拒否、R2障害後の再試行とDB障害の巻き戻し', async () => {
  const { db, bindings, request, upload, token } = await mediaSetup()
  try {
    const image = await (await upload()).json()
    const remove = (id) =>
      request(`/me/college/images/${id}`, { method: 'DELETE', token })
    db.sqlite.exec("INSERT INTO imgs (key, college_id) VALUES ('other', 2)")
    assert.equal((await remove(2)).status, 404)
    assert.equal(
      (await request(`/me/college/images/${image.id}`, { method: 'DELETE' }))
        .status,
      401,
    )
    db.sqlite.exec(
      "CREATE TRIGGER reject_delete BEFORE DELETE ON imgs BEGIN SELECT RAISE(ABORT, 'failure'); END",
    )
    assert.equal((await remove(image.id)).status, 500)
    assert.equal(bindings.R2.objects.size, 1)
    assert.equal(
      db.sqlite.prepare('SELECT count(*) AS n FROM r2_cleanup').get().n,
      0,
    )
    db.sqlite.exec('DROP TRIGGER reject_delete')
    bindings.R2.failDelete = true
    assert.equal((await remove(image.id)).status, 204)
    assert.equal((await request(image.preview_url, { token })).status, 404)
    assert.equal(bindings.R2.objects.size, 1)
    assert.equal(
      db.sqlite.prepare('SELECT count(*) AS n FROM r2_cleanup').get().n,
      1,
    )
    bindings.R2.failDelete = false
    await request('/me/college', { token })
    assert.equal(bindings.R2.objects.size, 0)
    assert.equal(
      db.sqlite.prepare('SELECT count(*) AS n FROM r2_cleanup').get().n,
      0,
    )
    assert.equal((await remove(image.id)).status, 404)
    const second = await (await upload()).json()
    assert.equal((await remove(second.id)).status, 204)
    assert.equal(bindings.R2.objects.size, 0)
  } finally {
    db.sqlite.close()
  }
})

test('イベント作成: 開催日をJSTの一日に変換し、日時・公開状態・所属を検証', async () => {
  const { db, request, token } = await mediaSetup()
  try {
    const create = (body, query = '') =>
      request(`/me/college/events${query}`, { method: 'POST', token, body })
    const response = await create({
      title: ' 説明会 ',
      event_date: '2026-12-31',
    })
    assert.equal(response.status, 201)
    const event = await response.json()
    assert.equal(event.title, '説明会')
    assert.equal(event.starts_at, '2026-12-30T15:00:00.000Z')
    assert.equal(event.ends_at, '2026-12-31T15:00:00.000Z')
    assert.equal(event.publication_status, 'draft')
    const timed = await create({
      title: '日時指定',
      starts_at: '2026-12-10T10:00:00+09:00',
      ends_at: '2026-12-10T11:00:00+09:00',
      publication_status: 'published',
    })
    assert.equal(timed.status, 201)
    assert.equal((await timed.json()).starts_at, '2026-12-10T01:00:00.000Z')
    assert.equal(
      (await (await request('/me/college', { token })).json()).events.length,
      2,
    )
    for (const body of [
      { title: '' },
      { title: 'a', event_date: '2026-02-30' },
      {
        title: 'a',
        event_date: '2026-12-10',
        starts_at: '2026-12-10T00:00:00Z',
      },
      {
        title: 'a',
        starts_at: '2026-12-10T00:00:00Z',
        ends_at: '2026-12-10T00:00:00Z',
      },
      {
        title: 'a',
        starts_at: '2026-12-11T00:00:00Z',
        ends_at: '2026-12-10T00:00:00Z',
      },
      {
        title: 'a',
        starts_at: '2026-12-10T00:00:00',
        ends_at: '2026-12-11T00:00:00',
      },
      { title: 'a', event_date: '2026-12-10', publication_status: 'invalid' },
      { title: 'a', event_date: '2026-12-10', college_id: 2 },
    ])
      assert.equal((await create(body)).status, 400)
    assert.equal(
      (await create({ title: 'a', event_date: '2026-12-10' }, '?college_id=2'))
        .status,
      403,
    )
    assert.equal(
      (
        await request('/me/college/events', {
          method: 'POST',
          body: { title: 'a', event_date: '2026-12-10' },
        })
      ).status,
      401,
    )
    db.sqlite.exec('INSERT INTO client_colleges VALUES (1, 2)')
    assert.equal(
      (await create({ title: 'a', event_date: '2026-12-10' })).status,
      409,
    )
    assert.equal(
      (await create({ title: 'a', event_date: '2026-12-10' }, '?college_id=2'))
        .status,
      201,
    )
  } finally {
    db.sqlite.close()
  }
})

test('イベント部分更新: 保存済み日時と合成して検証、所属確認と公開状態の更新', async () => {
  const { db, request, token } = await mediaSetup()
  try {
    const event = await (
      await request('/me/college/events', {
        method: 'POST',
        token,
        body: { title: '説明会', event_date: '2026-12-10' },
      })
    ).json()
    const patch = (body, id = event.id) =>
      request(`/me/college/events/${id}`, { method: 'PATCH', token, body })
    assert.equal((await patch({ ends_at: '2026-12-09T15:00:00Z' })).status, 400)
    assert.equal(
      (await patch({ starts_at: '2026-12-11T15:00:00Z' })).status,
      400,
    )
    const changed = await patch({
      event_date: '2027-01-01',
      title: '新年説明会',
      publication_status: 'published',
    })
    assert.equal(changed.status, 200)
    const value = await changed.json()
    assert.equal(value.title, '新年説明会')
    assert.equal(value.starts_at, '2026-12-31T15:00:00.000Z')
    assert.equal(value.publication_status, 'published')
    assert.equal((await patch({ publication_status: 'draft' })).status, 200)
    for (const body of [
      {},
      { title: ' ' },
      { event_date: '2026-12-10', ends_at: '2026-12-11T00:00:00Z' },
      { college_id: 2 },
      { publication_status: 'invalid' },
    ])
      assert.equal((await patch(body)).status, 400)
    db.sqlite.exec(
      "INSERT INTO events (college_id, title, starts_at, ends_at) VALUES (2, '他校', '2026-12-10T00:00:00Z', '2026-12-11T00:00:00Z')",
    )
    assert.equal((await patch({ title: '不正' }, 2)).status, 404)
    assert.equal((await patch({ title: '不明' }, 999)).status, 404)
    assert.equal(
      (
        await request(`/me/college/events/${event.id}`, {
          method: 'PATCH',
          body: { title: '不正' },
        })
      ).status,
      401,
    )
  } finally {
    db.sqlite.close()
  }
})

test('イベント削除: 関連画像だけをCASCADE削除し、R2障害でも永続予約を維持', async () => {
  const { db, bindings, request, upload, token } = await mediaSetup()
  try {
    const event = await (
      await request('/me/college/events', {
        method: 'POST',
        token,
        body: { title: '説明会', event_date: '2026-12-10' },
      })
    ).json()
    const collegeImage = await (await upload()).json()
    const image = await (await upload({ event_id: event.id })).json()
    const remove = (id) =>
      request(`/me/college/events/${id}`, { method: 'DELETE', token })
    db.sqlite.exec(
      "INSERT INTO events (college_id, title, starts_at, ends_at) VALUES (2, '他校', '2026-12-10T00:00:00Z', '2026-12-11T00:00:00Z')",
    )
    assert.equal((await remove(2)).status, 404)
    assert.equal(
      (await request(`/me/college/events/${event.id}`, { method: 'DELETE' }))
        .status,
      401,
    )
    db.sqlite.exec(
      "CREATE TRIGGER reject_event_image BEFORE DELETE ON imgs BEGIN SELECT RAISE(ABORT, 'failure'); END",
    )
    assert.equal((await remove(event.id)).status, 500)
    assert.equal(
      db.sqlite.prepare('SELECT count(*) AS n FROM events').get().n,
      2,
    )
    assert.equal(bindings.R2.objects.size, 2)
    assert.equal(
      db.sqlite.prepare('SELECT count(*) AS n FROM r2_cleanup').get().n,
      0,
    )
    db.sqlite.exec('DROP TRIGGER reject_event_image')
    bindings.R2.failDelete = true
    assert.equal((await remove(event.id)).status, 204)
    assert.equal((await request(image.preview_url, { token })).status, 404)
    assert.equal(
      (await request(collegeImage.preview_url, { token })).status,
      200,
    )
    assert.equal(
      db.sqlite.prepare('SELECT count(*) AS n FROM r2_cleanup').get().n,
      1,
    )
    bindings.R2.failDelete = false
    await request('/me/college', { token })
    assert.equal(bindings.R2.objects.size, 1)
    assert.ok(bindings.R2.objects.has(collegeImage.key))
    assert.equal((await remove(event.id)).status, 404)
    const detail = await (await request('/me/college', { token })).json()
    assert.equal(detail.events.length, 0)
    assert.equal(detail.images.length, 1)
  } finally {
    db.sqlite.close()
  }
})

test('公開処理: 必須項目・契約期間・所属・冪等性・非公開時のイベント維持', async () => {
  const { db, bindings, request, upload, token } = await mediaSetup()
  const index = new TestSearch()
  bindings.AI = index
  bindings.VECTORIZE = index
  try {
    const publish = (status = 'published', query = '') =>
      request(`/me/college/publication${query}`, {
        method: 'PUT',
        token,
        body: { publication_status: status },
      })
    assert.equal((await publish()).status, 409)
    await request('/me/college', {
      method: 'PATCH',
      token,
      body: {
        location: '東京都',
        field: '工学',
        prefecture_code: '13',
        keywords: ['AI'],
      },
    })
    db.sqlite.exec("UPDATE college_contracts SET status = 'cancelled'")
    assert.equal((await publish()).status, 409)
    db.sqlite.exec(
      "UPDATE college_contracts SET status = 'active', starts_at = '2098-01-01T00:00:00Z'",
    )
    assert.equal((await publish()).status, 409)
    db.sqlite.exec(
      "UPDATE college_contracts SET starts_at = '2020-01-01T00:00:00Z', ends_at = '2021-01-01T00:00:00Z'",
    )
    assert.equal((await publish()).status, 409)
    db.sqlite.exec(
      "UPDATE college_contracts SET ends_at = '2099-01-01T00:00:00Z'",
    )
    assert.equal((await publish('published', '?college_id=2')).status, 403)
    assert.equal((await publish('archived')).status, 400)
    assert.equal(
      (
        await request('/me/college/publication', {
          method: 'PUT',
          body: { publication_status: 'published' },
        })
      ).status,
      401,
    )
    const published = await publish()
    assert.equal(published.status, 200)
    const detail = await published.json()
    assert.equal(detail.college.publication_status, 'published')
    const revision = detail.college.search_revision
    assert.equal(
      (await (await publish()).json()).college.search_revision,
      revision,
    )
    await request('/me/college', { token })
    assert.equal(
      db.sqlite.prepare('SELECT status FROM college_search_sync').get().status,
      'ready',
    )
    assert.equal(index.vectors.size, 1)
    const event = await (
      await request('/me/college/events', {
        method: 'POST',
        token,
        body: {
          title: '公開説明会',
          event_date: '2027-01-01',
          publication_status: 'published',
        },
      })
    ).json()
    const image = await (await upload({ event_id: event.id })).json()
    assert.equal((await request(image.url)).status, 200)
    const hidden = await publish('draft')
    assert.equal(hidden.status, 200)
    assert.equal(
      (await hidden.json()).events[0].publication_status,
      'published',
    )
    assert.equal((await request(image.url)).status, 404)
    assert.equal(index.vectors.size, 0)
    assert.equal((await publish('draft')).status, 200)
    await publish()
    assert.equal((await request(image.url)).status, 200)
    db.sqlite.exec("UPDATE college_contracts SET status = 'cancelled'")
    assert.equal((await request(image.url)).status, 404)
    assert.equal((await request(image.preview_url, { token })).status, 200)
    await request('/me/college', { token })
    assert.equal(index.vectors.size, 0)
    // 契約なしでも非公開に戻せる。
    assert.equal((await publish('draft')).status, 200)
  } finally {
    db.sqlite.close()
  }
})

test('公開と検索同期: 外部障害で公開を巻き戻さず再試行、非同期受付をreadyと区別', async () => {
  const { db, bindings, request, token } = await mediaSetup()
  const index = new TestSearch()
  bindings.AI = index
  bindings.VECTORIZE = index
  try {
    await request('/me/college', {
      method: 'PATCH',
      token,
      body: {
        location: '東京',
        field: '工学',
        prefecture_code: '13',
        keywords: ['AI'],
      },
    })
    index.fail = true
    const response = await request('/me/college/publication', {
      method: 'PUT',
      token,
      body: { publication_status: 'published' },
    })
    assert.equal(response.status, 200)
    assert.equal(
      db.sqlite
        .prepare('SELECT publication_status FROM colleges WHERE id = 1')
        .get().publication_status,
      'published',
    )
    assert.equal(
      db.sqlite.prepare('SELECT status FROM college_search_sync').get().status,
      'failed',
    )
    index.fail = false
    index.defer = true
    db.sqlite.exec(
      "UPDATE college_search_sync SET updated_at = '2020-01-01T00:00:00Z'",
    )
    await request('/me/college', { token })
    assert.equal(
      db.sqlite.prepare('SELECT status FROM college_search_sync').get().status,
      'submitted',
    )
    assert.equal(index.vectors.size, 0)
    const calls = index.aiCalls
    await request('/me/college', { token })
    assert.equal(index.aiCalls, calls)
    index.flush()
    await request('/me/college', { token })
    assert.equal(
      db.sqlite.prepare('SELECT status FROM college_search_sync').get().status,
      'ready',
    )
    assert.equal(index.vectors.size, 1)
    await request('/me/college/publication', {
      method: 'PUT',
      token,
      body: { publication_status: 'draft' },
    })
    assert.equal(
      db.sqlite.prepare('SELECT status FROM college_search_sync').get().status,
      'deleting',
    )
    index.flush()
    await request('/me/college', { token })
    assert.equal(
      db.sqlite.prepare('SELECT status FROM college_search_sync').get().status,
      'ready',
    )
    assert.equal(index.vectors.size, 0)
    // 遅延した旧revisionのupsertも、保持したキー台帳から再度削除できる。
    index.vectors.set('1:2', { id: '1:2', metadata: { search_revision: 2 } })
    index.defer = false
    await request('/me/college', { token })
    assert.equal(index.vectors.size, 0)
  } finally {
    db.sqlite.close()
  }
})

test('公開DBトランザクション: 同期予約が失敗すれば公開状態とrevisionも巻き戻す', async () => {
  const { db, request, token } = await mediaSetup()
  try {
    await request('/me/college', {
      method: 'PATCH',
      token,
      body: { location: '東京', field: '工学', prefecture_code: '13' },
    })
    const before = db.sqlite
      .prepare('SELECT search_revision FROM colleges WHERE id = 1')
      .get().search_revision
    db.sqlite.exec(
      "CREATE TRIGGER reject_sync BEFORE UPDATE ON college_search_sync BEGIN SELECT RAISE(ABORT, 'failure'); END",
    )
    assert.equal(
      (
        await request('/me/college/publication', {
          method: 'PUT',
          token,
          body: { publication_status: 'published' },
        })
      ).status,
      500,
    )
    const after = db.sqlite.prepare('SELECT * FROM colleges WHERE id = 1').get()
    assert.equal(after.publication_status, 'draft')
    assert.equal(after.search_revision, before)
  } finally {
    db.sqlite.close()
  }
})

test('R2補償: DBコミット後の応答喪失でも保存済み画像の実体を削除しない', async () => {
  const { db, bindings, request, upload, token } = await mediaSetup()
  try {
    const batch = db.batch.bind(db)
    let loseResponse = true
    db.batch = async (statements) => {
      const results = await batch(statements)
      if (loseResponse && results[0].results[0]?.key) {
        loseResponse = false
        throw new Error('response lost after commit')
      }
      return results
    }
    assert.equal((await upload()).status, 500)
    const detail = await (await request('/me/college', { token })).json()
    assert.equal(detail.images.length, 1)
    assert.equal(bindings.R2.objects.size, 1)
    assert.equal(
      (await request(detail.images[0].preview_url, { token })).status,
      200,
    )
  } finally {
    db.sqlite.close()
  }
})

test('検索同期: 古いrevisionの処理が新しいrevisionのベクトルを削除しない', async () => {
  const { D1SearchRepository } =
    await import('../src/infra/d1/search-repository.ts')
  const { db } = await mediaSetup()
  try {
    db.sqlite.exec(
      "INSERT INTO college_search_vectors (college_id, revision, vector_id) VALUES (1, 1, '1:1'), (1, 2, '1:2'), (1, 3, '1:3')",
    )
    const repository = new D1SearchRepository(db)
    const task = {
      collegeId: 1,
      revision: 2,
      keywords: [],
      prefecture: '13',
      published: false,
      schoolStatus: 'draft',
      status: 'deleting',
      updatedAt: new Date().toISOString(),
    }
    assert.deepEqual(await repository.obsolete(task), ['1:1', '1:2'])
    assert.deepEqual(await repository.obsolete(task, '1:2'), ['1:1'])
  } finally {
    db.sqlite.close()
  }
})
