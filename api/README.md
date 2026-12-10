# API

Hono と TypeScript で実装する Cloudflare Workers の API です。
コマンドは `api/` で実行します。

## セットアップ・起動

```sh
pnpm install --frozen-lockfile
pnpm cf-typegen
pnpm dev
```

エントリーポイントは `src/index.ts`、Workers の設定は `wrangler.jsonc` です。

## CLI

| コマンド                                            | 用途                                                   |
| --------------------------------------------------- | ------------------------------------------------------ |
| `pnpm dev`                                          | Wrangler の開発サーバーを起動                          |
| `pnpm lint`                                         | ESLint で検査（警告もエラーとして扱う）                |
| `pnpm lint:fix`                                     | ESLint で自動修正                                      |
| `pnpm format`                                       | Prettier で整形                                        |
| `pnpm format:check`                                 | Prettier で整形をチェック                              |
| `pnpm cf-typegen`                                   | Workers の設定から `CloudflareBindings` などの型を生成 |
| `pnpm exec wrangler deploy --dry-run --outdir dist` | Worker をビルドして `dist/` に出力                     |
| `pnpm deploy`                                       | Cloudflare Workers にデプロイ                          |

デプロイには Cloudflare の認証と対象アカウントの権限が必要です。
生成ファイル `worker-configuration.d.ts` は Git 管理対象外です。初回セットアップ時、Bindings・`compatibility_date`・互換性フラグの変更時、Wrangler 更新時に `pnpm cf-typegen` を実行してください。

```ts
const app = new Hono<{ Bindings: CloudflareBindings }>()
```

## API ドキュメント

`pnpm dev` で起動後、以下のURLを開きます。本番でも同じパスで公開されます。

| パス            | 内容                                                      |
| --------------- | --------------------------------------------------------- |
| `/docs`         | Swagger UI。API仕様の閲覧とTry it outによるリクエスト実行 |
| `/openapi.json` | OpenAPI 3.1のJSON定義                                     |

既存の `GET /health/db` は通常のHonoルートのままとし、OpenAPI定義には含めません。
担当者認証・学校情報の取得／保存の6本の業務APIを登録しています。
Swagger UIは同じオリジンのAPIへリクエストします。UIのJS・CSSは外部CDNから読み込みます。

APIの追加時は `@hono/zod-openapi` の `createRoute` と `app.openapi` でルートを登録し、
入力・応答スキーマは `/schemas` のZod 4スキーマを共有してください。
ルート定義からOpenAPIを生成するため、別のJSON仕様を手作業で管理する必要はありません。

## 担当者認証・学校情報API

オニオンアーキテクチャの各層を `auth` と `college` に分割します。
`domain/{auth,college}/repository.ts` に永続化のインターフェース、`application/{auth,college}/service.ts` にユースケース、
`infra/d1/{auth,college}-repository.ts` にSQL、`presentation/{auth,college}/` にルート・ミドルウェアを配置します。
認証側の暗号処理のインターフェースは `domain/auth/password-hasher.ts`・`token-service.ts`、そのJWT・ハッシュ実装は `infra/auth/`、エラー型とHTTPエラー仕様は共通部分として保持します。

| メソッド | パス             | 内容                                   |
| -------- | ---------------- | -------------------------------------- |
| POST     | `/auth/register` | 担当者・学校下書き・所属の一括登録     |
| POST     | `/auth/login`    | JWTとD1セッションの発行                |
| POST     | `/auth/logout`   | 現在のJWTセッションの削除（204）       |
| GET      | `/me`            | 担当者と所属キャンパス一覧             |
| GET      | `/me/college`    | 学校・キーワード・画像・イベントの取得 |
| PATCH    | `/me/college`    | 学校下書きの部分更新                   |

登録は `school_name`・`staff_name`・`email`・`password`・`password_confirmation` を受け取ります。
担当者氏名は `clients.name`、所属は `client_colleges` に保存します。メールは小文字化して保存し、DBのUNIQUEでも重複を防ぎます。
登録時には学校名以外が空の `draft` を作成します。登録成功ではログインせず、別途 `/auth/login` を呼びます。

ログインは `email`・`password` を受け取り、`access_token`・`token_type: Bearer`・`expires_in: 3600` を返します。
以降は `Authorization: Bearer <access_token>` を指定します。Cookie認証・リフレッシュトークンは使用せず、期限切れ時は再ログインします。
JWTはHS256固定で署名し、issuer・audience・有効期限・担当者ID・jtiと、D1のセッションを毎回確認します。
ログアウトはそのJWTだけを失効させ、別端末のログインは維持します。期限切れセッションは次のログイン時に削除します。
認証レスポンスと学校情報は `Cache-Control: no-store`、担当者の応答は `password_hash` を含まない明示的なフィールド一覧です。

