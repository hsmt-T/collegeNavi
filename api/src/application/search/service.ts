import type {
  SearchIndex,
  SearchRepository,
} from '../../domain/search/repository'

export class SearchService {
  constructor(
    private readonly repository: SearchRepository,
    private readonly index: SearchIndex,
  ) {}
  async sync(clientId: number) {
    try {
      for (const task of await this.repository.tasks(clientId)) {
        try {
          const id = `${task.collegeId}:${task.revision}`
          const shouldIndex = task.published && task.keywords.length > 0
          const obsolete = await this.repository.obsolete(
            task,
            shouldIndex ? id : undefined,
          )
          // 下書き編集で積んだpendingは公開時まで保持する。
          if (
            task.schoolStatus === 'draft' &&
            task.status === 'pending' &&
            !obsolete.length
          )
            continue
          let deleted = true
          for (let offset = 0; offset < obsolete.length; offset += 100) {
            if (
              !(await this.index.remove(obsolete.slice(offset, offset + 100)))
            )
              deleted = false
          }
          if (!shouldIndex) {
            await this.repository.mark(task, deleted ? 'ready' : 'deleting')
            continue
          }
          if (await this.index.exists(id, task.revision)) {
            await this.repository.mark(
              task,
              deleted ? 'ready' : 'submitted',
              undefined,
              true,
            )
            continue
          }
          // 受付済みの非同期mutationは一定時間待ち、取りこぼした場合も再送する。
          if (
            task.status === 'submitted' &&
            Date.now() - Date.parse(task.updatedAt) < 60_000
          )
            continue
          if (
            task.status === 'failed' &&
            Date.now() - Date.parse(task.updatedAt) < 30_000
          )
            continue
          await this.repository.remember(task, id)
          const mutation = await this.index.upsert(task, id)
          await this.repository.mark(task, 'submitted', mutation)
        } catch {
          await this.repository.mark(task, 'failed')
        }
      }
    } catch {
      /* 保存済みの同期意図から次回アクセスで再試行する */
    }
  }
}
