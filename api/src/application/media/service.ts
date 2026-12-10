import type { ImagePatch } from '@collegenavi/schemas'
import type {
  ImageInput,
  ImageStorage,
  MediaRepository,
} from '../../domain/media/repository'
import { AppError } from '../../domain/errors'

export class MediaService {
  constructor(
    private readonly repository: MediaRepository,
    private readonly storage: ImageStorage,
  ) {}
  async upload(
    clientId: number,
    collegeId: number | undefined,
    file: File,
    input: ImageInput,
  ) {
    const selected = await this.repository.authorize(
      clientId,
      collegeId,
      input.event_id,
    )
    if (!file.size || file.size > 5 * 1024 * 1024)
      throw new AppError(
        400,
        'INVALID_IMAGE',
        '画像は1バイト以上5MiB以下にしてください。',
      )
    const bytes = await file.arrayBuffer()
    const data = new Uint8Array(bytes)
    const matches = (offset: number, signature: number[]) =>
      signature.every((byte, i) => data[offset + i] === byte)
    const extension =
      file.type === 'image/jpeg' && matches(0, [255, 216, 255])
        ? 'jpg'
        : file.type === 'image/png' &&
            matches(0, [137, 80, 78, 71, 13, 10, 26, 10])
          ? 'png'
          : file.type === 'image/webp' &&
              matches(0, [82, 73, 70, 70]) &&
              matches(8, [87, 69, 66, 80])
            ? 'webp'
            : null
    if (!extension)
      throw new AppError(
        400,
        'INVALID_IMAGE',
        'JPEG・PNG・WebPの形式と内容を確認してください。',
      )
    const key = `colleges/${selected}/${crypto.randomUUID()}.${extension}`
    // PUT自体が失敗・タイムアウトした場合も、削除意図はDBに残る。
    await this.repository.stage(key)
    try {
      await this.storage.put(key, bytes, file.type)
      return await this.repository.create(clientId, selected, key, input)
    } catch (error) {
      // DBのコミット結果が不明な場合、参照中の画像を削除しない。
      try {
        await this.repository.abandon(key)
        await this.cleanup()
      } catch {
        /* 永続化済みの意図から再試行する */
      }
      throw error
    }
  }
  patch(
    clientId: number,
    collegeId: number | undefined,
    imageId: number,
    patch: ImagePatch,
  ) {
    return this.repository.patch(clientId, collegeId, imageId, patch)
  }
  async remove(
    clientId: number,
    collegeId: number | undefined,
    imageId: number,
  ) {
    await this.repository.remove(clientId, collegeId, imageId)
    await this.cleanup()
  }
  async read(imageId: number, clientId?: number, collegeId?: number) {
    const image = await this.repository.find(imageId, clientId, collegeId)
    const object = await this.storage.get(image.key)
    if (!object)
      throw new AppError(404, 'IMAGE_NOT_FOUND', '画像がありません。')
    return object
  }
  async cleanup() {
    try {
      for (const key of await this.repository.pending()) {
        try {
          await this.storage.delete(key)
          await this.repository.complete(key)
        } catch {
          /* 次回のアクセスで再試行する */
        }
      }
    } catch {
      /* DB障害でも本来のリクエストには影響させない */
    }
  }
}
