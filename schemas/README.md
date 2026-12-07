# Schemas

Zod による共有スキーマを管理する TypeScript パッケージです。
パッケージ名は `@collegenavi/schemas` です。

## CLI

コマンドは `schemas/` で実行します。

```sh
pnpm install --frozen-lockfile
pnpm test
```

依存関係の追加・更新後にロックファイルを更新する場合は `pnpm install` を使用します。

## 構成・利用方針

- `index.ts` をエントリーポイントとして TypeScript ソースを直接参照します。
- `index.ts` からテーブルごとのスキーマと `z.infer` による型を公開します。
- 共通スキーマや推論型はこのディレクトリで定義し、`index.ts` から公開します。
- `api`・`web` から利用する際は、利用側に依存関係やインポートを追加します。
- `private: true` を設定しており、npm への公開と単体ビルドは行いません。

`schemas/**` の変更時は API CI と Web CI の両方が実行されます。

## テーブルスキーマ

参照元：[Notion DB設計](https://app.notion.com/p/405dfe8ca82180c8891afcd0717c7708)（2026-11-12確認）。
ToB（学校側）の7テーブル・42カラムの保存済みレコードを、テーブル名と同名のファイルで定義します。
カラム名はDB定義どおりの snake_case を使用します。

```ts
import { collegeSchema, type College } from '@collegenavi/schemas'

const college: College = collegeSchema.parse(record)
```

| ファイル               | スキーマ                | 型                |
| ---------------------- | ----------------------- | ----------------- |
| colleges.ts            | collegeSchema           | College           |
| college_keywords.ts    | collegeKeywordSchema    | CollegeKeyword    |
| clients.ts             | clientSchema            | Client            |
| client_colleges.ts     | clientCollegeSchema     | ClientCollege     |
| events.ts              | eventSchema             | Event             |
| imgs.ts                | imgSchema               | Img               |
| college_search_sync.ts | collegeSearchSyncSchema | CollegeSearchSync |

INTEGERは整数、TEXTは文字列として検証します。全カラムを必須とし、
`imgs.event_id` と同期管理の `indexed_revision`・`content_hash`・`mutation_id`・`last_error` はNULLを許可します。
同期状態は `pending`・`submitted`・`ready`・`failed`・`deleting` に限定します。

設計中のNULL可否はNotionの現時点の登録に合わせた暫定定義です。
公開状態・日時形式・文字数は以下の暫定案で制限します。IDの採番や初期値の補完は行いません。
`attempt_count` のDB初期値0も、保存済みレコードの検証では補完しません。
共通カラムとして省略されている `created_at` は含めません。ToC（学生側）の5テーブルは今後の実装対象です。

これらは行単位の検証です。外部キー・UNIQUE・複合主キー・画像とイベントの所属一致、
キャンパスごとのキーワード最大3件など、複数行にまたがる制約はDB・APIで保証する必要があります。
認証用テーブルの型には `password_hash` が含まれるため、公開レスポンスにはそのまま使用しないでください。

## 学校向け入力フォーム

`school_forms.ts` では保存済みレコードとは別に、入力用の `schoolFormSchema`・
`schoolStaffFormSchema` と `SchoolForm` 型を公開します。
学校フォームはサーバー管理のID・公開状態・検索更新版を受け取らず、
学校名・所在地・分野・都道府県の必須チェック、HTTP(S)の公式URL、最大3件のキーワードの空白除去・重複チェックを行います。
未入力の公式URLは空文字列を許可します。これらの必須条件は掲載準備用フォームの暫定条件です。
担当者フォームはメール形式・パスワード長・確認値一致を検証します。
認証方式と正式なパスワードポリシーの確定後に、APIと合わせて更新してください。

担当者フォームの `school_name`・`staff_name` は画面の入力値です。学校名は次の編集画面に引き継ぎ、
Webの担当者氏名は現時点ではメモリー内のみで保持します。API登録時には `staff_name` を `clients.name` に保存します。
`clients.college_id` は廃止し、所属を `client_colleges(client_id, college_id)` で管理します。
学校フォームの `event_title`・`event_date` は任意のイベント下書きで、片方のみの入力は拒否します。
既存下書きとの互換性のため未指定時は空文字列を補います。DBの日時列や必須条件を確定するものではありません。

## 制約のたたき台

この節は今回追加した暫定案です。参照元のDB設計で確定した仕様ではありません。
上限値は `constraints.ts` の `schemaLimits`、公開状態は同ファイルの `publicationStatuses` で調整できます。
テーブルとフォームは共通のフィールドスキーマを利用します。

| 対象 | 暫定制約 |
| --- | --- |
| ID・外部キー | 正の安全な整数。nullableな外部キーはNULLを許可 |
| 検索revision・試行回数・画像表示順 | 0以上の安全な整数 |
| 公開状態 | `draft` / `published` / `archived` |
| 学校名 | 必須、100文字以内 |
| イベント名 | 必須、200文字以内 |
| 担当者氏名 | 必須、100文字以内 |
| 所在地・分野 | 必須、所在地300文字・分野100文字以内 |
| 学校紹介・イベント説明 | 2,000文字以内、空文字を許可 |
| 学校の特色 | 5,000文字以内、空文字を許可 |
| 都道府県 | 文字列の `01` ～ `47` |
| 公式URL | HTTP(S)、2,048文字以内、空文字を許可 |
| キーワード | 1件15文字以内。フォームは最大3件、前後空白除去後の完全一致で重複拒否 |
| メール | メール形式、254文字以内。前後空白を除去し、大文字小文字は維持 |
| パスワード | 8～128文字、空白だけは拒否、確認入力と完全一致。前後空白は維持 |
| パスワードハッシュ | 必須、1,024文字以内。ハッシュ方式は未固定 |
| イベント日時 | タイムゾーン付きISO 8601（`Z` / `+09:00`など）。終了は開始より後 |
| 画像キー | 必須、1,024文字以内。R2オブジェクトキーとして扱い、URL形式に固定しない |
| 画像代替テキスト | 300文字以内、空文字を許可 |
| インデックスバージョン | 必須、100文字以内 |
| コンテンツハッシュ・更新処理ID | NULLまたは1～256文字、方式は未固定 |
| 同期エラー | NULLまたは1～2,000文字 |
| 同期更新日時 | タイムゾーン付きISO 8601 |

文字数はJavaScriptのUTF-16長です。パスワード以外のテキストは前後空白を除去します。
既存データやsessionStorageの下書きも、新しい制約に合わなければ検証に失敗します。
特に公開状態の既存値、日時の保存形式は、API・DBを実装する際に合わせてください。

公開時の必須項目、公開状態の遷移、検索同期の状態遷移・revision間の整合性、
メールの一意性、画像の実体や所属確認は、今回の単一レコード検証の対象外です。
学校の初期DB制約・マイグレーション・APIの保存処理は `api/` に実装しています。本番DBには未適用です。

## 学校向けAPIスキーマ

`school_api.ts` に登録・ログインの入力、担当者の公開レスポンス、学校情報の部分更新と関連情報取得のスキーマを定義します。
`publicClientSchema` はハッシュを除外します。登録／ログインAPIではメールを小文字化して保存・検索します。
パスワードの上限は今回ユーザー指定の128文字を維持します。
`collegeDraftSchema` は初回登録・入力途中を扱うため所在地・分野・都道府県の空文字を許可します。
`collegePatchSchema` は更新項目1つ以上を要求し、未知のキー・公開状態・IDなどは拒否します。
`collegeSchema` とWebの掲載準備フォームは引き続き所在地・分野・都道府県の入力を要求します。

`pnpm test` はNode.js 24の標準テスト機能とTypeScript実行機能を使います。
文字数境界、ID・都道府県・URL、キーワード重複、イベント日時の順序、
パスワード、NULLを許可する項目を確認します。
