import type { Img, ImagePatch } from '@collegenavi/schemas'

export interface ImageInput {
  alt: string
  sort_order: number
  event_id?: number
}

export interface MediaRepository {
  authorize(
    clientId: number,
    collegeId?: number,
    eventId?: number,
  ): Promise<number>
  patch(
    clientId: number,
    collegeId: number | undefined,
    imageId: number,
    patch: ImagePatch,
  ): Promise<Img>
  remove(
    clientId: number,
    collegeId: number | undefined,
    imageId: number,
  ): Promise<void>
  stage(key: string): Promise<void>
  create(
    clientId: number,
    collegeId: number,
    key: string,
    input: ImageInput,
  ): Promise<Img>
  find(imageId: number, clientId?: number, collegeId?: number): Promise<Img>
  abandon(key: string): Promise<void>
  pending(): Promise<string[]>
  complete(key: string): Promise<void>
}

export interface ImageStorage {
  put(key: string, bytes: ArrayBuffer, contentType: string): Promise<void>
  get(
    key: string,
  ): Promise<{ body: ReadableStream; contentType: string } | null>
  delete(key: string): Promise<void>
}
