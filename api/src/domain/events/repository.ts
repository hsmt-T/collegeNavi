import type { Event, EventCreate, EventPatch } from '@collegenavi/schemas'

export interface EventRepository {
  remove(
    clientId: number,
    collegeId: number | undefined,
    eventId: number,
  ): Promise<void>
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
