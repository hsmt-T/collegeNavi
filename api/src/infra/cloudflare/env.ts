import type { EventService } from '../../application/events/service'
import type { MediaService } from '../../application/media/service'
import type { Identity } from '../../domain/auth/token-service'
import type { AuthService } from '../../application/auth/service'
import type { CollegeService } from '../../application/college/service'

export type env = {
  Bindings: CloudflareBindings
  Variables: {
    authService: AuthService
    collegeService: CollegeService
    mediaService: MediaService
    eventService: EventService
    identity: Identity
  }
}
