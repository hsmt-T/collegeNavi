## 説明

`/api` は Hono を使用しているため、開発・修正時には hono-skills と hono-cli を活用します。
アーキテクチャは オニオンアーキテクチャ を使用しAPIを構築します。
データベースは Cloudflare D1 R2　を利用する

- `.env` ファイルを変更しない

## APIの動作確認

- APIの動作確認には、Hono CLI（`@hono/cli`）を優先的に使用すること。
- 原則として、動作確認のためだけに開発サーバーを起動しないこと。
- ルーティングの確認には `hono routes` を使用すること。
- APIのリクエスト・レスポンスの確認には `hono request` を使用すること。
- Hono CLIでは確認できない場合に限り、開発サーバーを起動すること。

### コマンド例

- ルーティング一覧：`pnpm exec hono routes`
- GET：`pnpm exec hono request /api/users`
- POST：`pnpm exec hono request /api/users -X POST -d '{"name":"test"}'`
- トレース：`pnpm exec hono request /api/users --trace`

## CI/CD

- APIはCloudflare Workersの `collegenavi-api` にデプロイする。
- mainへのpush時、`api/**`・`schemas/**`・`.github/workflows/api-ci.yml` の変更を対象に、CI成功後に自動デプロイする。
- mainへのマージは本番反映につながるため、明示的な依頼がある場合に行う。
- Worker名・バインディング・デプロイ条件は、依頼なく変更しない。
- Cloudflare認証情報はGitHub Actions Secretsで管理し、コードやログに出力しない。
- D1マイグレーションは現在のCDに含まれていない。
