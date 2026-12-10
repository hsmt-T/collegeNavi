import { eventSchema, type EventCreate } from '@collegenavi/schemas'
import type { EventRepository } from '../../domain/events/repository'
import { AppError } from '../../domain/errors'
import { D1CollegeRepository } from './college-repository'

export class D1EventRepository implements EventRepository {
  private readonly db: D1DatabaseSession
  constructor(private readonly database: D1Database) {
    this.db = database.withSession('first-primary')
  }
  async create(
    clientId: number,
    collegeId: number | undefined,
    input: EventCreate,
  ) {
    const selected = await new D1CollegeRepository(this.database).selectCollege(
      clientId,
      collegeId,
    )
    const row = await this.db
      .prepare(
        `INSERT INTO events (college_id, title, description, starts_at, ends_at, publication_status)
      SELECT id, ?, ?, ?, ?, ? FROM colleges WHERE id = ? AND EXISTS
      (SELECT 1 FROM client_colleges WHERE client_id = ? AND college_id = colleges.id) RETURNING *`,
      )
      .bind(
        input.title,
        input.description,
        input.starts_at,
        input.ends_at,
        input.publication_status,
        selected,
        clientId,
      )
      .first()
    if (!row)
      throw new AppError(
        403,
        'FORBIDDEN',
        'この学校を操作する権限がありません。',
      )
    return eventSchema.parse(row)
  }
}
