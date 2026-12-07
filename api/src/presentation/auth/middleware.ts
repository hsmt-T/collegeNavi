import { createMiddleware } from 'hono/factory'
import { AppError } from '../../domain/errors'
import { AuthService } from '../../application/auth/service'
import { D1AuthRepository } from '../../infra/d1/auth-repository'
import { ScryptPasswordHasher } from '../../infra/auth/password'
import { JwtTokenService } from '../../infra/auth/jwt'
import type { env } from '../../infra/cloudflare/env'

export const prepareAuth = createMiddleware<env>(async (c, next) => {
  c.header('Cache-Control', 'no-store')
  c.set(
    'authService',
    new AuthService(
      new D1AuthRepository(c.env.D1),
      new ScryptPasswordHasher(),
      new JwtTokenService(c.env.JWT_SECRET),
    ),
  )
  await next()
})
export const authenticate = createMiddleware<env>(async (c, next) => {
  const authorization = c.req.header('Authorization')
  const token = authorization && /^Bearer ([^\s]+)$/i.exec(authorization)?.[1]
  if (!token)
    throw new AppError(
      401,
      'UNAUTHORIZED',
      'Bearerトークンを指定してください。',
    )
  c.set('identity', await c.var.authService.authenticate(token))
  await next()
})