パスワードは8～128文字の入力を改変せず、ランダムな16バイトのソルト付きscryptで保存します。
`@noble/hashes` の `scryptAsync` を使い、N=16384・r=8・p=5・出力32バイトです。
この設定は [OWASPのscrypt設定候補](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) に基づきます。
暗号処理はCPUを使用するため、本番WorkersのCPU制限は実測に合わせて設定してください。

所属が1件なら `/me/college` の対象は自動で決定します。複数なら `?college_id=123` が必要です（省略時409）。
所属のないIDは403、所属0件でID省略なら404です。担当者IDや所属はリクエスト本文から受け取りません。

PATCHでは `name`・`location`・`field`・`site`・`description`・`features`・`prefecture_code`・`keywords` のうち1項目以上を指定します。
省略項目は維持し、`keywords` を指定すると配列全体を置き換えます。空配列は全件削除です。
学校名は必須、その他の学校項目は入力途中の空欄を許可します。公開状態・ID・revisionなど未知のキーや、イベント入力は拒否します。
`draft` のみ編集でき、公開中・アーカイブ済みは409です。イベント更新・写真アップロード・公開処理は別APIとして今後実装します。
成功時はGETと同じ `{ college, keywords, images, events }` を返します。

キーワードは前後空白を除去して最大3件・各15文字・重複なしで検証します。
学校情報とキーワードはD1 batchで一括更新し、DB側でも重複・4件目・学校変更による上限超過を拒否します。
キーワードの内容・順序または都道府県が変わった場合だけsearch_revisionを進め、同期要求を同じトランザクションでpendingにします。
同期の実行ワーカーは今回の対象外です。`index_version: keywords-v1` はキーワード連結形式の仮の世代名です。

エラー形式は `{ "error": { "code": "...", "message": "..." } }` です。
入力不正は400、認証失敗は401、所属違反は403、対象なしは404、メール重複などは409、本文64KB超過は413、認証設定不足は503です。

## DBとJWTの初期設定

`migrations/0001_school_auth.sql` は空のD1向けの初期DDLです。7つの学校関連テーブルと `auth_sessions` を作成します。
ローカルの空DBに適用する例：

```sh
pnpm exec wrangler d1 migrations apply D1 --local
pnpm cf-typegen
```

既存テーブルがあるDBに初期DDLをそのまま適用しないでください。
旧 `clients.college_id` がある場合は、既存のID・メール・ハッシュを維持して所属を `client_colleges` に移し、担当者氏名を補完する別の移行が必要です。
本番D1へのマイグレーションは自動デプロイに含めず、実DBの定義・既存データを確認してから別途適用します。

JWT署名鍵は暗号学的乱数から生成した32バイト以上の値を `JWT_SECRET` として設定します。
本番はCloudflareのSecretに登録し、値をコード・wrangler.jsoncへ書かないでください。

```sh
pnpm exec wrangler secret put JWT_SECRET
```

ローカルではGit管理外の `.env` に `JWT_SECRET` を設定してください。
既存の `.env` がある場合は上書きせず、テンプレートを参照して不足する設定だけ追記してください。
`.env` がない場合のみ `.env.template` をコピーして使えます。

```sh
cp -n .env.template .env
```

