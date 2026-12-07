import { createRoute, type OpenAPIHono } from '@hono/zod-openapi'
import {
  registerRequestSchema,
  loginRequestSchema,
  loginResponseSchema,
  meResponseSchema,
} from '@collegenavi/schemas'
import type { env } from '../../infra/cloudflare/env'
import { prepareAuth, authenticate } from './middleware'
import { errors, security } from '../responses'

export function registerAuthRoutes(app: OpenAPIHono<env>) {
  app.openapi(
    createRoute({
      method: 'post',
      path: '/auth/register',
      tags: ['認証'],
      summary: '担当者と学校下書きの登録',
      middleware: [prepareAuth] as const,
      request: {
        body: {
          required: true,
          content: { 'application/json': { schema: registerRequestSchema } },
        },
      },
      responses: {
        201: {
          description: '登録完了。ログインは別途必要',
          content: { 'application/json': { schema: meResponseSchema } },
        },
        ...errors,
      },
    }),
    async (c) =>
      c.json(await c.var.authService.register(c.req.valid('json')), 201),
  )
  app.openapi(
    createRoute({
      method: 'post',
      path: '/auth/login',
      tags: ['認証'],
      summary: 'JWTの発行（1時間）',
      middleware: [prepareAuth] as const,
      request: {
        body: {
          required: true,
          content: { 'application/json': { schema: loginRequestSchema } },
        },
      },
      responses: {
        200: {
          description: 'ログイン成功',
          content: { 'application/json': { schema: loginResponseSchema } },
        },
        ...errors,
      },
    }),
    async (c) => {
      const input = c.req.valid('json')
      return c.json(
        await c.var.authService.login(input.email, input.password),
        200,
      )
    },
  )
  app.openapi(
    createRoute({
      method: 'post',
      path: '/auth/logout',
      tags: ['認証'],
      summary: '現在のJWTセッションを失効',
      security,
      middleware: [prepareAuth, authenticate] as const,
      responses: { 204: { description: 'ログアウト完了' }, ...errors },
    }),
    async (c) => {
      await c.var.authService.logout(
        c.var.identity.clientId,
        c.var.identity.jti,
      )
      return c.body(null, 204)
    },
  )
  app.openapi(
    createRoute({
      method: 'get',
      path: '/me',
      tags: ['担当者'],
      summary: '担当者と所属学校の一覧',
      middleware: [prepareAuth, authenticate] as const,
      security,
      responses: {
        200: {
          description: '担当者情報',
          content: { 'application/json': { schema: meResponseSchema } },
        },
        ...errors,
      },
    }),
    async (c) =>
      c.json(await c.var.authService.me(c.var.identity.clientId), 200),
  )
  app.openAPIRegistry.registerComponent('securitySchemes', 'bearerAuth', {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
  })
}
