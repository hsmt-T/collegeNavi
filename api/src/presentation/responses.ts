import { apiErrorSchema } from '@collegenavi/schemas'

export const errors = {
  400: {
    description: '入力エラー',
    content: { 'application/json': { schema: apiErrorSchema } },
  },
  401: {
    description: '認証エラー',
    content: { 'application/json': { schema: apiErrorSchema } },
  },
  403: {
    description: '所属していません',
    content: { 'application/json': { schema: apiErrorSchema } },
  },
  404: {
    description: '学校がありません',
    content: { 'application/json': { schema: apiErrorSchema } },
  },
  409: {
    description: 'メール重複・学校選択必須・下書き以外',
    content: { 'application/json': { schema: apiErrorSchema } },
  },
  413: {
    description: 'リクエストサイズ超過',
    content: { 'application/json': { schema: apiErrorSchema } },
  },
  500: {
    description: '内部エラー',
    content: { 'application/json': { schema: apiErrorSchema } },
  },
  503: {
    description: '認証設定未完了',
    content: { 'application/json': { schema: apiErrorSchema } },
  },
}
export const security = [{ bearerAuth: [] }]
