import { z } from 'zod'
import { clientSchema } from './clients'
import { collegeSchema } from './colleges'
import { eventSchema } from './events'
import { imgSchema } from './imgs'
import {
  emailSchema,
  passwordSchema,
  schemaLimits,
  keywordSchema,
  prefectureCodeSchema,
} from './constraints'
import { schoolStaffFormSchema } from './school_forms'

export const registerRequestSchema = schoolStaffFormSchema.strict()
export const loginRequestSchema = z.strictObject({
  email: emailSchema,
  password: passwordSchema,
})
export const publicClientSchema = clientSchema.omit({ password_hash: true })
export const collegeSummarySchema = collegeSchema.pick({
  id: true,
  name: true,
})
export const meResponseSchema = z.object({
  client: publicClientSchema,
  colleges: z.array(collegeSummarySchema),
})
export const loginResponseSchema = z.object({
  access_token: z.string(),
  token_type: z.literal('Bearer'),
  expires_in: z.number().int().positive(),
})

// 初回登録直後や入力途中の下書きを取得・保存するため、未入力項目を許可する。
export const collegeDraftSchema = collegeSchema.extend({
  location: z.string().trim().max(schemaLimits.location),
  field: z.string().trim().max(schemaLimits.field),
  prefecture_code: z.union([z.literal(''), prefectureCodeSchema]),
})
export const collegeKeywordsSchema = z
  .array(keywordSchema)
  .max(schemaLimits.keywordsPerCollege)
  .refine(
    (values) => new Set(values).size === values.length,
    '同じキーワードは登録できません。',
  )
export const collegePatchSchema = collegeDraftSchema
  .omit({
    id: true,
    publication_status: true,
    search_revision: true,
  })
  .partial()
  .extend({ keywords: collegeKeywordsSchema.optional() })
  .strict()
  .refine(
    (value) => Object.keys(value).length > 0,
    '更新する項目を指定してください。',
  )
export const collegeSelectionSchema = z.object({
  college_id: z.coerce.number().int().positive().optional(),
})
export const collegeDetailSchema = z.object({
  college: collegeDraftSchema,
  keywords: collegeKeywordsSchema,
  images: z.array(
    imgSchema.extend({ url: z.string(), preview_url: z.string() }),
  ),
  events: z.array(eventSchema),
})
export const apiErrorSchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
})
export type CollegePatch = z.infer<typeof collegePatchSchema>
export type CollegeDetail = z.infer<typeof collegeDetailSchema>
export type MeResponse = z.infer<typeof meResponseSchema>
export type RegisterRequest = z.infer<typeof registerRequestSchema>

export const imageUploadSchema = z.strictObject({
  file: z
    .file()
    .min(1)
    .max(5 * 1024 * 1024)
    .mime(['image/jpeg', 'image/png', 'image/webp']),
  alt: imgSchema.shape.alt.default(''),
  sort_order: z.coerce.number().int().nonnegative().default(0),
  event_id: z.coerce.number().int().positive().optional(),
})
export const imageResourceSchema = imgSchema.extend({
  url: z.string(),
  preview_url: z.string(),
})
export const imageParamsSchema = z.object({
  imageId: z.coerce.number().int().positive(),
})
export function imageResource(image: z.infer<typeof imgSchema>) {
  return {
    ...image,
    url: `/images/${image.id}`,
    preview_url: `/me/college/images/${image.id}?college_id=${image.college_id}`,
  }
}

export const imagePatchSchema = imgSchema
  .pick({ alt: true, sort_order: true })
  .partial()
  .strict()
  .refine(
    (value) => Object.keys(value).length > 0,
    '更新する項目を指定してください。',
  )
export type ImagePatch = z.infer<typeof imagePatchSchema>

// 日付のみの入力は日本時間の当日00:00〜翌日00:00（終了は排他的）。
export function eventDateRange(date: string) {
  const start = new Date(`${date}T00:00:00+09:00`)
  return {
    starts_at: start.toISOString(),
    ends_at: new Date(start.getTime() + 86400_000).toISOString(),
  }
}
const eventInputFields = z
  .object({
    title: eventSchema.shape.title,
    description: eventSchema.shape.description,
    starts_at: eventSchema.shape.starts_at,
    ends_at: eventSchema.shape.ends_at,
    publication_status: eventSchema.shape.publication_status,
  })
  .partial()
  .extend({ event_date: z.iso.date().optional() })
export const eventCreateSchema = eventInputFields
  .extend({
    title: eventSchema.shape.title,
    description: eventSchema.shape.description.default(''),
    publication_status: eventSchema.shape.publication_status.default('draft'),
  })
  .strict()
  .refine(
    (value) =>
      value.event_date !== undefined
        ? value.starts_at === undefined && value.ends_at === undefined
        : value.starts_at !== undefined &&
          value.ends_at !== undefined &&
          Date.parse(value.ends_at) > Date.parse(value.starts_at),
    '開催日、または開始日時・終了日時の組を指定してください。終了日時は開始日時より後にしてください。',
  )
  .transform(({ event_date, starts_at, ends_at, ...rest }) => ({
    ...rest,
    ...(event_date
      ? eventDateRange(event_date)
      : {
          starts_at: new Date(starts_at!).toISOString(),
          ends_at: new Date(ends_at!).toISOString(),
        }),
  }))
export type EventCreate = z.output<typeof eventCreateSchema>
export const eventParamsSchema = z.object({
  eventId: z.coerce.number().int().positive(),
})

export const eventPatchSchema = eventInputFields
  .strict()
  .refine(
    (value) => Object.keys(value).length > 0,
    '更新する項目を指定してください。',
  )
  .refine(
    (value) =>
      value.event_date === undefined ||
      (value.starts_at === undefined && value.ends_at === undefined),
    '開催日と開始・終了日時は混在できません。',
  )
  .transform(({ event_date, starts_at, ends_at, ...rest }) => ({
    ...rest,
    ...(event_date
      ? eventDateRange(event_date)
      : {
          ...(starts_at === undefined
            ? {}
            : { starts_at: new Date(starts_at).toISOString() }),
          ...(ends_at === undefined
            ? {}
            : { ends_at: new Date(ends_at).toISOString() }),
        }),
  }))
export type EventPatch = z.output<typeof eventPatchSchema>

export const collegePublicationSchema = z.strictObject({
  publication_status: z.enum(['draft', 'published']),
})
export type CollegePublication = z.infer<typeof collegePublicationSchema>
