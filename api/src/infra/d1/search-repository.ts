import type {
  SearchRepository,
  SearchTask,
} from '../../domain/search/repository'
import { activeContractSql } from './publication'

export class D1SearchRepository implements SearchRepository {
  private readonly db: D1DatabaseSession
  constructor(database: D1Database) {
    this.db = database.withSession('first-primary')
  }
  async tasks(clientId: number): Promise<SearchTask[]> {
    const { results } = await this.db
      .prepare(
        `SELECT colleges.id AS college_id, colleges.search_revision,
      colleges.prefecture_code, colleges.publication_status,
      (colleges.publication_status = 'published' AND ${activeContractSql}) AS published,
      college_search_sync.status, college_search_sync.updated_at,
      COALESCE((SELECT json_group_array(keyword) FROM (SELECT keyword FROM college_keywords WHERE college_id = colleges.id ORDER BY id)), '[]') AS keywords
      FROM colleges JOIN college_search_sync ON college_search_sync.college_id = colleges.id
      WHERE EXISTS (SELECT 1 FROM client_colleges WHERE client_id = ? AND college_id = colleges.id)
      AND (colleges.publication_status <> 'draft' OR college_search_sync.status <> 'pending' OR EXISTS (SELECT 1 FROM college_search_vectors WHERE college_id = colleges.id))
      ORDER BY college_search_sync.updated_at LIMIT 5`,
      )
      .bind(clientId)
      .all<{
        college_id: number
        search_revision: number
        prefecture_code: string
        publication_status: string
        published: number
        status: string
        updated_at: string
        keywords: string
      }>()
    return results.map((row) => ({
      collegeId: row.college_id,
      revision: row.search_revision,
      prefecture: row.prefecture_code,
      schoolStatus: row.publication_status,
      published: Boolean(row.published),
      status: row.status,
      updatedAt: row.updated_at,
      keywords: JSON.parse(row.keywords) as string[],
    }))
  }
  async remember(task: SearchTask, id: string) {
    await this.db
      .prepare(
        'INSERT INTO college_search_vectors (college_id, revision, vector_id) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
      )
      .bind(task.collegeId, task.revision, id)
      .run()
  }
  async obsolete(task: SearchTask, keepId?: string) {
    const { results } = await this.db
      .prepare(
        'SELECT vector_id FROM college_search_vectors WHERE college_id = ? AND vector_id <> ? AND revision <= ?',
      )
      .bind(task.collegeId, keepId ?? '', task.revision)
      .all<{ vector_id: string }>()
    return results.map((row) => row.vector_id)
  }
  async mark(
    task: SearchTask,
    status: 'ready' | 'submitted' | 'deleting' | 'failed',
    mutationId?: string,
    indexed = false,
  ) {
    // 過去revisionの処理や、処理中に契約が切れた結果を最新状態に書き戻さない。
    await this.db
      .prepare(
        `UPDATE college_search_sync SET status = ?, mutation_id = COALESCE(?, mutation_id),
      indexed_revision = ?, attempt_count = attempt_count + ?, last_error = ?, updated_at = ?
      WHERE college_id = ? AND desired_revision = ? AND EXISTS (SELECT 1 FROM colleges WHERE id = college_search_sync.college_id
        AND search_revision = ? AND (publication_status = 'published' AND ${activeContractSql}) = ?)`,
      )
      .bind(
        status,
        mutationId ?? null,
        indexed ? task.revision : null,
        status === 'failed' ? 1 : 0,
        status === 'failed' ? 'SEARCH_SYNC_FAILED' : null,
        new Date().toISOString(),
        task.collegeId,
        task.revision,
        task.revision,
        task.published ? 1 : 0,
      )
      .run()
  }
}
