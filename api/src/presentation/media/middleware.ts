import { createMiddleware } from 'hono/factory'
import { MediaService } from '../../application/media/service'
import { D1MediaRepository } from '../../infra/d1/media-repository'
import { R2ImageStorage } from '../../infra/r2/image-storage'
import type { env } from '../../infra/cloudflare/env'

export function prepareMediaService(bindings: CloudflareBindings) {
  return new MediaService(
    new D1MediaRepository(bindings.D1),
    new R2ImageStorage(bindings.R2),
  )
}
export const prepareMedia = createMiddleware<env>(async (c, next) => {
  const service = prepareMediaService(c.env)
  c.set('mediaService', service)
  if (c.get('identity')) await service.cleanup()
  await next()
})
