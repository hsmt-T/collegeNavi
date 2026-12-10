import { SearchService } from '../../application/search/service'
import { D1SearchRepository } from '../../infra/d1/search-repository'
import { VectorizeSearchIndex } from '../../infra/search/vectorize-index'
import { prepareMediaService } from '../media/middleware'
import { createMiddleware } from 'hono/factory'
import { CollegeService } from '../../application/college/service'
import { D1CollegeRepository } from '../../infra/d1/college-repository'
import type { env } from '../../infra/cloudflare/env'

export const prepareCollege = createMiddleware<env>(async (c, next) => {
  c.set('collegeService', new CollegeService(new D1CollegeRepository(c.env.D1)))
  const media = prepareMediaService(c.env)
  await media.cleanup()
  await next()
  if (c.res.status < 400)
    await new SearchService(
      new D1SearchRepository(c.env.D1),
      new VectorizeSearchIndex(c.env.AI, c.env.VECTORIZE),
    ).sync(c.var.identity.clientId)
})
