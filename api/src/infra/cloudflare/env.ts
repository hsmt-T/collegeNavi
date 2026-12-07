import type { Identity } from '../../domain/auth/token-service'
import type { AuthService } from '../../application/auth/service'
import type { CollegeService } from '../../application/college/service'

export type env = {
  Bindings: CloudflareBindings
  Variables: {
    authService: AuthService
    collegeService: CollegeService
    identity: Identity
  }
}
