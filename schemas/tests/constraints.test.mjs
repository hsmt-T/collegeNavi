import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

// Node 24 の TypeScript 実行で、bundler 向けの拡張子省略 import を解決する。
const schemaRoot = new URL('../', import.meta.url).href
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      context.parentURL?.startsWith(schemaRoot) &&
      /^\.\.?\//.test(specifier) &&
      !/\.[a-z]+$/i.test(specifier)
    ) {
      return nextResolve(`${specifier}.ts`, context)
    }
    return nextResolve(specifier, context)
  },
})
const s = await import('../index.ts')
const school = {
  id: 1,
  name: 'テスト大学',
  location: '東京都',
  field: '情報',
  site: '',
  description: '',
  features: '',
  prefecture_code: '13',
  publication_status: 'draft',
  search_revision: 0,
}
const event = {
  id: 1,
  college_id: 1,
  title: '学校説明会',
  description: '',
  starts_at: '2026-12-01T10:00:00+09:00',
  ends_at: '2026-12-01T11:00:00+09:00',
  publication_status: 'draft',
}
const form = {
  name: school.name,
  location: school.location,
  field: school.field,
  site: '',
  description: '',
  features: '',
  prefecture_code: '13',
  keywords: [],
}
const staff = {
  school_name: school.name,
  staff_name: '担当者',
  email: 'staff@example.com',
  password: 'a'.repeat(s.schemaLimits.passwordMin),
  password_confirmation: 'a'.repeat(s.schemaLimits.passwordMin),
}
const sync = {
  college_id: 1,
  desired_revision: 0,
  indexed_revision: null,
  index_version: 'v1',
  content_hash: null,
  status: 'pending',
  mutation_id: null,
  attempt_count: 0,
  last_error: null,
  updated_at: '2026-12-01T00:00:00Z',
}

test('学校: 有効な下書き、文字数境界、空白除去', () => {
  assert.equal(
    s.collegeSchema.parse({ ...school, name: ' 学校 ' }).name,
    '学校',
  )
  assert.equal(
    s.collegeSchema.safeParse({
      ...school,
      name: 'あ'.repeat(s.schemaLimits.schoolName),
    }).success,
    true,
  )
  for (const change of [
    { name: 'あ'.repeat(s.schemaLimits.schoolName + 1) },
    { name: '　 ' },
    { id: 0 },
    { id: -1 },
    { id: 1.5 },
    { id: Number.MAX_SAFE_INTEGER + 1 },
    { search_revision: -1 },
    { publication_status: 'unknown' },
    { prefecture_code: '00' },
    { prefecture_code: '48' },
    { prefecture_code: '1' },
    { site: 'javascript:alert(1)' },
    { site: 'ftp://example.com' },
    { description: 'a'.repeat(s.schemaLimits.description + 1) },
  ])
    assert.equal(
      s.collegeSchema.safeParse({ ...school, ...change }).success,
      false,
      JSON.stringify(change).slice(0, 100),
    )
  for (const site of ['', 'https://example.com', 'http://example.com']) {
    assert.equal(s.collegeSchema.safeParse({ ...school, site }).success, true)
  }
})

test('フォーム: キーワード、任意イベント、日付実在性', () => {
  assert.equal(s.schoolFormSchema.parse(form).event_date, '')
  assert.deepEqual(
    s.schoolFormSchema.parse({ ...form, keywords: [' AI '] }).keywords,
    ['AI'],
  )
  assert.equal(
    s.schoolFormSchema.safeParse({
      ...form,
      event_title: '説明会',
      event_date: '2028-02-29',
    }).success,
    true,
  )
  for (const change of [
    { keywords: ['AI', ' AI '] },
    { keywords: [' '] },
    { keywords: ['a', 'b', 'c', 'd'] },
    { keywords: ['a'.repeat(s.schemaLimits.keyword + 1)] },
    { event_title: '説明会' },
    { event_date: '2026-12-01' },
    { event_title: '説明会', event_date: '2026-02-29' },
  ])
    assert.equal(
      s.schoolFormSchema.safeParse({ ...form, ...change }).success,
      false,
    )
})

test('イベント: タイムゾーン必須、UTC換算した開始終了の順序', () => {
  assert.equal(s.eventSchema.safeParse(event).success, true)
  assert.equal(
    s.eventSchema.safeParse({ ...event, ends_at: '2026-12-01T02:00:00Z' })
      .success,
    true,
  )
  for (const change of [
    { starts_at: '2026-12-01T10:00:00' },
    { ends_at: event.starts_at },
    { ends_at: '2026-12-01T00:59:00Z' },
    { ends_at: '2026-02-30T00:00:00Z' },
  ])
    assert.equal(
      s.eventSchema.safeParse({ ...event, ...change }).success,
      false,
    )
})

test('担当者: メールとパスワードの境界、一致、空白を改変しない', () => {
  assert.equal(s.schoolStaffFormSchema.safeParse(staff).success, true)
  for (const change of [
    { email: 'invalid' },
    { staff_name: '　' },
    { password: 'a'.repeat(s.schemaLimits.passwordMin - 1) },
    { password: 'a'.repeat(s.schemaLimits.passwordMax + 1) },
    { password: ' '.repeat(s.schemaLimits.passwordMin) },
    { password_confirmation: 'different' },
  ])
    assert.equal(
      s.schoolStaffFormSchema.safeParse({ ...staff, ...change }).success,
      false,
    )
  const password = ` ${'a'.repeat(s.schemaLimits.passwordMax - 2)} `
  assert.equal(
    s.schoolStaffFormSchema.parse({
      ...staff,
      password,
      password_confirmation: password,
    }).password,
    password,
  )
  assert.equal(
    s.clientSchema.safeParse({
      id: 1,
      college_id: 1,
      email: staff.email,
      password_hash: '',
    }).success,
    false,
  )
})

test('画像・同期管理: nullableを維持、負数と空の識別値を拒否', () => {
  const image = {
    id: 1,
    college_id: 1,
    event_id: null,
    key: 'schools/1/image.webp',
    alt: '',
    sort_order: 0,
  }
  assert.equal(s.imgSchema.safeParse(image).success, true)
  assert.equal(
    s.imgSchema.safeParse({ ...image, sort_order: -1 }).success,
    false,
  )
  assert.equal(s.imgSchema.safeParse({ ...image, key: ' ' }).success, false)
  assert.equal(s.imgSchema.safeParse({ ...image, event_id: 0 }).success, false)
  assert.equal(s.collegeSearchSyncSchema.safeParse(sync).success, true)
  for (const change of [
    { desired_revision: -1 },
    { indexed_revision: -1 },
    { attempt_count: -1 },
    { index_version: '' },
    { content_hash: '' },
    { mutation_id: '' },
    { updated_at: '2026-12-01' },
    { status: 'unknown' },
  ])
    assert.equal(
      s.collegeSearchSyncSchema.safeParse({ ...sync, ...change }).success,
      false,
    )
})
