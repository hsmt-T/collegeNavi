import type {
  CollegeDetail,
  CollegePatch,
  CollegePublication,
} from '@collegenavi/schemas'

export interface CollegeRepository {
  publish(
    clientId: number,
    collegeId: number | undefined,
    input: CollegePublication,
  ): Promise<CollegeDetail>
  getCollege(clientId: number, collegeId?: number): Promise<CollegeDetail>
  patchCollege(
    clientId: number,
    collegeId: number | undefined,
    patch: CollegePatch,
  ): Promise<CollegeDetail>
}
