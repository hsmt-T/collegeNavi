import { z } from 'zod'
import {
  idSchema,
  eventTitleSchema,
  descriptionSchema,
  timestampSchema,
  publicationStatusSchema,
} from './constraints'

/** events の保存済みレコード。制約の未確定事項は README.md を参照。 */
export const eventSchema = z
  .object({
    id: idSchema,
    college_id: idSchema,
    title: eventTitleSchema,
    description: descriptionSchema,
    starts_at: timestampSchema,
    ends_at: timestampSchema,
    publication_status: publicationStatusSchema,
  })
  .refine((value) => Date.parse(value.ends_at) > Date.parse(value.starts_at), {
    path: ['ends_at'],
    message: '終了日時は開始日時より後にしてください。',
  })

export type Event = z.infer<typeof eventSchema>
