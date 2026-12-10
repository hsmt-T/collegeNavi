import type { EventCreate, EventPatch } from '@collegenavi/schemas'
import type { EventRepository } from '../../domain/events/repository'

export class EventService {
  constructor(private readonly repository: EventRepository) {}
  remove(clientId: number, collegeId: number | undefined, eventId: number) {
    return this.repository.remove(clientId, collegeId, eventId)
  }
  patch(
    clientId: number,
    collegeId: number | undefined,
    eventId: number,
    patch: EventPatch,
  ) {
    return this.repository.patch(clientId, collegeId, eventId, patch)
  }
  create(clientId: number, collegeId: number | undefined, input: EventCreate) {
    return this.repository.create(clientId, collegeId, input)
  }
}
