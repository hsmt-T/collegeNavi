import { writeFileSync } from 'node:fs'
import { sign } from 'hono/jwt'
import { TestD1 } from './fixtures.mjs'
// CLIハーネスと同じシードに、トークンのセッションを追加できるように固定したjtiを使う。
const now = Math.floor(Date.now() / 1000)
const token = await sign(
  {
    sub: '1',
    jti: 'cli-session',
    iat: now,
    exp: now + 3600,
    iss: 'collegenavi-api',
    aud: 'collegenavi-school',
  },
  'cli-test-only-secret-32-bytes-minimum',
  'HS256',
)
writeFileSync(
  new URL('./hono-state.json', import.meta.url),
  JSON.stringify({ expiresAt: now + 3600 }),
)
const headers = { Authorization: `Bearer ${token}` }
const entry = (method, path, body, status, expected) => ({
  method,
  path,
  ...(body === undefined ? {} : { body }),
  headers,
  expect: { status, ...(expected ? { body: expected } : {}) },
})
const upload =
  '--cli-boundary\r\nContent-Disposition: form-data; name="file"; filename="test.webp"\r\nContent-Type: image/webp\r\n\r\nRIFF....WEBP\r\n--cli-boundary--\r\n'
const steps = [
  entry('GET', '/openapi.json', undefined, 200),
  entry('POST', '/me/college/images', undefined, 401),
  {
    ...entry('POST', '/me/college/images', upload, 201, {
      college_id: 1,
      sort_order: 0,
    }),
    headers: {
      ...headers,
      'Content-Type': 'multipart/form-data; boundary=cli-boundary',
    },
    save: { imageId: '.id' },
  },
  entry('GET', '/me/college/images/{{imageId}}', undefined, 200),
  entry(
    'PATCH',
    '/me/college/images/{{imageId}}',
    { alt: 'CLI校舎', sort_order: 2 },
    200,
    { alt: 'CLI校舎', sort_order: 2 },
  ),
  entry('PATCH', '/me/college/images/{{imageId}}', {}, 400),
  entry('DELETE', '/me/college/images/{{imageId}}', undefined, 204),
  entry('GET', '/me/college/images/{{imageId}}', undefined, 404),
  {
    ...entry(
      'POST',
      '/me/college/events',
      { title: 'CLI説明会', event_date: '2026-12-31' },
      201,
      {
        starts_at: '2026-12-30T15:00:00.000Z',
        ends_at: '2026-12-31T15:00:00.000Z',
      },
    ),
    save: { eventId: '.id' },
  },
  entry(
    'POST',
    '/me/college/events?college_id=2',
    { title: '他校', event_date: '2026-12-31' },
    403,
  ),
  entry(
    'PATCH',
    '/me/college/events/{{eventId}}',
    { publication_status: 'published' },
    200,
    { publication_status: 'published' },
  ),
  entry(
    'PATCH',
    '/me/college/events/{{eventId}}',
    { ends_at: '2020-01-01T00:00:00Z' },
    400,
  ),
  entry('DELETE', '/me/college/events/{{eventId}}', undefined, 204),
  entry(
    'PUT',
    '/me/college/publication',
    { publication_status: 'published' },
    409,
  ),
  entry(
    'PATCH',
    '/me/college',
    {
      location: '東京都',
      field: '工学',
      prefecture_code: '13',
      keywords: ['AI'],
    },
    200,
  ),
  entry(
    'PUT',
    '/me/college/publication',
    { publication_status: 'published' },
    200,
    { college: { publication_status: 'published' } },
  ),
  entry(
    'PUT',
    '/me/college/publication',
    { publication_status: 'draft' },
    200,
    { college: { publication_status: 'draft' } },
  ),
  entry('GET', '/me/college', undefined, 200, { images: [], events: [] }),
]
steps[1].headers = {}
writeFileSync(
  new URL('./hono-cases.jsonl', import.meta.url),
  steps.map((step) => JSON.stringify(step)).join('\n') + '\n',
)
// fixturesのロードもここで検証する。
const db = new TestD1()
db.sqlite.close()
