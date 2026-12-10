import type { ImageStorage } from '../../domain/media/repository'

export class R2ImageStorage implements ImageStorage {
  constructor(private readonly bucket: R2Bucket) {}
  async put(key: string, bytes: ArrayBuffer, contentType: string) {
    const result = await this.bucket.put(key, bytes, {
      httpMetadata: { contentType },
    })
    if (!result) throw new Error('Image write failed')
  }
  async get(key: string) {
    const object = await this.bucket.get(key)
    return object
      ? {
          body: object.body,
          contentType:
            object.httpMetadata?.contentType ?? 'application/octet-stream',
        }
      : null
  }
  delete(key: string) {
    return this.bucket.delete(key)
  }
}
