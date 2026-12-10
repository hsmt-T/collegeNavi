import type { EventCreate } from '@collegenavi/schemas'
import type { EventRepository } from '../../domain/events/repository'

export class EventService {
  constructor(private readonly repository: EventRepository) {}
  create(clientId: number, collegeId: number | undefined, input: EventCreate) {
    return this.repository.create(clientId, collegeId, input)
  }
}
