import { z } from 'zod'
import { idSchema } from './constraints'

export const clientCollegeSchema = z.object({
  client_id: idSchema,
  college_id: idSchema,
})
export type ClientCollege = z.infer<typeof clientCollegeSchema>
