import { z } from 'zod'
import { clientSchema } from './clients'
import { collegeSchema } from './colleges'
import {
  schoolNameSchema,
  requiredText,
  schemaLimits,
  passwordSchema,
  keywordSchema,
} from './constraints'

export const schoolStaffFormSchema = z
  .object({
    school_name: schoolNameSchema,
    staff_name: requiredText(schemaLimits.staffName, '担当者氏名'),
    email: clientSchema.shape.email,
    password: passwordSchema,
    password_confirmation: z.string().max(schemaLimits.passwordMax),
  })
  .refine((value) => value.password === value.password_confirmation, {
    path: ['password_confirmation'],
    message: 'パスワードが一致しません。',
  })

export const schoolFormSchema = collegeSchema
  .pick({
    name: true,
    location: true,
    field: true,
    site: true,
    description: true,
    features: true,
    prefecture_code: true,
  })
  .extend({
    event_title: z.string().trim().max(schemaLimits.eventTitle).default(''),
    event_date: z.union([z.literal(''), z.iso.date()]).default(''),
    keywords: z
      .array(keywordSchema)
      .max(
        schemaLimits.keywordsPerCollege,
        `キーワードは${schemaLimits.keywordsPerCollege}件までです。`,
      )
      .refine(
        (values) => new Set(values).size === values.length,
        '同じキーワードは登録できません。',
      ),
  })
  .refine((value) => Boolean(value.event_title) === Boolean(value.event_date), {
    path: ['event_date'],
    message: 'イベント名と開催日を両方入力してください。',
  })
export type SchoolForm = z.infer<typeof schoolFormSchema>
