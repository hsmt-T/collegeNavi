import { join } from 'node:path'
import { readFileSync, readdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

export class TestD1 {
  constructor(migrations = new URL('../migrations/', import.meta.url)) {
    this.sqlite = new DatabaseSync(':memory:')
    this.sqlite.exec('PRAGMA foreign_keys = ON')
    for (const file of readdirSync(migrations)
      .filter((file) => file.endsWith('.sql'))
      .sort())
      this.sqlite.exec(
        readFileSync(
          typeof migrations === 'string'
            ? join(migrations, file)
            : new URL(file, migrations),
          'utf8',
        ),
      )
  }
  withSession() {
    return this
  }
  prepare(sql) {
    const db = this.sqlite
    let values = []
    const execute = () => {
      const statement = db.prepare(sql)
      const results = statement.columns().length ? statement.all(...values) : []
      let changes = 0
      if (!statement.columns().length)
        changes = Number(statement.run(...values).changes)
      else if (/^\s*(INSERT|UPDATE|DELETE)/i.test(sql))
        changes = Number(db.prepare('SELECT changes() AS n').get().n)
      return { success: true, results, meta: { changes } }
    }
    return {
      bind(...args) {
        values = args
        return this
      },
      execute,
      async first() {
        return execute().results[0] ?? null
      },
      async all() {
        return execute()
      },
      async run() {
        return execute()
      },
    }
  }
  async batch(statements) {
    this.sqlite.exec('BEGIN')
    try {
      const results = statements.map((statement) => statement.execute())
      this.sqlite.exec('COMMIT')
      return results
    } catch (error) {
      this.sqlite.exec('ROLLBACK')
      throw error
    }
  }
}

export class TestR2 {
  objects = new Map()
  failPut = false
  failDelete = false
  async put(key, bytes, options) {
    if (this.failPut) throw new Error('put failure')
    this.objects.set(key, { bytes, options })
    return { key }
  }
  async get(key) {
    const value = this.objects.get(key)
    return value
      ? {
          body: new Blob([value.bytes]).stream(),
          httpMetadata: value.options.httpMetadata,
        }
      : null
  }
  async delete(key) {
    if (this.failDelete) throw new Error('delete failure')
    this.objects.delete(key)
  }
}

export class TestSearch {
  vectors = new Map()
  fail = false
  defer = false
  pending = []
  aiCalls = 0
  async run() {
    this.aiCalls++
    if (this.fail) throw new Error('AI failure')
    return { data: [Array(1024).fill(0.1)] }
  }
  async describe() {
    return { dimensions: 1024 }
  }
  async getByIds(ids) {
    if (this.fail) throw new Error('search failure')
    return ids.flatMap((id) =>
      this.vectors.has(id) ? [this.vectors.get(id)] : [],
    )
  }
  async upsert(vectors) {
    if (this.fail) throw new Error('upsert failure')
    const apply = () => {
      for (const vector of vectors) this.vectors.set(vector.id, vector)
    }
    if (this.defer) this.pending.push(apply)
    else apply()
    return { mutationId: 'test-mutation' }
  }
  async deleteByIds(ids) {
    if (this.fail) throw new Error('delete failure')
    const apply = () => {
      for (const id of ids) this.vectors.delete(id)
    }
    if (this.defer) this.pending.push(apply)
    else apply()
    return { mutationId: 'test-delete' }
  }
  flush() {
    for (const apply of this.pending.splice(0)) apply()
  }
}
