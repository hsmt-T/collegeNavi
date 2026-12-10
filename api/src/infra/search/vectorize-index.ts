import type { SearchIndex, SearchTask } from '../../domain/search/repository'

export class VectorizeSearchIndex implements SearchIndex {
  constructor(
    private readonly ai: Ai,
    private readonly index: VectorizeIndex | Vectorize,
  ) {}
  async exists(id: string, revision: number) {
    const vectors = await this.index.getByIds([id])
    return vectors.some(
      (vector) =>
        vector.metadata?.search_revision === revision &&
        vector.metadata?.index_version === 'keywords-v1',
    )
  }
  async upsert(task: SearchTask, id: string) {
    // 日本語を扱えるモデルを固定し、既存インデックスの次元不一致を検出する。
    const info = await this.index.describe()
    const dimensions =
      'dimensions' in info
        ? info.dimensions
        : 'dimensions' in info.config
          ? info.config.dimensions
          : 0
    if (dimensions !== 1024) throw new Error('Search index dimension mismatch')
    const result = await this.ai.run('@cf/baai/bge-m3', {
      text: [task.keywords.join('\n')],
    })
    const values = 'data' in result ? result.data?.[0] : undefined
    if (
      !values ||
      values.length !== 1024 ||
      values.some((value) => !Number.isFinite(value))
    )
      throw new Error('Invalid embedding')
    const mutation = await this.index.upsert([
      {
        id,
        values,
        metadata: {
          college_id: task.collegeId,
          search_revision: task.revision,
          prefecture_code: task.prefecture,
          index_version: 'keywords-v1',
        },
      },
    ])
    return 'mutationId' in mutation ? mutation.mutationId : 'legacy-synchronous'
  }
  async remove(ids: string[]) {
    if (!ids.length) return true
    await this.index.deleteByIds(ids)
    return (await this.index.getByIds(ids)).length === 0
  }
}
