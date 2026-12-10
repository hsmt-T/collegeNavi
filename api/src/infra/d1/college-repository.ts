import { activeContractSql } from './publication'
import {
  collegeDetailSchema,
  imageResource,
  imgSchema,
  type CollegePatch,
  type CollegePublication,
} from '@collegenavi/schemas'
import { AppError } from '../../domain/errors'
import type { CollegeRepository } from '../../domain/college/repository'

export class D1CollegeRepository implements CollegeRepository {
  private readonly db: D1DatabaseSession
  constructor(database: D1Database) {
    // 認証・ログアウト直後に古いレプリカの状態を読まない。
    this.db = database.withSession('first-primary')
  }
  async selectCollege(clientId: number, collegeId?: number) {
    const { results } = await this.db
      .prepare(
        'SELECT college_id FROM client_colleges WHERE client_id = ? ORDER BY college_id',
      )
      .bind(clientId)
      .all<{ college_id: number }>()
    if (collegeId !== undefined) {
      if (!results.some((row) => row.college_id === collegeId))
        throw new AppError(
          403,
          'FORBIDDEN',
          'この学校を操作する権限がありません。',
        )
      return collegeId
    }
    if (!results.length)
      throw new AppError(404, 'COLLEGE_NOT_FOUND', '所属する学校がありません。')
    if (results.length > 1)
      throw new AppError(
        409,
        'COLLEGE_SELECTION_REQUIRED',
        'college_idで対象の学校を指定してください。',
      )
    return results[0].college_id
  }
  async getCollege(clientId: number, collegeId?: number) {
    const selected = await this.selectCollege(clientId, collegeId)
    const membership =
      'EXISTS (SELECT 1 FROM client_colleges WHERE client_id = ? AND college_id = ?)'
    const results = await this.db.batch([
      this.db
        .prepare(`SELECT * FROM colleges WHERE id = ? AND ${membership}`)
        .bind(selected, clientId, selected),
      this.db
        .prepare(
          `SELECT keyword FROM college_keywords WHERE college_id = ? AND ${membership} ORDER BY id`,
        )
        .bind(selected, clientId, selected),
      this.db
        .prepare(
          `SELECT * FROM imgs WHERE college_id = ? AND ${membership} ORDER BY sort_order, id`,
        )
        .bind(selected, clientId, selected),
      this.db
        .prepare(
          `SELECT * FROM events WHERE college_id = ? AND ${membership} ORDER BY starts_at, id`,
        )
        .bind(selected, clientId, selected),
    ])
    if (!results[0].results.length)
      throw new AppError(
        403,
        'FORBIDDEN',
        'この学校を操作する権限がありません。',
      )
    return collegeDetailSchema.parse({
      college: results[0].results[0],
      keywords: results[1].results.map(
        (row) => (row as { keyword: string }).keyword,
      ),
      images: results[2].results.map((row) =>
        imageResource(imgSchema.parse(row)),
      ),
      events: results[3].results,
    })
  }
  async publish(
    clientId: number,
    collegeId: number | undefined,
    input: CollegePublication,
  ) {
    const selected = await this.selectCollege(clientId, collegeId)
    const status = input.publication_status
    const allowed = `EXISTS (SELECT 1 FROM client_colleges WHERE client_id = ? AND college_id = colleges.id)
      AND (? = 'draft' OR (length(trim(name)) > 0 AND length(trim(location)) > 0 AND length(trim(field)) > 0
      AND prefecture_code BETWEEN '01' AND '47' AND prefecture_code GLOB '[0-4][0-9]' AND ${activeContractSql}))`
    const results = await this.db.batch([
      this.db
        .prepare(
          `UPDATE colleges SET search_revision = search_revision + CASE WHEN publication_status <> ? THEN 1 ELSE 0 END,
        publication_status = ? WHERE id = ? AND ${allowed} RETURNING id`,
        )
        .bind(status, status, selected, clientId, status),
      this.db
        .prepare(
          `INSERT INTO college_search_sync (college_id, desired_revision, index_version, status, updated_at)
        SELECT id, search_revision, 'keywords-v1', CASE WHEN publication_status = 'published' THEN 'pending' ELSE 'deleting' END, ? FROM colleges
        WHERE id = ? AND publication_status = ? AND ${allowed}
        ON CONFLICT(college_id) DO UPDATE SET desired_revision = excluded.desired_revision,
          status = excluded.status, attempt_count = 0, last_error = NULL, mutation_id = NULL, updated_at = excluded.updated_at
        WHERE desired_revision <> excluded.desired_revision`,
        )
        .bind(new Date().toISOString(), selected, status, clientId, status),
    ])
    if (!results[0].results.length)
      throw new AppError(
        409,
        'PUBLICATION_REQUIREMENTS_NOT_MET',
        '公開には学校名・所在地・分野・都道府県と有効な契約が必要です。',
      )
    return this.getCollege(clientId, selected)
  }
  async patchCollege(
    clientId: number,
    collegeId: number | undefined,
    patch: CollegePatch,
  ) {
    const selected = await this.selectCollege(clientId, collegeId)
    const fields = [
      'name',
      'location',
      'field',
      'site',
      'description',
      'features',
      'prefecture_code',
    ] as const
    const entries = fields.filter((field) => patch[field] !== undefined)
    const keywordJson =
      patch.keywords === undefined ? null : JSON.stringify(patch.keywords)
    const region = patch.prefecture_code ?? null
    const allowed =
      "publication_status = 'draft' AND EXISTS (SELECT 1 FROM client_colleges WHERE client_id = ? AND college_id = colleges.id)"
    const assignments = entries.map((field) => `${field} = ?`)
    // 比較とrevision更新も同じSQL内で行い、同時更新による版の取りこぼしを防ぐ。
    assignments.push(`search_revision = search_revision + CASE WHEN
      (? IS NOT NULL AND prefecture_code <> ?) OR
      (? IS NOT NULL AND ? <> COALESCE((SELECT json_group_array(keyword) FROM
        (SELECT keyword FROM college_keywords WHERE college_id = colleges.id ORDER BY id)), '[]'))
      THEN 1 ELSE 0 END`)
    const statements = [
      this.db
        .prepare(
          `UPDATE colleges SET ${assignments.join(', ')} WHERE id = ? AND ${allowed}`,
        )
        .bind(
          ...entries.map((field) => patch[field]),
          region,
          region,
          keywordJson,
          keywordJson,
          selected,
          clientId,
        ),
    ]
    if (patch.keywords !== undefined) {
      statements.push(
        this.db
          .prepare(
            `DELETE FROM college_keywords WHERE college_id IN (SELECT id FROM colleges WHERE id = ? AND ${allowed})`,
          )
          .bind(selected, clientId),
      )
      for (const keyword of patch.keywords) {
        statements.push(
          this.db
            .prepare(
              `INSERT INTO college_keywords (college_id, keyword) SELECT id, ? FROM colleges WHERE id = ? AND ${allowed}`,
            )
            .bind(keyword, selected, clientId),
        )
      }
    }
    statements.push(
      this.db
        .prepare(
          `INSERT INTO college_search_sync
      (college_id, desired_revision, index_version, status, updated_at)
      SELECT id, search_revision, 'keywords-v1', 'pending', ? FROM colleges
      WHERE id = ? AND search_revision > 0 AND ${allowed}
      ON CONFLICT(college_id) DO UPDATE SET desired_revision = excluded.desired_revision,
        status = 'pending', attempt_count = 0, last_error = NULL, updated_at = excluded.updated_at
      WHERE desired_revision <> excluded.desired_revision`,
        )
        .bind(new Date().toISOString(), selected, clientId),
    )
    const results = await this.db.batch(statements)
    if (!results[0].meta.changes)
      throw new AppError(
        409,
        'COLLEGE_NOT_DRAFT',
        '下書きの学校情報だけ編集できます。',
      )
    return this.getCollege(clientId, selected)
  }
}
