import { z } from 'zod'
import {
  idSchema,
  nonNegativeIntegerSchema,
  requiredText,
  schemaLimits,
  timestampSchema,
} from './constraints'

/** college_search_sync の保存済みレコード。制約の未確定事項は README.md を参照。 */
export const collegeSearchSyncSchema = z.object({
  college_id: idSchema,
  desired_revision: nonNegativeIntegerSchema,
  indexed_revision: nonNegativeIntegerSchema.nullable(),
  index_version: requiredText(
    schemaLimits.indexVersion,
    'インデックスバージョン',
  ),
  content_hash: requiredText(
    schemaLimits.contentHash,
    'コンテンツハッシュ',
  ).nullable(),
  status: z.enum(['pending', 'submitted', 'ready', 'failed', 'deleting']),
  mutation_id: requiredText(schemaLimits.mutationId, '更新処理ID').nullable(),
  attempt_count: nonNegativeIntegerSchema,
  last_error: requiredText(schemaLimits.lastError, 'エラー内容').nullable(),
  updated_at: timestampSchema,
})

export type CollegeSearchSync = z.infer<typeof collegeSearchSyncSchema>
