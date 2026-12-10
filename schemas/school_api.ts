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
