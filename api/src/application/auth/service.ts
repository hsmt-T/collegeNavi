import type { RegisterRequest } from '@collegenavi/schemas'
import { AppError } from '../../domain/errors'
import type { AuthRepository } from '../../domain/auth/repository'
import type { PasswordHasher } from '../../domain/auth/password-hasher'
import type { TokenService } from '../../domain/auth/token-service'

export class AuthService {
  constructor(
    private readonly repository: AuthRepository,
    private readonly passwords: PasswordHasher,
    private readonly tokens: TokenService,
  ) {}

  async register(input: RegisterRequest) {
    const email = input.email.toLowerCase()
    if (await this.repository.findClientByEmail(email)) {
      throw new AppError(
        409,
        'EMAIL_ALREADY_EXISTS',
        'このメールアドレスは登録済みです。',
      )
    }
    return this.repository.register(
      { ...input, email },
      await this.passwords.hash(input.password),
    )
  }

  async login(email: string, password: string) {
    const client = await this.repository.findClientByEmail(email.toLowerCase())
    // 存在しないメールでも同じコストで検証する。
    const valid = await this.passwords.verify(
      password,
      client?.password_hash ?? dummyHash,
    )
    if (!client || !valid)
      throw new AppError(
        401,
        'INVALID_CREDENTIALS',
        'メールアドレスまたはパスワードが正しくありません。',
      )
    const issued = await this.tokens.issue(client.id)
    await this.repository.createSession(
      issued.identity.jti,
      client.id,
      issued.identity.expiresAt,
    )
    return {
      access_token: issued.token,
      token_type: 'Bearer' as const,
      expires_in: issued.expiresIn,
    }
  }

  async authenticate(token: string) {
    const identity = await this.tokens.verify(token)
    if (
      !(await this.repository.hasSession(
        identity.jti,
        identity.clientId,
        identity.expiresAt,
      ))
    ) {
      throw new AppError(401, 'UNAUTHORIZED', 'ログインし直してください。')
    }
    return identity
  }

  logout(clientId: number, jti: string) {
    return this.repository.deleteSession(jti, clientId)
  }
  async me(clientId: number) {
    const me = await this.repository.findMe(clientId)
    if (!me)
      throw new AppError(401, 'UNAUTHORIZED', 'ログインし直してください。')
    return me
  }
}

// 同じscrypt設定で処理するための、非アカウント用固定ソルト・比較値。
const dummyHash = `scrypt$16384$8$5$${'00'.repeat(16)}$${'00'.repeat(32)}`
