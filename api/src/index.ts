import { registerEventRoutes } from './presentation/events/routes'
import { registerMediaRoutes } from './presentation/media/routes'
import { swaggerUI } from '@hono/swagger-ui'
import { OpenAPIHono } from '@hono/zod-openapi'
import type { env } from './infra/cloudflare/env'
import { bodyLimit } from 'hono/body-limit'
import { HTTPException } from 'hono/http-exception'
import { registerAuthRoutes } from './presentation/auth/routes'
import { registerCollegeRoutes } from './presentation/college/routes'
import { AppError } from './domain/errors'

const app = new OpenAPIHono<env>({
  defaultHook: (result, c) => {
    if (!result.success)
      return c.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: result.error.issues
              .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
              .join('; '),
          },
        },
        400,
      )
  },
})
app.use('*', async (c, next) =>
  bodyLimit({
    maxSize:
      c.req.method === 'POST' && c.req.path === '/me/college/images'
        ? 5 * 1024 * 1024 + 64 * 1024
        : 64 * 1024,
    onError: (c) =>
      c.json(
        {
          error: {
            code: 'PAYLOAD_TOO_LARGE',
            message: 'リクエストのサイズ上限を超えています。',
          },
        },
        413,
      ),
  })(c, next),
)
app.onError((error, c) => {
  if (error instanceof AppError)
    return c.json(
      { error: { code: error.code, message: error.message } },
      error.status,
    )
  if (error instanceof HTTPException && error.status === 400)
    return c.json(
      {
        error: {
          code: 'BAD_REQUEST',
          message: 'JSON形式の入力を確認してください。',
        },
      },
      400,
    )
  // DBエラーや入力値・パスワード・トークンをレスポンスやログに出さない。
  return c.json(
    { error: { code: 'INTERNAL_ERROR', message: '処理に失敗しました。' } },
    500,
  )
})
registerAuthRoutes(app)
registerCollegeRoutes(app)
registerMediaRoutes(app)
registerEventRoutes(app)

app.get('/health/db', async (c) => {
  const result = await c.env.D1.prepare('SELECT 1 AS connected').first<{
    connected: number
  }>()
  return c.json(result)
})

app.doc31('/openapi.json', {
  openapi: '3.1.0',
  info: {
    title: 'カレッジナビ API',
    version: '0.1.0',
    description: 'カレッジナビのバックエンドAPI仕様',
  },
})

app.get('/docs', swaggerUI({ url: '/openapi.json' }))

export default app
