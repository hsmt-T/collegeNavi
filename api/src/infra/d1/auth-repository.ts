import {
  meResponseSchema,
  type Client,
  type RegisterRequest,
} from '@collegenavi/schemas'
import { AppError } from '../../domain/errors'
import type { AuthRepository } from '../../domain/auth/repository'

export class D1AuthRepository implements AuthRepository {
  private readonly db: D1DatabaseSession
  constructor(database: D1Database) {
    // 認証・ログアウト直後に古いレプリカの状態を読まない。
    this.db = database.withSession('first-primary')
  }
  async findClientByEmail(email: string) {
    return this.db
      .prepare(
        'SELECT id, name, email, password_hash FROM clients WHERE email = ?',
      )
      .bind(email)
      .first<Client>()
  }
  async register(input: RegisterRequest, passwordHash: string) {
    try {
      const results = await this.db.batch([
        this.db
          .prepare(
            'INSERT INTO clients (name, email, password_hash) VALUES (?, ?, ?) RETURNING id, name, email',
          )
          .bind(input.staff_name, input.email, passwordHash),
        this.db
          .prepare('INSERT INTO colleges (name) VALUES (?) RETURNING id, name')
          .bind(input.school_name),
        // 直前のINSERTはcolleges。D1 batch全体を一つのトランザクションにする。
        this.db
          .prepare(
            'INSERT INTO client_colleges (client_id, college_id) VALUES ((SELECT id FROM clients WHERE email = ?), last_insert_rowid())',
          )
          .bind(input.email),
      ])
      return meResponseSchema.parse({
        client: results[0].results[0],
        colleges: results[1].results,
      })
    } catch (error) {
      if (String(error).includes('UNIQUE constraint failed: clients.email')) {
        throw new AppError(
          409,
          'EMAIL_ALREADY_EXISTS',
          'このメールアドレスは登録済みです。',
        )
      }
      throw error
    }
  }
  async findMe(clientId: number) {
    const result = await this.db.batch([
      this.db
        .prepare('SELECT id, name, email FROM clients WHERE id = ?')
        .bind(clientId),
      this.db
        .prepare(
          'SELECT c.id, c.name FROM colleges c JOIN client_colleges cc ON cc.college_id = c.id WHERE cc.client_id = ? ORDER BY c.id',
        )
        .bind(clientId),
    ])
    if (!result[0].results.length) return null
    return meResponseSchema.parse({
      client: result[0].results[0],
      colleges: result[1].results,
    })
  }
  async createSession(jti: string, clientId: number, expiresAt: number) {
    await this.db.batch([
      this.db
        .prepare('DELETE FROM auth_sessions WHERE expires_at <= ?')
        .bind(Math.floor(Date.now() / 1000)),
      this.db
        .prepare(
          'INSERT INTO auth_sessions (jti, client_id, expires_at) VALUES (?, ?, ?)',
        )
        .bind(jti, clientId, expiresAt),
    ])
  }
  async hasSession(jti: string, clientId: number, expiresAt: number) {
    return Boolean(
      await this.db
        .prepare(
          'SELECT 1 FROM auth_sessions WHERE jti = ? AND client_id = ? AND expires_at = ? AND expires_at > ?',
        )
        .bind(jti, clientId, expiresAt, Math.floor(Date.now() / 1000))
        .first(),
    )
  }
  async deleteSession(jti: string, clientId: number) {
    await this.db
      .prepare('DELETE FROM auth_sessions WHERE jti = ? AND client_id = ?')
      .bind(jti, clientId)
      .run()
  }
}
