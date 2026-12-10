import { activeContractSql } from './publication'
import { imgSchema, type ImagePatch } from '@collegenavi/schemas'
import type { ImageInput, MediaRepository } from '../../domain/media/repository'
import { AppError } from '../../domain/errors'
import { D1CollegeRepository } from './college-repository'

export class D1MediaRepository implements MediaRepository {
  private readonly db: D1DatabaseSession
  constructor(private readonly database: D1Database) {
    this.db = database.withSession('first-primary')
  }
  async authorize(clientId: number, collegeId?: number, eventId?: number) {
    const selected = await new D1CollegeRepository(this.database).selectCollege(
      clientId,
      collegeId,
    )
    if (eventId !== undefined) {
      const event = await this.db
        .prepare('SELECT id FROM events WHERE id = ? AND college_id = ?')
        .bind(eventId, selected)
        .first()
      if (!event)
        throw new AppError(404, 'EVENT_NOT_FOUND', 'イベントがありません。')
    }
    return selected
  }
  async patch(
    clientId: number,
    collegeId: number | undefined,
    imageId: number,
    patch: ImagePatch,
  ) {
    const selected = await this.authorize(clientId, collegeId)
    const row = await this.db
      .prepare(
        `UPDATE imgs SET alt = COALESCE(?, alt), sort_order = COALESCE(?, sort_order)
      WHERE id = ? AND college_id = ? AND EXISTS (SELECT 1 FROM client_colleges WHERE client_id = ? AND college_id = imgs.college_id) RETURNING *`,
      )
      .bind(
        patch.alt ?? null,
        patch.sort_order ?? null,
        imageId,
        selected,
        clientId,
      )
      .first()
    if (!row) throw new AppError(404, 'IMAGE_NOT_FOUND', '画像がありません。')
    return imgSchema.parse(row)
  }
  async remove(
    clientId: number,
    collegeId: number | undefined,
    imageId: number,
  ) {
    const selected = await this.authorize(clientId, collegeId)
    const result = await this.db
      .prepare(
        `DELETE FROM imgs WHERE id = ? AND college_id = ?
      AND EXISTS (SELECT 1 FROM client_colleges WHERE client_id = ? AND college_id = imgs.college_id)`,
      )
      .bind(imageId, selected, clientId)
      .run()
    if (!result.meta.changes)
      throw new AppError(404, 'IMAGE_NOT_FOUND', '画像がありません。')
  }
  async stage(key: string) {
    await this.db
      .prepare('INSERT INTO r2_cleanup (key, ready_at) VALUES (?, ?)')
      .bind(key, new Date(Date.now() + 3600_000).toISOString())
      .run()
  }
  async create(
    clientId: number,
    collegeId: number,
    key: string,
    input: ImageInput,
  ) {
    const results = await this.db.batch([
      this.db
        .prepare(
          `INSERT INTO imgs (key, alt, college_id, event_id, sort_order)
        SELECT ?, ?, id, ?, ? FROM colleges WHERE id = ?
        AND EXISTS (SELECT 1 FROM client_colleges WHERE client_id = ? AND college_id = colleges.id)
        AND (? IS NULL OR EXISTS (SELECT 1 FROM events WHERE id = ? AND college_id = colleges.id)) RETURNING *`,
        )
        .bind(
          key,
          input.alt,
          input.event_id ?? null,
          input.sort_order,
          collegeId,
          clientId,
          input.event_id ?? null,
          input.event_id ?? null,
        ),
      this.db
        .prepare(
          'DELETE FROM r2_cleanup WHERE key = ? AND EXISTS (SELECT 1 FROM imgs WHERE key = ?)',
        )
        .bind(key, key),
    ])
    if (!results[0].results.length)
      throw new AppError(
        403,
        'FORBIDDEN',
        'この画像を操作する権限がありません。',
      )
    return imgSchema.parse(results[0].results[0])
  }
  async find(imageId: number, clientId?: number, collegeId?: number) {
    const selected =
      clientId === undefined
        ? undefined
        : await this.authorize(clientId, collegeId)
    const row = await this.db
      .prepare(
        `SELECT imgs.* FROM imgs JOIN colleges ON colleges.id = imgs.college_id
      WHERE imgs.id = ? AND ${
        selected === undefined
          ? `colleges.publication_status = 'published' AND ${activeContractSql} AND (imgs.event_id IS NULL OR EXISTS (SELECT 1 FROM events WHERE id = imgs.event_id AND publication_status = 'published'))`
          : 'imgs.college_id = ? AND EXISTS (SELECT 1 FROM client_colleges WHERE client_id = ? AND college_id = imgs.college_id)'
      }`,
      )
      .bind(imageId, ...(selected === undefined ? [] : [selected, clientId!]))
      .first()
    if (!row) throw new AppError(404, 'IMAGE_NOT_FOUND', '画像がありません。')
    return imgSchema.parse(row)
  }
  async abandon(key: string) {
    await this.db
      .prepare(
        'UPDATE r2_cleanup SET ready_at = ? WHERE key = ? AND NOT EXISTS (SELECT 1 FROM imgs WHERE key = ?)',
      )
      .bind(new Date().toISOString(), key, key)
      .run()
  }
  async pending() {
    const { results } = await this.db
      .prepare(
        'SELECT key FROM r2_cleanup WHERE ready_at <= ? AND NOT EXISTS (SELECT 1 FROM imgs WHERE imgs.key = r2_cleanup.key) ORDER BY ready_at LIMIT 20',
      )
      .bind(new Date().toISOString())
      .all<{ key: string }>()
    return results.map((row) => row.key)
  }
  async complete(key: string) {
    await this.db
      .prepare('DELETE FROM r2_cleanup WHERE key = ?')
      .bind(key)
      .run()
  }
}
