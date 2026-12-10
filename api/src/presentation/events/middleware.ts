import { createMiddleware } from 'hono/factory'
import { EventService } from '../../application/events/service'
import { D1EventRepository } from '../../infra/d1/event-repository'
import type { env } from '../../infra/cloudflare/env'

export const prepareEvents = createMiddleware<env>(async (c, next) => {
  c.set('eventService', new EventService(new D1EventRepository(c.env.D1)))
  await next()
})
