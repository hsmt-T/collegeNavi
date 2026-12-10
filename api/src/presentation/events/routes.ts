import { createRoute, type OpenAPIHono } from '@hono/zod-openapi'
import {
  collegeSelectionSchema,
  eventCreateSchema,
  eventSchema,
} from '@collegenavi/schemas'
import type { env } from '../../infra/cloudflare/env'
import { prepareAuth, authenticate } from '../auth/middleware'
import { prepareEvents } from './middleware'
import { errors, security } from '../responses'

export function registerEventRoutes(app: OpenAPIHono<env>) {
  app.openapi(
    createRoute({
      method: 'post',
      path: '/me/college/events',
      tags: ['イベント'],
      summary: '所属学校のイベントを作成',
      security,
      middleware: [prepareAuth, authenticate, prepareEvents] as const,
      request: {
        query: collegeSelectionSchema,
        body: {
          required: true,
          content: { 'application/json': { schema: eventCreateSchema } },
        },
      },
      responses: {
        201: {
          description: '作成したイベント',
          content: { 'application/json': { schema: eventSchema } },
        },
        ...errors,
      },
    }),
    async (c) =>
      c.json(
        await c.var.eventService.create(
          c.var.identity.clientId,
          c.req.valid('query').college_id,
          c.req.valid('json'),
        ),
        201,
      ),
  )
}