署名鍵の生成例はテンプレート内に記載しています。`JWT_SECRET` は空欄なので、使用前に生成した値を設定してください。
`.dev.vars` がある場合はそちらが優先され、`.env` は読み込まれません。設定ファイルはどちらかに統一してください。
`wrangler.jsonc` の `secrets.required` から型生成します。Secretがない／短すぎる場合、JWT発行・検証は503になります。
設定方法は [Cloudflare Secrets](https://developers.cloudflare.com/workers/configuration/secrets/) を参照してください。

## テスト

```sh
pnpm test
pnpm lint
pnpm format:check
pnpm exec tsc --noEmit
```

Node.js 24のSQLiteでマイグレーションとD1 repositoryを実行し、Honoの `app.request()` で登録からログアウトまで検証します。
署名・有効期限・必須claim・セッション失効、他校へのアクセス、複数所属、入力制約、更新失敗時のロールバック、OpenAPIを確認します。
本番D1/R2はテストから呼びません。実際のD1／Workers環境での本番疎通は別途実施します。

## Hono CLI

`@hono/cli` を開発依存として導入しています。
ルート確認やリクエスト検証に使用します。

```sh
pnpm exec hono --help
pnpm exec hono routes
pnpm exec hono request /
```

## コード規約・CI

ESLint の TypeScript 向け推奨ルールを使用します。
Prettier はシングルクォート・セミコロンなし・LF 改行で整形します。
生成物・ロックファイル・環境変数ファイルなどは整形対象から除外しています。

API CI では `pnpm cf-typegen` で型を生成してから、`pnpm exec tsc --noEmit`、`pnpm lint`、`pnpm format:check`、Wrangler の dry-run ビルドを実行します。

## API の自動デプロイ

`.github/workflows/api-ci.yml` は、`main` への push（PR のマージを含む）時に、
CI の全チェックが成功した後で API を Cloudflare Workers にデプロイします。
対象の変更は `api/**`、`schemas/**`、このワークフローです。
PR・その他のブランチへの push・手動実行では検証のみ行います。
main の実行は新しい push でキャンセルせず、デプロイ途中の中断を避けます。

GitHub リポジトリの **Settings → Secrets and variables → Actions → Secrets** に、以下を登録してください。

| Secret                  | 内容                                            |
| ----------------------- | ----------------------------------------------- |
| `CLOUDFLARE_API_TOKEN`  | 対象アカウントに限定したデプロイ用 API トークン |
| `CLOUDFLARE_ACCOUNT_ID` | デプロイ先の Cloudflare アカウント ID           |

トークンは Cloudflare の「Edit Cloudflare Workers」テンプレートを基に作成し、
`wrangler.jsonc` の D1・R2・Vectorize・AI のバインディングに必要な権限も確認してください。
対象アカウントに設定済みの各リソースが必要です。
Secret が未設定の場合、デプロイは設定名を表示して失敗します。値はログに出しません。

デプロイ先・バインディングは `api/wrangler.jsonc`、コマンドは `pnpm run deploy` を使います。
Web のデプロイや D1 のマイグレーションはこのワークフローに含めません。

参照: [Cloudflare の GitHub Actions 設定](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/)

## AI 開発スキル

このディレクトリの実装・修正・レビューでは **hono-skills** を使用します。
Hono のルーティング、ミドルウェア、バリデーションなどはスキルの指針に従い、
動作確認には Hono CLI を使用します。

## 画像APIと整合性

`POST /me/college/images` は multipart/form-data の `file`（JPEG/PNG/WebP、1バイト〜5MiB）、`alt`（任意・300文字）、`sort_order`（任意・0以上）、`event_id`（任意・所属学校のイベント）を受け取ります。複数所属時は `?college_id=` を指定します。MIMEとファイル先頭のシグネチャを照合します。画像デコーダーによる完全な破損検査は行いません。

レスポンスと `GET /me/college` の images に相対URL `url` と `preview_url` を含めます。同じAPI originを基準に解決してください。R2バケットは非公開で運用し、直接公開URLを設定しないでください。`GET /me/college/images/:imageId` はBearer認証・所属確認が必要です。`GET /images/:imageId` は学校が公開中、イベント画像ならイベントも公開中の場合だけ配信します。いずれも no-store と nosniff を付与し、非公開化後の配信を防ぎます。

事前に `0002_image_cleanup.sql` を適用します。R2 PUT前に削除意図をD1へ記録し、成功時は画像作成と意図削除を同一トランザクションで確定します。失敗時の補償削除にも失敗した場合、意図を残します。処理中断時の意図は1時間後に回収対象になります。参照中のキーは削除対象から除外します。学校情報の取得・更新、認証済み画像操作時に最大20件ずつ削除を再試行します。アクセスがない間も意図は保持され、次回アクセス時に再開します。DBのコミット結果が不明でも参照中のR2実体を削除しません。自動デプロイはD1マイグレーションを実行しません。

`PATCH /me/college/images/:imageId` はJSONの `alt`・`sort_order` の一方または両方を更新します。空の更新、所有キー・所属・イベントの変更は拒否します。同順位の画像はID順で返します。他校の画像・存在しない画像は404です。

`DELETE /me/college/images/:imageId` は画像レコードを削除し204を返します。DBトリガーが同一トランザクションでR2削除予約を作成し、直後にR2削除を試みます。R2障害中も画像の配信・プレビューは即座に404になり、実体は永続予約から再試行します。DB削除失敗時は画像も削除予約も変更されません。削除済み・他校の画像は404です。

## イベントAPI

`POST /me/college/events` は `title`（必須）、`description`（任意）、`publication_status`（draft/published/archived、既定draft）を受け取ります。日時は `event_date`（YYYY-MM-DD）か、タイムゾーン付きの `starts_at` と `ends_at` の組を指定します。混在は拒否します。開催日のみの入力は日本時間の当日00:00から翌日00:00までとし、終了は排他的です。保存値はUTCのISO 8601に正規化します。終了は開始より後でなければなりません。現在の画面の `event_title` はAPIの `title`、`event_date` は同名の入力に対応します。学校が非公開の間もイベント自体の公開状態は保存でき、実際の公開は学校とイベントの両方が公開中の場合だけです。イベント一覧は `GET /me/college` の events に含めます。

`PATCH /me/college/events/:eventId` はイベント入力の一部を更新します。日時の片方だけを変える場合も保存済みのもう片方と組み合わせ、終了が開始より後になることを検証します。`event_date` は開始・終了をまとめて変更します。同時更新で検証対象が変わった場合は409を返すので再取得してください。他校・存在しないイベントは404です。

`DELETE /me/college/events/:eventId` は所属イベントを削除し204を返します。関連画像レコードは外部キーのCASCADEで削除し、R2削除予約も同じトランザクションで作成します。学校の画像・他イベントの画像には影響しません。R2障害時の再試行は画像削除APIと同じです。関連画像のDB削除が失敗すればイベント削除も全体を巻き戻します。

## 公開・契約・検索同期

`PUT /me/college/publication` はJSON `{ "publication_status": "published" }` または `{ "publication_status": "draft" }` を受け取り、変更後の学校情報を返します。複数所属時は `?college_id=` を指定します。公開には学校名・所在地・分野・都道府県と有効契約を必須とし、不足は409です。非公開への切り替えには契約不要です。同じ状態へのPUTはrevisionを増やしません。学校を非公開にしてもイベント自体の状態は維持します。再公開時には、公開状態のイベントも再び公開対象になります。

`0003_college_publication.sql` を事前適用してください。`college_contracts` は運営管理用で、学校担当者APIでは書き換えられません。`status = active` かつ `starts_at <= 現在 < ends_at` の契約が1件以上ある学校だけを公開します。契約期間はタイムゾーン付き日時で登録してください。契約失効・取消後は学校の保存済み公開状態にかかわらず公開画像を配信しません。担当者のプレビューは利用できます。契約管理画面・決済連携は今回のAPIには含めません。

学校情報・公開状態と `college_search_sync` の更新は同一D1トランザクションです。学校の取得・更新・公開処理後に、所属する学校の同期を最大5校ずつ内部処理します。AI/Vectorize障害で学校の保存・公開は巻き戻さず、同期をfailedとして残して次回アクセスで再試行します。外部サービスは本番検証していません。テストではSQLiteとR2/AI/Vectorizeのテスト実装を使用します。

検索対象は公開中かつ有効契約があり、キーワードを持つ学校です。キーワードを `@cf/baai/bge-m3` で埋め込み、都道府県をメタデータに保存します。既存 `college-embeddings` の次元が **1024** であることを運営側で確認してください。次元不一致は同期をfailedとし、インデックス自体やバインディングを変更しません。モデルの仕様は [Workers AI bge-m3](https://developers.cloudflare.com/workers-ai/models/bge-m3/) を参照してください。

Vectorizeの受付をsubmitted、読取による反映確認後をreadyとして区別します（[Vectorize API](https://developers.cloudflare.com/vectorize/reference/client-api/)）。非公開・契約失効・キーワードなしの場合は古いベクトルを削除します。ベクトルIDには `学校ID:revision` を用い、古い処理が新しいrevisionを上書きしないようにします。送信キーの台帳は、処理中断・遅延upsert後も再削除できるよう保持します。外部検索は結果取得後に必ずD1の現在の公開状態・契約・revisionと照合してください。Vectorize単独の結果は非公開判定に使用できません。公開検索エンドポイント自体は今回追加しません。

再試行は認証済み学校APIへの次回アクセスで行います。failedの再送間隔は30秒以上、submittedの再送は60秒以上です。アクセスがない間の定期実行は設定していません。契約失効時の配信停止は検索同期の実行を待たず判定します。CDはD1マイグレーションを適用しないため、0002・0003の適用を各PRのマージより先に行ってください。

### Hono CLIによる7本の確認

`pnpm test:cli` はテスト専用のSQLiteとR2/AI/Vectorize実装を注入し、正規のルーティング・認証・バリデーションを経由して、7本のAPIと配信・不正入力の計18リクエストを `hono batch --no-bindings` で確認します。本番サービスや開発サーバーは使用しません。アップロードのCLIケースはシグネチャ検証用の最小WebPバイト列を使用し、通常のAPIテストはPNGファイルでも確認します。生成するJWTとJSONLはテスト専用で、JSONLはGit管理対象外です。
