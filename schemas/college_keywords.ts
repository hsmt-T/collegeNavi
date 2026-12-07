import { z } from 'zod'
import { idSchema, keywordSchema } from './constraints'

/** college_keywords の保存済みレコード。制約の未確定事項は README.md を参照。 */
export const collegeKeywordSchema = z.object({
  id: idSchema,
  college_id: idSchema,
  keyword: keywordSchema,
})

export type CollegeKeyword = z.infer<typeof collegeKeywordSchema>
