import { sign, verify } from 'hono/jwt'
import { AppError } from '../../domain/errors'
import type { Identity, TokenService } from '../../domain/auth/token-service'

const issuer = 'collegenavi-api'
const audience = 'collegenavi-school'
const lifetime = 3600

export class JwtTokenService implements TokenService {
  constructor(private readonly secret: string) {}
  private key() {
    if (
      typeof this.secret !== 'string' ||
      new TextEncoder().encode(this.secret).length < 32
    ) {
      throw new AppError(
        503,
        'AUTH_NOT_CONFIGURED',
        '認証の設定が完了していません。',
      )
    }
    return this.secret
  }
  async issue(clientId: number) {
    const issuedAt = Math.floor(Date.now() / 1000)
    const identity = {
      clientId,
      jti: crypto.randomUUID(),
      expiresAt: issuedAt + lifetime,
    }
    const token = await sign(
      {
        sub: String(clientId),
        jti: identity.jti,
        iat: issuedAt,
        exp: identity.expiresAt,
        iss: issuer,
        aud: audience,
      },
      this.key(),
      'HS256',
    )
    return { token, identity, expiresIn: lifetime }
  }
  async verify(token: string): Promise<Identity> {
    const key = this.key()
    try {
      const payload = await verify(token, key, {
        alg: 'HS256',
        iss: issuer,
        aud: audience,
      })
      const clientId = Number(payload.sub)
      if (
        typeof payload.sub !== 'string' ||
        !/^[1-9]\d*$/.test(payload.sub) ||
        !Number.isSafeInteger(clientId) ||
        typeof payload.jti !== 'string' ||
        !payload.jti ||
        !Number.isSafeInteger(payload.exp) ||
        !Number.isSafeInteger(payload.iat) ||
        (payload.exp as number) - (payload.iat as number) !== lifetime
      )
        throw new Error('Invalid claims')
      return { clientId, jti: payload.jti, expiresAt: payload.exp as number }
    } catch {
      throw new AppError(401, 'UNAUTHORIZED', 'ログインし直してください。')
    }
  }
}
