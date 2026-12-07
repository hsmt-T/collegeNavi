import type { CollegeDetail, CollegePatch } from '@collegenavi/schemas'

export interface CollegeRepository {
  getCollege(clientId: number, collegeId?: number): Promise<CollegeDetail>
  patchCollege(
    clientId: number,
    collegeId: number | undefined,
    patch: CollegePatch,
  ): Promise<CollegeDetail>
}
