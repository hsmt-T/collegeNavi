import type { CollegePatch } from '@collegenavi/schemas'
import type { CollegeRepository } from '../../domain/college/repository'

export class CollegeService {
  constructor(private readonly repository: CollegeRepository) {}
  get(clientId: number, collegeId?: number) {
    return this.repository.getCollege(clientId, collegeId)
  }
  patch(clientId: number, collegeId: number | undefined, patch: CollegePatch) {
    return this.repository.patchCollege(clientId, collegeId, patch)
  }
}
