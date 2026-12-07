import { z } from 'zod'
import {
  idSchema,
  nonNegativeIntegerSchema,
  requiredText,
  schemaLimits,
} from './constraints'

/** imgs の保存済みレコード。制約の未確定事項は README.md を参照。 */
export const imgSchema = z.object({
  id: idSchema,
  key: requiredText(schemaLimits.imageKey, '画像キー'),
  alt: z.string().trim().max(schemaLimits.imageAlt),
  college_id: idSchema,
  event_id: idSchema.nullable(),
  sort_order: nonNegativeIntegerSchema,
})

export type Img = z.infer<typeof imgSchema>
