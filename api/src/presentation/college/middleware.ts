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
})
