import { z } from 'zod'
import {
  emailSchema,
  idSchema,
  requiredText,
  schemaLimits,
} from './constraints'

/** clients の保存済みレコード。制約の未確定事項は README.md を参照。 */
export const clientSchema = z.object({
  id: idSchema,
  name: requiredText(schemaLimits.staffName, '担当者氏名'),
  email: emailSchema,
  // ハッシュ方式は未確定。ここでは特定のアルゴリズムに固定しない。
  password_hash: requiredText(schemaLimits.passwordHash, 'パスワードハッシュ'),
})

export type Client = z.infer<typeof clientSchema>
