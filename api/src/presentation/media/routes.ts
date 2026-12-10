import { z, createRoute, type OpenAPIHono } from '@hono/zod-openapi'
import {
  collegeSelectionSchema,
  imageUploadSchema,
  imageResourceSchema,
  imageResource,
  imageParamsSchema,
  imagePatchSchema,
} from '@collegenavi/schemas'
import type { env } from '../../infra/cloudflare/env'
import { prepareAuth, authenticate } from '../auth/middleware'
import { prepareMedia } from './middleware'
import { errors, security } from '../responses'

export function registerMediaRoutes(app: OpenAPIHono<env>) {
  app.openapi(
    createRoute({
      method: 'post',
      path: '/me/college/images',
      tags: ['画像'],
      summary: '学校・イベントの画像を保存',
      security,
      middleware: [prepareAuth, authenticate, prepareMedia] as const,
      request: {
        query: collegeSelectionSchema,
        body: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: imageUploadSchema.extend({
                file: z
                  .custom<File>(
                    (value) =>
                      imageUploadSchema.shape.file.safeParse(value).success,
                  )
                  .openapi({ type: 'string', format: 'binary' }),
              }),
            },
          },
        },
      },
      responses: {
        201: {
          description: '保存した画像と配信URL',
          content: { 'application/json': { schema: imageResourceSchema } },
        },
        ...errors,
      },
    }),
    async (c) => {
      const { file, ...input } = c.req.valid('form')
      if (!(file instanceof File)) throw new Error('Invalid file')
      const image = await c.var.mediaService.upload(
        c.var.identity.clientId,
        c.req.valid('query').college_id,
        file,
        input,
      )
      return c.json(imageResource(image), 201)
    },
  )

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/me/college/images/{imageId}',
      tags: ['画像'],
      summary: '画像の代替テキスト・表示順を更新',
      security,
      middleware: [prepareAuth, authenticate, prepareMedia] as const,
      request: {
        params: imageParamsSchema,
        query: collegeSelectionSchema,
        body: {
          required: true,
          content: { 'application/json': { schema: imagePatchSchema } },
        },
      },
      responses: {
        200: {
          description: '更新した画像',
          content: { 'application/json': { schema: imageResourceSchema } },
        },
        ...errors,
      },
    }),
    async (c) =>
      c.json(
        imageResource(
          await c.var.mediaService.patch(
            c.var.identity.clientId,
            c.req.valid('query').college_id,
            c.req.valid('param').imageId,
            c.req.valid('json'),
          ),
        ),
        200,
      ),
  )

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/me/college/images/{imageId}',
      tags: ['画像'],
      summary: '所属画像とR2実体を削除',
      security,
      middleware: [prepareAuth, authenticate, prepareMedia] as const,
      request: { params: imageParamsSchema, query: collegeSelectionSchema },
      responses: {
        204: { description: '削除済み（R2障害時は永続予約から再試行）' },
        ...errors,
      },
    }),
    async (c) => {
      await c.var.mediaService.remove(
        c.var.identity.clientId,
        c.req.valid('query').college_id,
        c.req.valid('param').imageId,
      )
      return c.body(null, 204)
    },
  )

  app.openapi(
    createRoute({
      method: 'get',
      path: '/me/college/images/{imageId}',
      tags: ['画像'],
      summary: '所属画像のプレビュー',
      security,
      middleware: [prepareAuth, authenticate, prepareMedia] as const,
      request: { params: imageParamsSchema, query: collegeSelectionSchema },
      responses: {
        200: {
          description: '画像バイナリ',
          content: {
            'image/png': { schema: { type: 'string', format: 'binary' } },
            'image/jpeg': { schema: { type: 'string', format: 'binary' } },
            'image/webp': { schema: { type: 'string', format: 'binary' } },
          },
        },
        ...errors,
      },
    }),
    async (c) => {
      const image = await c.var.mediaService.read(
        c.req.valid('param').imageId,
        c.var.identity.clientId,
        c.req.valid('query').college_id,
      )
      return c.body(image.body, 200, {
        'Content-Type': image.contentType,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      })
    },
  )
  app.openapi(
    createRoute({
      method: 'get',
      path: '/images/{imageId}',
      tags: ['画像'],
      summary: '公開中の学校・イベントの画像',
      middleware: [prepareMedia] as const,
      request: { params: imageParamsSchema },
      responses: {
        200: {
          description: '画像バイナリ',
          content: {
            'image/png': { schema: { type: 'string', format: 'binary' } },
            'image/jpeg': { schema: { type: 'string', format: 'binary' } },
            'image/webp': { schema: { type: 'string', format: 'binary' } },
          },
        },
        ...errors,
      },
    }),
    async (c) => {
      const image = await c.var.mediaService.read(c.req.valid('param').imageId)
      return c.body(image.body, 200, {
        'Content-Type': image.contentType,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      })
    },
  )
}
