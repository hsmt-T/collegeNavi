import {
  eventSchema,
  type EventCreate,
  type EventPatch,
} from '@collegenavi/schemas'
import type { EventRepository } from '../../domain/events/repository'
import { AppError } from '../../domain/errors'
import { D1CollegeRepository } from './college-repository'

export class D1EventRepository implements EventRepository {
  private readonly db: D1DatabaseSession
  constructor(private readonly database: D1Database) {
    this.db = database.withSession('first-primary')
  }
  async remove(
    clientId: number,
    collegeId: number | undefined,
    eventId: number,
  ) {
    const selected = await new D1CollegeRepository(this.database).selectCollege(
      clientId,
      collegeId,
    )
    // FKのCASCADEと画像削除トリガーもこの文と一緒にコミットする。
    const result = await this.db
      .prepare(
        `DELETE FROM events WHERE id = ? AND college_id = ?
      AND EXISTS (SELECT 1 FROM client_colleges WHERE client_id = ? AND college_id = events.college_id)`,
      )
      .bind(eventId, selected, clientId)
      .run()
    if (!result.meta.changes)
      throw new AppError(404, 'EVENT_NOT_FOUND', 'イベントがありません。')
  }
  async patch(
    clientId: number,
    collegeId: number | undefined,
    eventId: number,
    patch: EventPatch,
  ) {
    const selected = await new D1CollegeRepository(this.database).selectCollege(
      clientId,
      collegeId,
    )
    const before = await this.db
      .prepare('SELECT * FROM events WHERE id = ? AND college_id = ?')
      .bind(eventId, selected)
      .first()
    if (!before)
      throw new AppError(404, 'EVENT_NOT_FOUND', 'イベントがありません。')
    const parsed = eventSchema.safeParse({ ...before, ...patch })
    if (!parsed.success)
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'イベントの開始・終了日時と入力を確認してください。',
      )
    const value = parsed.data
    // 読み取った内容を条件に含め、同時更新で検証済みの日時を上書きしない。
    const row = await this.db
      .prepare(
        `UPDATE events SET title = ?, description = ?, starts_at = ?, ends_at = ?, publication_status = ?
      WHERE id = ? AND college_id = ? AND title = ? AND description = ? AND starts_at = ? AND ends_at = ? AND publication_status = ?
      AND EXISTS (SELECT 1 FROM client_colleges WHERE client_id = ? AND college_id = events.college_id) RETURNING *`,
      )
      .bind(
        value.title,
        value.description,
        value.starts_at,
        value.ends_at,
        value.publication_status,
        eventId,
        selected,
        before.title,
        before.description,
        before.starts_at,
        before.ends_at,
        before.publication_status,
        clientId,
      )
      .first()
    if (!row)
      throw new AppError(
        409,
        'EVENT_CHANGED',
        'イベントが変更されました。再取得して更新してください。',
      )
    return eventSchema.parse(row)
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
