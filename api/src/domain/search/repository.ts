export interface SearchTask {
  collegeId: number
  revision: number
  keywords: string[]
  prefecture: string
  published: boolean
  schoolStatus: string
  status: string
  updatedAt: string
}
export interface SearchRepository {
  tasks(clientId: number): Promise<SearchTask[]>
  remember(task: SearchTask, id: string): Promise<void>
  obsolete(task: SearchTask, keepId?: string): Promise<string[]>
  mark(
    task: SearchTask,
    status: 'ready' | 'submitted' | 'deleting' | 'failed',
    mutationId?: string,
    indexed?: boolean,
  ): Promise<void>
}
export interface SearchIndex {
  exists(id: string, revision: number): Promise<boolean>
  upsert(task: SearchTask, id: string): Promise<string>
  remove(ids: string[]): Promise<boolean>
}
