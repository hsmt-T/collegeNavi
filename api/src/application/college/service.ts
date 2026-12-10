import type { CollegePatch, CollegePublication } from '@collegenavi/schemas'
import type { CollegeRepository } from '../../domain/college/repository'

export class CollegeService {
  constructor(private readonly repository: CollegeRepository) {}
  publish(
    clientId: number,
    collegeId: number | undefined,
    input: CollegePublication,
  ) {
    return this.repository.publish(clientId, collegeId, input)
  }
  get(clientId: number, collegeId?: number) {
    return this.repository.getCollege(clientId, collegeId)
  }
  patch(clientId: number, collegeId: number | undefined, patch: CollegePatch) {
    return this.repository.patchCollege(clientId, collegeId, patch)
  }
}
