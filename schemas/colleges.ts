import { z } from 'zod'
import {
  idSchema,
  schoolNameSchema,
  locationSchema,
  fieldSchema,
  websiteSchema,
  descriptionSchema,
  featuresSchema,
  prefectureCodeSchema,
  publicationStatusSchema,
  nonNegativeIntegerSchema,
} from './constraints'

/** colleges の保存済みレコード。制約の未確定事項は README.md を参照。 */
export const collegeSchema = z.object({
  id: idSchema,
  name: schoolNameSchema,
  location: locationSchema,
  field: fieldSchema,
  site: websiteSchema,
  description: descriptionSchema,
  features: featuresSchema,
  prefecture_code: prefectureCodeSchema,
  publication_status: publicationStatusSchema,
  search_revision: nonNegativeIntegerSchema,
})

export type College = z.infer<typeof collegeSchema>
