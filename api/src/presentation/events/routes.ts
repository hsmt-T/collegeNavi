import { prepareMedia } from '../media/middleware'
import { createRoute, type OpenAPIHono } from '@hono/zod-openapi'
import {
  collegeSelectionSchema,
  eventCreateSchema,
  eventSchema,
  eventPatchSchema,
  eventParamsSchema,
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

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/me/college/events/{eventId}',
      tags: ['イベント'],
      summary: '所属学校のイベントを更新',
      security,
      middleware: [prepareAuth, authenticate, prepareEvents] as const,
      request: {
        params: eventParamsSchema,
        query: collegeSelectionSchema,
        body: {
          required: true,
          content: { 'application/json': { schema: eventPatchSchema } },
        },
      },
      responses: {
        200: {
          description: '更新したイベント',
          content: { 'application/json': { schema: eventSchema } },
        },
        ...errors,
      },
    }),
    async (c) =>
      c.json(
        await c.var.eventService.patch(
          c.var.identity.clientId,
          c.req.valid('query').college_id,
          c.req.valid('param').eventId,
          c.req.valid('json'),
        ),
        200,
      ),
  )

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/me/college/events/{eventId}',
      tags: ['イベント'],
      summary: '所属イベントと関連画像を削除',
      security,
      middleware: [
        prepareAuth,
        authenticate,
        prepareEvents,
        prepareMedia,
      ] as const,
      request: { params: eventParamsSchema, query: collegeSelectionSchema },
      responses: {
        204: {
          description: '関連画像も削除済み（R2障害時は永続予約から再試行）',
        },
        ...errors,
      },
    }),
    async (c) => {
      await c.var.eventService.remove(
        c.var.identity.clientId,
        c.req.valid('query').college_id,
        c.req.valid('param').eventId,
      )
      await c.var.mediaService.cleanup()
      return c.body(null, 204)
    },
  )
}
