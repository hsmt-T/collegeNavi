import { createRoute, type OpenAPIHono } from '@hono/zod-openapi'
import {
  collegeDetailSchema,
  collegePatchSchema,
  collegeSelectionSchema,
  collegePublicationSchema,
} from '@collegenavi/schemas'
import type { env } from '../../infra/cloudflare/env'
import { prepareAuth, authenticate } from '../auth/middleware'
import { prepareCollege } from './middleware'
import { errors, security } from '../responses'

export function registerCollegeRoutes(app: OpenAPIHono<env>) {
  app.openapi(
    createRoute({
      method: 'get',
      path: '/me/college',
      tags: ['学校'],
      summary: '所属学校の下書き・関連情報の取得',
      security,
      middleware: [prepareAuth, authenticate, prepareCollege] as const,
      request: { query: collegeSelectionSchema },
      responses: {
        200: {
          description: '学校・キーワード・画像・イベント',
          content: { 'application/json': { schema: collegeDetailSchema } },
        },
        ...errors,
      },
    }),
    async (c) =>
      c.json(
        await c.var.collegeService.get(
          c.var.identity.clientId,
          c.req.valid('query').college_id,
        ),
        200,
      ),
  )
  app.openapi(
    createRoute({
      method: 'patch',
      path: '/me/college',
      tags: ['学校'],
      summary: '学校下書きの部分更新（keywordsは配列全置換）',
      security,
      middleware: [prepareAuth, authenticate, prepareCollege] as const,
      request: {
        query: collegeSelectionSchema,
        body: {
          required: true,
          content: { 'application/json': { schema: collegePatchSchema } },
        },
      },
      responses: {
        200: {
          description: '保存後の学校情報',
          content: { 'application/json': { schema: collegeDetailSchema } },
        },
        ...errors,
      },
    }),
    async (c) =>
      c.json(
        await c.var.collegeService.patch(
          c.var.identity.clientId,
          c.req.valid('query').college_id,
          c.req.valid('json'),
        ),
        200,
      ),
  )

  app.openapi(
    createRoute({
      method: 'put',
      path: '/me/college/publication',
      tags: ['学校'],
      summary: '契約・必須項目を検証して公開状態を切り替え',
      security,
      middleware: [prepareAuth, authenticate, prepareCollege] as const,
      request: {
        query: collegeSelectionSchema,
        body: {
          required: true,
          content: { 'application/json': { schema: collegePublicationSchema } },
        },
      },
      responses: {
        200: {
          description: '公開状態変更後の学校情報（検索反映は内部で再試行）',
          content: { 'application/json': { schema: collegeDetailSchema } },
        },
        ...errors,
      },
    }),
    async (c) =>
      c.json(
        await c.var.collegeService.publish(
          c.var.identity.clientId,
          c.req.valid('query').college_id,
          c.req.valid('json'),
        ),
        200,
      ),
  )
}
