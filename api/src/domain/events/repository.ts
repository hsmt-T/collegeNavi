import type { Event, EventCreate, EventPatch } from '@collegenavi/schemas'

export interface EventRepository {
  patch(
    clientId: number,
    collegeId: number | undefined,
    eventId: number,
    patch: EventPatch,
  ): Promise<Event>
  create(
    clientId: number,
    collegeId: number | undefined,
    input: EventCreate,
  ): Promise<Event>
}
