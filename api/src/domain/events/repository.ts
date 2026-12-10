import type { Event, EventCreate } from '@collegenavi/schemas'

export interface EventRepository {
  create(
    clientId: number,
    collegeId: number | undefined,
    input: EventCreate,
  ): Promise<Event>
}
