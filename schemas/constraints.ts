import { z } from 'zod'

/** 暫定の業務上限。仕様調整時はここを変更する。文字数は JS の UTF-16 長。 */
export const schemaLimits = {
  schoolName: 100,
  staffName: 100,
  location: 300,
  field: 100,
  url: 2048,
  description: 2000,
  features: 5000,
  keyword: 15,
  keywordsPerCollege: 3,
  eventTitle: 200,
  email: 254,
  passwordMin: 8,
  passwordMax: 128,
  passwordHash: 1024,
  imageKey: 1024,
  imageAlt: 300,
  indexVersion: 100,
  contentHash: 256,
  mutationId: 256,
  lastError: 2000,
} as const

export const publicationStatuses = ['draft', 'published', 'archived'] as const
export const publicationStatusSchema = z.enum(publicationStatuses)
export const idSchema = z.number().int().positive()
export const nonNegativeIntegerSchema = z.number().int().nonnegative()
export const timestampSchema = z.iso.datetime({ offset: true })
export const prefectureCodeSchema = z
  .string()
  .regex(/^(0[1-9]|[1-3][0-9]|4[0-7])$/, '都道府県を選択してください。')

export function requiredText(max: number, label: string) {
  return z
    .string()
    .trim()
    .min(1, `${label}を入力してください。`)
    .max(max, `${label}は${max}文字以内で入力してください。`)
}

/** 下書きでは空欄を許可する。公開に必要な項目は公開処理で別途検証する。 */
export const schoolNameSchema = requiredText(
  schemaLimits.schoolName,
  '学校名・キャンパス名',
)
export const locationSchema = requiredText(schemaLimits.location, '所在地')
export const fieldSchema = requiredText(schemaLimits.field, '分野')
export const descriptionSchema = z.string().trim().max(schemaLimits.description)
export const featuresSchema = z.string().trim().max(schemaLimits.features)
export const keywordSchema = requiredText(schemaLimits.keyword, 'キーワード')
export const eventTitleSchema = requiredText(
  schemaLimits.eventTitle,
  'イベント名',
)
export const websiteSchema = z
  .string()
  .trim()
  .max(schemaLimits.url)
  .pipe(z.union([z.literal(''), z.url({ protocol: /^https?$/ })]))
export const emailSchema = z
  .string()
  .trim()
  .max(schemaLimits.email)
  .pipe(z.email())
// パスワードは空白の除去や大文字・小文字などの組み合わせ強制をしない。
export const passwordSchema = z
  .string()
  .min(
    schemaLimits.passwordMin,
    `パスワードは${schemaLimits.passwordMin}文字以上で入力してください。`,
  )
  .max(
    schemaLimits.passwordMax,
    `パスワードは${schemaLimits.passwordMax}文字以内で入力してください。`,
  )
  .refine(
    (value) => value.trim().length > 0,
    '空白だけのパスワードは使用できません。',
  )
