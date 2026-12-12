# Directus → PocketBase (`pocket-cms`) Migration Plan

This document outlines the complete plan to migrate the logic, data model, API surface, automation engine, and Studio/Admin UI from [`../directus`](../directus) into `pocket-cms` using **PocketBase** (`^0.26.6`), **PocketPages EJS** (`>=0.22.3`) as the backend (SSR + file-based API routes via `<script server>`), and **Vue.js 3** (with Tailwind CSS and DaisyUI) as the frontend.

---

## 1. Current State & Architectural Mapping

### Source (`../directus`)
A pnpm TypeScript monorepo organized into:
- `api/src/`: Express.js + Knex.js backend (`controllers/`, `services/`, `database/`, `middleware/`, `auth/`, `operations/`, `websocket/`, `extensions/`, `ai/`, `storage/`, `schedules/`).
- `app/src/`: Vue 3 + Pinia + Vite Studio SPA (`modules/`, `views/`, `routes/`, `components/`, `composables/`, `stores/`, `interfaces/`, `displays/`, `layouts/`, `panels/`, `operations/`, `themes/`, `lang/`).
- `sdk/src/`: Composable TypeScript client (`rest`, `graphql`, `realtime`, `auth`, `schema`).
- `packages/*`: 35+ shared packages (`types`, `utils`, `schema`, `schema-builder`, `errors`, `validation`, `storage*`, `extensions*`, `system-data`, `visual-editing`, `ai`, etc.).

### Target (`pocket-cms`)
Currently a PocketBase + PocketPages application (bootstrapped from `pocket-blog`) with:
- `pb_migrations/`: PocketBase JS schema migrations.
- `pb_hooks/main.pb.js`: PocketBase Goja JSVM hooks, middleware (`routerUse`), and custom routes (`routerAdd`).
- `pb_hooks/pages/`: PocketPages SSR/EJS routes, `+middleware.js`, `+config.js`, `api/`, and `utils/`.
- `pb_public/js/`: Client-side Vue 3 + Vue Router app (`api.js`, `composables.js`, `components.js`, `app.js`) pre-compiled by `scripts/build-js.mjs` (`@vue/compiler-dom` + `esbuild` → `app.bundle.min.js`).
- `tests/`: `node --test tests/*.test.js`.

### High-Level Component Mapping

| Directus Layer | PocketBase / `pocket-cms` Equivalent | Migration Strategy |
| :--- | :--- | :--- |
| Express.js (`api/src/app.ts`, `controllers/`) | **PocketPages EJS** (`pb_hooks/pages/api/cms/**` + `<script server>`) + PocketBase `/api/*` | Use PocketPages file-based EJS/JS route handlers as the CMS backend; keep `main.pb.js` for `onRecord*` hooks, `cronAdd`, and `routerUse`. |
| Knex.js + AST (`database/get-ast-from-query`, `run-ast`) | PocketBase `$app.db()`, `$app.findRecordsByFilter`, `pb_migrations/` | Replace Knex AST with PB query builder & SQLite migrations. |
| `services/` (Business Logic) | `pb_hooks/lib/cms/*.js` + `pb_hooks/pages/utils/*.js` | Pure Goja-safe CommonJS modules invoked by PocketPages EJS `<script server>` handlers. |
| `auth/drivers/*` + `sessions` | PocketBase Auth Collections + OAuth2 + MFA/OTP | Replace `local`, `oauth2`, `openid` with PB native auth; evaluate Go extensions/sidecar for `ldap`/`saml`. |
| `permissions/` + `policies` + `access` | PB Collection API Rules + custom `cms_policies` / `cms_permissions` | Map Directus role/policy/access/field-level permissions to PB rules + PocketPages backend enforcement. |
| `flows.ts` + `operations/*` | `pb_hooks/main.pb.js` (`onRecord*`, `cronAdd`) + `pb_hooks/lib/cms/flows.js` | Lightweight Flow/Operation engine backed by `cms_flows` & `cms_operations`, triggered by PB hooks, cron, or PocketPages webhook EJS endpoints. |
| `websocket/` | PocketBase SSE Realtime (`/api/realtime`) | Replace WebSocket subscriptions with PB SSE; add custom presence/collab channel only if needed. |
| `storage/` & `storage-driver-*` | PocketBase File Storage (Local & S3) + `?thumb=` | Use PB built-in file fields & S3 config; port `cms_files`/`cms_folders` metadata wrapper. |
| `app/src/` (Vue 3 + Pinia) | **Vue.js 3** frontend (`pb_public/admin/`, `pb_public/js/`) hydrated by PocketPages EJS | PocketPages EJS (`pb_hooks/pages/admin/*.ejs`) renders shell + initial JSON data; Vue.js 3 drives the interactive Studio/Admin SPA. |
| `sdk/src/` | `pocketbase` JS SDK + thin Directus-compatible wrapper | Wrap `pocketbase` SDK in `pb_public/js/api.js` (or `sdk/`) for CMS-specific endpoints. |

> **Important Runtime Constraint:** PocketBase `pb_hooks` runs inside the **Goja** JS VM (no Node.js `fs`, `net`, `child_process`, or native npm addons). Any Directus feature requiring Node/native libraries (e.g., `sharp` image transforms beyond PB thumbs, `ldapts`, `samlify`, `isolated-vm`, `graphql-js`, Redis) must be either mapped to PocketBase built-ins, implemented in Go (custom PocketBase binary), or offloaded to an external worker/sidecar.

---

## 2. Phase 1 — Foundation, Tooling & Shared Types

- [x] **1.1 Clean Up & Rebrand `pocket-cms`**
  - Updated `pocket-cms/package.json` (`name: "pocket-cms"`, `check` script covering all CMS hooks, migrations, and admin JS, plus `cms:import` CLI script) and `AGENTS.md` to document PocketPages EJS backend + Vue.js 3 frontend + port 8090.
- [x] **1.2 Frontend Build & Hydration Pipeline**
  - Kept `scripts/build-js.mjs` working for existing blog routes while serving the Vue.js 3 Admin Panel (`pb_public/admin/admin.js` + `cms-sdk.js`) hydrated via PocketPages EJS `<script server>` (`pb_hooks/pages/admin/index.ejs`).
- [x] **1.3 Port Core Types, Constants & Errors**
  - Reference `directus/packages/types`, `directus/packages/constants`, `directus/packages/errors`, and `directus/api/src/constants.ts`.
  - Create shared error codes/helpers (`CMS_ERROR_CODES`) and standard JSON error response formatting in `pb_hooks/lib/cms/errors.js` and `pb_hooks/lib/cms/constants.js`.
  - Port essential utilities from `directus/packages/utils` (Directus JSON filter AST compiler & in-memory evaluator in `pb_hooks/lib/cms/filter.js`).

---

## 3. Phase 2 — Database Schema & System Collections (`pb_migrations/`)

Map Directus system tables (`directus/api/src/database/seeds/*.yaml` and `migrations/`) to PocketBase collections in `pb_migrations/`. Use a consistent prefix (e.g. `cms_*`) to avoid colliding with PocketBase's internal `_` tables and `users` auth collection.

- [x] **2.1 Core Metadata & Schema Registry** (`pb_migrations/1796000001_create_cms_system_collections.js`)
  - `cms_collections`: collection name, icon, note, display_template, hidden, singleton, translations, archive_field, sort_field, accountability, color, item_duplication_fields, group.
  - `cms_fields`: collection, field, special (json), interface, options (json), display, display_options (json), readonly, hidden, sort, width, translations, note, conditions, required, group, validation, validation_message.
  - `cms_relations`: many_collection, many_field, one_collection, one_field, one_collection_field, one_allowed_collections, junction_field, sort_field, one_deselect_action.
  - *Note:* Sync changes in `cms_collections` / `cms_fields` / `cms_relations` with actual PocketBase SQLite schema via `$app.save(collection)` in `pb_hooks` (replacing `directus/api/src/services/schema.ts`, `collections.ts`, `fields.ts`, `relations.ts`).
- [x] **2.2 Auth, RBAC & Access Control** (`pb_migrations/1796000001_create_cms_system_collections.js`)
  - Extend PocketBase `users` auth collection with Directus user fields (`first_name`, `last_name`, `location`, `title`, `description`, `tags`, `avatar`, `language`, `appearance`, `theme_light`, `theme_dark`, `tfa_secret`, `status`, `role`, `last_access`, `last_page`).
  - `cms_roles`: name, icon, description, parent (self-relation).
  - `cms_policies`: name, icon, description, ip_access, enforce_tfa, admin_access, app_access.
  - `cms_access`: role, user, policy, sort (junction mapping roles/users to policies, mirroring `directus/api/src/services/access.ts`).
  - `cms_permissions`: policy, collection, action (`create`, `read`, `update`, `delete`, `share`), permissions (JSON filter rule), validation (JSON filter rule), presets (JSON), fields (JSON array).
- [x] **2.3 Files & Folders** (`pb_migrations/1796000001_create_cms_system_collections.js`)
  - `cms_folders`: name, parent (self-relation).
  - `cms_files`: wrap PocketBase `file` field + Directus metadata (`storage`, `filename_disk`, `filename_download`, `title`, `type`, `folder`, `uploaded_by`, `uploaded_on`, `modified_by`, `modified_on`, `charset`, `filesize`, `width`, `height`, `duration`, `embed`, `description`, `location`, `tags`, `metadata`, `focal_point_x`, `focal_point_y`).
- [x] **2.4 Activity, Revisions, Versions & Shares** (`pb_migrations/1796000001_create_cms_system_collections.js`)
  - `cms_activity`: action, user, timestamp, ip, user_agent, collection, item, origin.
  - `cms_revisions`: activity, collection, item, data (JSON), delta (JSON), parent, version.
  - `cms_versions`: key, name, collection, item, hash, date_created, date_updated, user_created, user_updated, delta (JSON).
  - `cms_shares`: name, collection, item, role, user_created, date_created, date_start, date_end, times_used, max_uses, password.
- [x] **2.5 Studio UX, Insights, Flows & Settings** (`pb_migrations/1796000001_create_cms_system_collections.js`)
  - `cms_settings`: project_name, project_url, project_color, project_logo, public_foreground, public_background, public_note, auth_login_attempts, auth_password_policy, storage_asset_transform, storage_asset_presets, custom_css, default_language, default_appearance, default_theme_light, default_theme_dark, mapbox_key, module_bar, project_descriptor, custom_aspect_ratios, ai_config, etc.
  - `cms_presets`: bookmark, user, role, collection, search, layout, layout_query, layout_options, refresh_interval, filter, icon, color.
  - `cms_dashboards` & `cms_panels`: insights dashboards and widget configurations.
  - `cms_flows` & `cms_operations`: automation triggers (`event`, `schedule`, `webhook`, `manual`) and chained operation nodes.
  - `cms_notifications` & `cms_comments`: user notifications and item comments/mentions.
  - `cms_translations`: key, language, value.
  - `cms_webhooks` (legacy/simple webhooks if needed alongside flows).
- [x] **2.6 Legacy Collection Cleanup** (`pb_migrations/1796000002_remove_legacy_collections.js`)
  - Removes old `pocket-blog` collections (`admin_settings`, `blog_posts`, `climbing_posts`, `climbing_logs`, `huggies`, `zendesk_organizations`, `zendesk_tickets`, `zendeskuser_discorduser`) and any matching `cms_collections` / `cms_fields` / `cms_relations` metadata.

---

## 4. Phase 3 — Backend API & Services (PocketPages EJS `pb_hooks/pages/` + `pb_hooks/lib/cms/`)

> **Backend Architecture Rule:** **PocketPages EJS** (`pb_hooks/pages/` with `<script server>`) is the backend layer for both SSR pages and CMS REST/JSON endpoints (`pb_hooks/pages/api/cms/...`), delegating business logic to `pb_hooks/lib/cms/*.js`. `pb_hooks/main.pb.js` is reserved for PocketBase lifecycle hooks (`onRecordAfter*`, `cronAdd`, `routerUse`). All core CMS REST routes have been migrated into PocketPages EJS under `pb_hooks/pages/api/cms/` (`server/*`, `users/me`, `settings`, `collections/*`, `fields/*`, `schema/*`, `items/*`, `flows/trigger/*`, `versions/*/promote`, `assets/*`, `shares/info/*`, `utils/import/*`, `utils/export/*`, and `[resource]/*`).

Port `directus/api/src/controllers/` and `directus/api/src/services/` into PocketPages `pb_hooks/pages/api/cms/` handlers backed by `pb_hooks/lib/cms/*.js` service helpers.

- [x] **3.1 Middleware & Request Pipeline (`pb_hooks/main.pb.js`, `pb_hooks/pages/+middleware.js`, `pb_hooks/lib/cms/pocketpages-bridge.js`)**
  - Security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `CSP`), cache headers, auth extraction (`getAuth`), query sanitization (`parseQueryOptions`), and unified Directus error formatting (`sendError`).
- [x] **3.2 Items & Query Engine (`pb_hooks/lib/cms/pocketpages-bridge.js`, `pb_hooks/lib/cms/filter.js`, `pb_hooks/lib/cms/aggregate.js`, `pb_hooks/pages/api/cms/items/`)**
  - Built Directus filter AST → PocketBase filter compiler (`_eq`, `_neq`, `_lt`, `_lte`, `_gt`, `_gte`, `_in`, `_nin`, `_null`, `_nnull`, `_contains`, `_starts_with`, `_ends_with`, `_and`, `_or`).
  - Implemented `/api/cms/items/:collection` & `/api/cms/items/:collection/:id` (`GET`, `POST` single/batch, `PATCH` including singleton updates, `DELETE`).
  - Implemented `aggregate` (`count`, `countDistinct`, `sum`, `avg`, `min`, `max`) and `groupBy` via `$app.db().newQuery(...)` with strict identifier allowlisting.
- [x] **3.2b Items Parity (`pb_hooks/lib/cms/pocketpages-bridge.js`, `pb_hooks/pages/api/cms/items/`)**
  - Relational field expansion (`fields: ['*', 'author.*']`) via `expandRelationsOnItems`.
  - Batch `PATCH /api/cms/items/:collection` (`{ keys, data }` or array of `{ id, ... }`) and batch `DELETE /api/cms/items/:collection` (`keys` array).
  - Full-text `?search=` query parameter (`buildSearchFilter`) and `?meta=total_count,filter_count` counts.
- [x] **3.3 Schema, Collections, Fields & Relations APIs (`pb_hooks/lib/cms/schema.js`, `pb_hooks/pages/api/cms/`)**
  - Implemented `GET/POST/PATCH/DELETE /api/cms/collections`, `GET/POST/DELETE /api/cms/fields/:collection`, `GET/POST/PATCH/DELETE /api/cms/relations`, `/api/cms/schema/snapshot`, `/api/cms/schema/diff`, and `/api/cms/schema/apply`.
- [x] **3.4 Permissions & Accountability Engine (`pb_hooks/lib/cms/permissions.js`)**
  - Implemented `resolveUserAccess`, `checkCollectionPermission`, `applyFieldAllowlist`, and `validateRecordAgainstRule` (`$CURRENT_USER`, `$CURRENT_ROLE`, `$NOW`).
- [x] **3.5 Auth, Users, TFA & Shares (`pb_hooks/pages/api/cms/`)**
  - Mapped PocketBase auth collections + `/api/cms/users/me`, `/api/cms/users/invite` (with `$app.newMailClient()` email), and `/api/cms/shares/info/:id` + `/api/cms/shares/unlock` (password, expiry, `max_uses` tracking).
- [x] **3.5b Auth, Password Reset, Invite Accept & TFA Parity (`pb_hooks/lib/cms/auth.js`, `pb_hooks/pages/api/cms/`)**
  - Directus-compatible `/api/cms/auth/login`, `/api/cms/auth/refresh`, `/api/cms/auth/logout`, `/api/cms/auth/password/request`, `/api/cms/auth/password/reset`.
  - `/api/cms/users/register`, `/api/cms/users/invite/accept`, `/api/cms/users/me/track/page`.
  - TOTP/TFA endpoints (`/api/cms/users/me/tfa/generate`, `/enable`, `/disable`) with pure-JS RFC 6238 TOTP verification.
- [x] **3.6 Files, Assets & Import/Export (`pb_hooks/lib/cms/router.js`, `pb_hooks/lib/cms/aggregate.js`)**
  - Implemented `/api/cms/files`, `/api/cms/folders`, `/api/cms/assets/:id` (redirecting to PocketBase `/api/files/cms_files/:id/:filename` with `?thumb=WxH` mapping), `GET /api/cms/utils/export/:collection`, and `POST /api/cms/utils/import/:collection` (JSON & CSV).
- [x] **3.6b Files, TUS & Utils Parity (`pb_hooks/pages/api/cms/`)**
  - `/api/cms/files/import` (import file from remote URL via `$filesystem.fileFromURL`).
  - `/api/cms/tus` & `/api/cms/tus/:id` resumable chunked upload protocol (`POST`/`HEAD`/`PATCH`/`DELETE`).
  - `/api/cms/utils/hash/generate`, `/api/cms/utils/hash/verify`, `/api/cms/utils/random/string`, `/api/cms/utils/sort/:collection`, `/api/cms/utils/revert/:revision`, `/api/cms/utils/cache/clear`.
- [x] **3.7 Activity, Revisions & Content Versioning (`pb_hooks/lib/cms/activity.js`)**
  - Hooked `onRecordAfterCreateSuccess`, `onRecordAfterUpdateSuccess`, `onRecordAfterDeleteSuccess` in `pb_hooks/lib/cms/router.js` to write `cms_activity` and `cms_revisions` deltas.
  - Implemented `POST /api/cms/versions/:id/promote` via `promoteVersion`.
- [x] **3.7b Versioning & Mentions Parity (`pb_hooks/pages/api/cms/versions/`, `pb_hooks/lib/cms/activity.js`)**
  - `POST /api/cms/versions/:id/save` (save draft delta) and `GET /api/cms/versions/:id/compare` (compare version against main item).
  - `@mention` parsing (`parseCommentMentions` / `notifyCommentMentions`) on `cms_comments` creation to auto-dispatch `cms_notifications`.
- [x] **3.8 Flows & Operations Engine (`pb_hooks/lib/cms/flows.js`, `pb_hooks/pages/api/cms/flows/trigger/[id].ejs`)**
  - Implemented Flow runner (`runFlow`, `triggerFlowsForEvent`, `registerScheduledFlows` via `cronAdd`, `POST /api/cms/flows/trigger/:id`) with `condition`, `transform`, `item-read`, `item-create`, `item-update`, `item-delete`, `request`, `mail`, `notification`, `log`, `trigger`, `throw-error`, `json-web-token`, `sleep`, and `ai-text`.
- [x] **3.8b Flow Operations & Extensions Parity (`pb_hooks/lib/cms/flows.js`, `pb_hooks/lib/cms/extensions.js`)**
  - Added `ai-image` and sandboxed `exec` operations in `pb_hooks/lib/cms/flows.js`.
  - Added convention-based `pb_hooks/extensions/` loader (`loadCmsExtensions`) wired into `pb_hooks/main.pb.js`.
- [x] **3.9 Server Info, Settings, Presets, Dashboards, Notifications, Translations, Comments, Utils**
  - Implemented `/api/cms/server/ping`, `/api/cms/server/health`, `/api/cms/server/info`, `/api/cms/settings`, `/api/cms/shares/info/:id`, and `GET/POST/PATCH/DELETE` system resource routes for `roles`, `policies`, `access`, `permissions`, `relations`, `files`, `folders`, `activity`, `revisions`, `versions`, `shares`, `presets`, `dashboards`, `panels`, `flows`, `operations`, `notifications`, `comments`, `translations`, `users`.
- [x] **3.10 OpenAPI Spec, AI & Optional Subsystems**
  - **OpenAPI 3.0 Spec (`pb_hooks/pages/api/cms/server/specs/oas.ejs`)**: Live `/api/cms/server/specs/oas` endpoint generated from `snapshotSchema()`.
  - **AI Chat (`pb_hooks/pages/api/cms/ai/chat.ejs`)**: LLM chat completion proxy backed by `cms_settings.ai_config`.
  - **Omitted by Design**: **GraphQL** (uses SQL + REST APIs instead), commercial `license`/`telemetry`, multi-node Redis `bus`/`lock`/`synchronization`, and LDAP/SAML (defer to Go extension/sidecar only if needed).

---

## 5. Phase 4 — Realtime & SDK

- [x] **4.1 Realtime Subscriptions (`websocket/` → PocketBase SSE)**
  - Added `subscribe(collection, onEvent)` in `pb_public/admin/cms-sdk.js` using PocketBase's native `/api/realtime` SSE endpoint.
  - *Remaining:* Collaborative editing presence (`cms_presence`) if multi-user live cursors are needed.
- [x] **4.2 Client SDK (`pb_public/admin/cms-sdk.js`)**
  - Created `PocketCmsSdk.createCmsClient` wrapping PocketBase auth, `/api/cms/*` endpoints, import/export, and SSE `subscribe`.

---

## 6. Phase 5 — Admin Panel & Studio UI (Vue.js 3 Frontend + PocketPages EJS Entry)

Migrate the full Directus Admin Panel / Studio (`app/src/`) into a **Vue.js 3** frontend (`pb_public/admin/` or Vite-compiled bundle) served and bootstrapped by **PocketPages EJS** (`pb_hooks/pages/admin/`), using DaisyUI + Tailwind CSS.

> **Routing & Port Note:** Keep PocketBase serving on port **8090** (`--http=127.0.0.1:8090`). PocketBase reserves `/_/` for its built-in database superuser UI. PocketPages EJS (`pb_hooks/pages/admin/index.ejs` + `<script server>`) renders the HTML shell and injects initial server-side auth/settings/collections JSON, while the **Vue.js 3** frontend (`pb_public/admin/`) renders the interactive Admin Panel at `/admin/*` (gated by `app_access` and `admin_access` policy checks).

- [x] **5.1 Admin Panel Shell, Routing, Auth & Stores (`pb_hooks/pages/admin/index.ejs` + Vue.js 3 `pb_public/admin/admin.js`)**
  - Created Vue.js 3 + Tailwind/DaisyUI Admin Panel at `/admin` (hydrated by PocketPages EJS `<script server>`) with login (user & superuser), Module Bar (`content`, `files`, `users`, `activity`, `insights`, `flows`, `settings`), Collection/System sidebar, live search/filter bar, dynamic field-typed create/edit form (+ Raw JSON toggle), CSV/JSON import modal, JSON export, Settings tabs (`Data Model`, `Roles & Policies`, `Project Settings`), manual Flow trigger, and SSE realtime auto-refresh.
- [x] **5.1b Shell, Auth Routes & UX Parity (`pb_public/admin/admin.js`, `pb_public/admin/cms-sdk.js`)**
  - Dedicated auth views (`reset-password`, `accept-invite`, `register`, `forgot` password, plus 2FA OTP login & `2FA` TOTP setup modal).
  - Command Palette (`Cmd/Ctrl+K` quick jump), Notifications modal, and Saved Presets/Bookmarks (`cms_presets`).
- [x] **5.2 Core Admin & Studio Modules (`pb_public/admin/admin.js`, `pb_hooks/pages/shared/[id].ejs`)**
  1. `content`: Collection browser, Tabular & Cards layouts, live filter, dynamic field-typed create/edit modal, CSV/JSON import & JSON export.
  2. `files`: Media library (Cards layout with `/api/cms/assets/:id` thumbnails) and file upload via `sdk.uploadFile(...)`.
  3. `users`: User directory & invite endpoint (`/api/cms/users/invite`).
  4. `activity`: Audit log viewer (`cms_activity`) & revisions (`cms_revisions`).
  5. `settings`: Data Model builder (`cms_collections`, `cms_fields`), Roles & Policies (`cms_roles`, `cms_policies`, `cms_access`, `cms_permissions`), and Project Settings (`cms_settings`).
  6. `flows`: Flow browser + manual trigger (`POST /api/cms/flows/trigger/:id`).
  7. `insights`: Live aggregate metric cards (`sdk.readAggregate`) + `cms_panels` management.
  8. `shared`: Public share item viewer (`pb_hooks/pages/shared/[id].ejs`) with password unlock.
- [x] **5.2b Module Parity (`pb_public/admin/admin.js`)**
  - `content`: Batch select/delete, Content Versioning UI (create draft, promote), Revision revert button.
  - `files`: Import from URL modal (`sdk.importFileFromUrl`).
  - `users`: Invite User modal (`sdk.inviteUser`).
- [x] **5.2c Advanced Studio Modules (`pb_public/admin/admin.js`)**
  - `files`: Folder tree sidebar (`cms_folders`: filter by folder, create folder, upload to folder).
  - `flows`: Structured Flow & Operation builder (`cms_flows` creation, `cms_operations` add/remove/inspect).
  - `insights`: Multi-dashboard switcher (`cms_dashboards`) & rich panel types (`metric`, `bar-chart`, `meter`, `label`).
- [x] **5.3 Interfaces, Displays, Layouts & Panels (`pb_public/admin/admin.js`)**
  - **Layouts**: Implemented `tabular`, `cards` (with asset thumbnails), `kanban` (grouped by status/select), `calendar` (grouped by date), and `map` (coordinate cards + OpenStreetMap links).
  - **Interfaces & Item Drawer**: Dynamic field-typed inputs (`text`, `number`, `bool`, `date`, `editor`, `json`, `select-color`, `slider`, `select-dropdown`, `select-radio`, `input-code`, `input-hash`, `tags`, `presentation-divider`, `presentation-notice`), Raw JSON toggle, plus `cms_revisions` history/revert, `cms_versions` drafts/promote, and `cms_comments` thread inside the edit modal.
  - **Displays & Sort**: Extended cell displays (`formatCellValue` for `bool`, `filesize`, `select-color`, `json`) and Up/Down sort controls wired to `/api/cms/utils/sort/:collection`.
  - **Panels & Notifications**: Live aggregate metric/chart/meter panels in `insights` and `cms_notifications` inbox modal in the shell.
- [x] **5.4 Directives, Themes & Shell Controls (`pb_public/admin/admin.js`)**
  - Added `dark` / `nord` DaisyUI theme toggle and SSR-hydrated `default_appearance` / `project_name` from `pb_hooks/pages/admin/index.ejs`.
- [x] **5.5 Standard CMS Admin UX & Parity Features (`pb_public/admin/admin.js`, `pb_public/admin/cms-sdk.js`)**
  - **Server-Side Pagination, Sorting & Search**: Replaced hardcoded `limit: 100` with configurable page size (`25`/`50`/`100`), Previous/Next page controls, `meta=total_count,filter_count` totals, clickable column-header sorting (`sort=field` / `sort=-field`), and debounced server-side `?search=` querying.
  - **Column / Field Visibility Picker**: Replaced hardcoded `fields.slice(0, 5)` table truncation with a per-collection column selector popover to toggle visible table columns.
  - **Batch Edit**: Added a Batch Edit modal wired to `PATCH /api/cms/items/:collection` (`{ keys, data }`) alongside Batch Delete for updating multiple selected items at once.
  - **Authenticated JSON & CSV Export**: Fixed Export to send the `Authorization: Bearer` header via `fetch` + Blob download and added both **Export JSON** and **Export CSV** options.
  - **Rich Text / Markdown Toolbar & Preview**: Upgraded `editor` / `rich-text` fields from plain `<textarea>` to a formatting toolbar (Bold, Italic, Heading, Link, List, Code, Quote) with Write/Preview toggle.
  - **Media Library Drag-and-Drop, Preview & Inline Upload**: Added drag-and-drop file upload zone, file preview modal (images, video, audio, PDF/metadata), Copy Asset URL & Download buttons, folder deletion, and inline file upload directly inside item `file`/`file-image` fields.
  - **Content Versioning Compare & Save**: Wired `compareVersion` (`GET /api/cms/versions/:id/compare`) diff modal and `saveVersion` (`POST /api/cms/versions/:id/save`) into the Item Edit modal.
  - **Data Model & System Settings Parity**: Added collection metadata editor (`PATCH /api/cms/collections/:collection`), field creation options (`required`, `note`, `interface`, `choices`), `cms_relations` viewer/creator, Schema Snapshot JSON download (`/api/cms/schema/snapshot`), expanded Project Settings (`project_url`, `public_note`, `default_appearance`, `auth_login_attempts`, `custom_css`), and System panel (Server Info, Cache Clear via `POST /api/cms/utils/cache/clear`, OpenAPI spec link).
  - **Non-Blocking Toasts, Share Modal & Bookmark Management**: Replaced native `alert()`/`prompt()` with non-blocking toast notifications, a dedicated Share Link modal with copy-to-clipboard, and bookmark/preset deletion.

---

## 7. Phase 6 — Verification, Testing & Deployment

- [x] **6.1 Backend & Hook Verification**
  - `npm run check` (`node -c`) passes across `pb_hooks/main.pb.js`, `pb_hooks/lib/cms/*.js`, `pb_migrations/*.js`, and `pb_public/admin/*.js`.
  - `npm test` (`node --test tests/*.test.js`) passes **58/58 tests across 18 suites**, including `tests/cms.test.js`.
- [x] **6.2 Frontend & E2E Verification**
  - Admin Panel (`/admin`) and Shared Item (`/shared/[id]`) render via PocketPages EJS + Vue.js 3.
- [x] **6.3 CLI, Deployment & Data Migration (`scripts/import-directus.mjs`)**
  - Created `scripts/import-directus.mjs` (`npm run cms:import`) to import Directus schema snapshots and exported JSON collections into PocketCMS on port `8090`.

---

## Suggested Execution Order (Milestones)

1. **Milestone 1 (Core Backend):** Phase 1 + Phase 2 (`pb_migrations/`) + Phase 3.1–3.5 (Items, Schema, Permissions, Auth).
2. **Milestone 2 (Media & Audit):** Phase 3.6–3.7 (Files/Assets, Activity, Revisions, Versions, Shares) + Phase 4 (Realtime & SDK).
3. **Milestone 3 (Studio MVP):** Phase 5.1–5.3 (`content`, `files`, `users`, `settings` modules + `tabular`/`cards` layouts + core interfaces/displays).
4. **Milestone 4 (Automation & Analytics):** Phase 3.8 (Flows/Operations) + Phase 5.2–5.3 (`flows`, `insights`, `activity` modules + chart panels).
5. **Milestone 5 (Hardening & Parity):** Remaining interfaces/layouts, i18n/themes, optional AI/SSO, and Phase 6 test suite.

---

## 8. Complete `directus/` File & Directory Accounting Matrix

Every directory and major file group in `../directus` is accounted for below with its target in `pocket-cms`:

### Top-Level Monorepo (`../directus/`)
| Source Path | Disposition | Target / Notes in `pocket-cms` |
| :--- | :--- | :--- |
| `directus/` (`cli.js`, `version.js`, `package.json`) | **Replace** | Replaced by `pocketbase` binary + `pocket-cms/scripts/` & `package.json`. |
| `api/` | **Port / Map** | Mapped to `pb_migrations/`, `pb_hooks/main.pb.js`, `pb_hooks/pages/api/`, `pb_hooks/lib/`. |
| `app/` | **Port** | Migrated to `pocket-cms` Vue 3 Admin Panel (`pb_hooks/pages/admin/` + `pb_public/admin/`). |
| `sdk/` | **Adapt** | Wrapped around `pocketbase` JS SDK in `pb_public/js/api.js` (or `src/sdk/`). |
| `packages/*` | **Port / Map / Omit** | See package-by-package breakdown below. |
| `tests/` (`unit`, `e2e`, `blackbox`) | **Port** | Migrated to `pocket-cms/tests/` (`node --test` + browser E2E). |
| `Dockerfile*`, `docker-compose.yml`, `docker-entrypoint.cjs`, `ecosystem.config.cjs` | **Adapt** | Replace with PocketBase + `pocket-cms` Dockerfile/compose (if not using `phio`). |
| `.github/`, `.changeset/`, `*.md`, lint/prettier/ts configs | **Omit / Reference** | Monorepo CI/repo governance; use `pocket-cms` lint/format/test scripts. |

### `directus/packages/*` (All 33 Workspace Packages)
| Package | Disposition | Target / Notes |
| :--- | :--- | :--- |
| `types`, `constants`, `errors`, `validation`, `format-title`, `utils` | **Port** | Port into `pb_hooks/lib/` (Goja-safe JS) & frontend `src/utils/`. |
| `system-data` | **Port** | Seed data for `cms_collections`, `cms_fields`, `cms_relations`, `cms_roles`, `cms_policies`, `cms_settings` in `pb_migrations/`. |
| `schema`, `schema-builder` | **Map** | Map to PocketBase `$app.findCollectionByNameOrId()` / `Collection` / `Field` + `pb_migrations/`. |
| `storage`, `storage-driver-local`, `storage-driver-s3` | **Map** | Use PocketBase built-in local & S3 file storage. |
| `storage-driver-{azure,gcs,cloudinary,supabase}` | **Omit / Optional** | Not native to PocketBase; add only via custom Go storage driver or sidecar if required. |
| `composables`, `stores`, `themes`, `visual-editing`, `specs` | **Port** | Port into Admin Panel frontend (`composables/`, `stores/`, `themes/`, `visual-editing`) & OpenAPI generator. |
| `extensions`, `extensions-registry`, `extensions-sdk`, `create-directus-extension` | **Adapt** | Replace with `pb_hooks/extensions/` loader + frontend dynamic module registry. |
| `env`, `memory`, `pressure`, `cli`, `create-directus-project` | **Map / Omit** | Handled by PocketBase runtime, `.env`, and `pocket-cms/scripts/`. |
| `ai` | **Adapt (Optional)** | Port LLM provider/tool helpers via `$http.send` if AI features are enabled. |
| `update-check`, `release-notes-generator` | **Omit** | Directus release/update tooling; not needed in `pocket-cms`. |

### `directus/api/src/`
| Source Path | Disposition | Target / Notes |
| :--- | :--- | :--- |
| `app.ts`, `server.ts`, `start.ts`, `index.ts`, `constants.ts`, `emitter.ts` | **Map** | PocketBase server + `pb_hooks/main.pb.js` + `pb_hooks/pages/utils/constants.js`. |
| `controllers/*` (all 40+ files incl. `utils/`, `not-found.ts`, `mcp/`) | **Port / Map** | Mapped to PB `/api/*`, `routerAdd(...)`, `pb_hooks/pages/api/*`, and `pagenotfound.ejs` (see Phase 3). |
| `services/*` (all services incl. `meta.ts`, `payload.ts`, `mail/`, `specifications/`, `tfa.ts`, `tus/`, `import/`, `export/`, `files/`, `assets/`, `fields/`) | **Port / Map** | Ported to `pb_hooks/lib/services/*.js` & PocketBase `$app` / `$http` / `$app.newMailClient()`. |
| `database/*` (`errors/`, `get-ast-from-query/`, `helpers/`, `migrations/`, `run-ast/`, `seeds/`) | **Map** | Replaced by `pb_migrations/`, `$app.db()`, `$app.findRecordsByFilter()`, and Directus-to-PB filter adapter. |
| `middleware/*` (all 18 middleware files) | **Port / Map** | Ported to `routerUse` in `pb_hooks/main.pb.js` and `pb_hooks/pages/+middleware.js`. |
| `auth/` (`drivers/local.ts`, `oauth2.ts`, `openid.ts`, `ldap.ts`, `saml.ts`, `utils/`) | **Map / Evaluate** | `local`, `oauth2`, `openid` → PocketBase auth; `ldap`/`saml` → defer/Go plugin or OIDC bridge. |
| `permissions/` & `request/` & `types/` | **Port** | Ported to `pb_hooks/lib/permissions.js` + PB collection rules. |
| `flows.ts`, `operations/*` (all 17 operations), `schedules/` | **Port** | Ported to `pb_hooks/lib/flows.js` + `cronAdd(...)` + `routerAdd(...)`. |
| `storage/`, `websocket/` (`authenticate`, `collab`, `controllers`, `handlers`, `messages`, `errors`, `utils`) | **Map** | PB local/S3 file storage & `/api/realtime` SSE (+ optional `cms_presence` for collab). |
| `utils/*` (100+ helpers: `encrypt`, `jwt`, `md`, `filter-items`, `build-import-plan`, `construct-flow-tree`, `get-schema`, `sanitize-query`, `validate-query`, `create-admin`, `import-file-url`, `transformations`, `versioning/`, `schema/`, etc.) | **Port / Map** | Port Goja-compatible utilities to `pb_hooks/lib/utils/`; omit Knex/Node-specific ones. |
| `ai/*` (`chat`, `devtools`, `files`, `flow-operations`, `mcp`, `providers`, `telemetry`, `tools`) | **Optional** | Port REST-based `providers`/`tools`/`chat` via `$http.send` if AI module is in scope. |
| `extensions/` | **Adapt** | Convention-based `pb_hooks/extensions/` loader. |
| `rate-limiter.ts`, `cache.ts`, `logger/` | **Map / Port** | Use `$app.logger()`, HTTP cache headers, and in-memory/SQLite rate limiting. |
| `bus/`, `lock/`, `redis/`, `synchronization.ts`, `license/`, `telemetry/`, `metrics/`, `deployment.ts` | **Omit** | Multi-node Redis coordination & Directus Cloud/commercial licensing/telemetry; not needed in single-node PocketBase. |
| `__setup__/`, `__utils__/`, `test-utils/` | **Port (Tests)** | Port test fixtures/helpers into `pocket-cms/tests/`. |

### `directus/app/src/`
| Source Path | Disposition | Target / Notes |
| :--- | :--- | :--- |
| `main.ts`, `app.vue`, `router.ts`, `api.ts`, `sdk.ts`, `auth.ts`, `events.ts`, `extensions.ts`, `hydrate.ts`, `idle.ts`, `app-permissions.ts`, `constants.ts`, `shims.d.ts` | **Port** | Admin Panel SPA entry, router, auth guard, and API client (`pb_public/admin/` / `src/`). |
| `modules/*` (`content`, `files`, `users`, `activity`, `settings` [incl. all `routes/*`], `flows`, `insights`, `visual`, `deployment`) | **Port** | Core Admin Panel & Studio modules (see Phase 5.2). |
| `routes/*` (`login`, `logout`, `reset-password`, `accept-invite`, `register`, `tfa-setup`, `setup`, `shared`, `private-not-found`, `license-recovery`) | **Port** | Port all auth/onboarding/shared routes; omit `license-recovery`. |
| `views/*` (`private/`, `public/`, `shared/`, `register.ts`) | **Port** | Admin shell, public auth wrapper, and shared item view. |
| `stores/*` (all 24 Pinia stores) | **Port** | Port to Pinia stores backed by PocketBase + `/api/cms/*` (omit `license`). |
| `components/*` (60+ `v-*` UI primitives, `v-form`, `v-table`, `v-upload`, `v-date-picker`, `v-field-list`, `v-field-template`, `v-icon`, `transition/`, etc.) | **Port / Adapt** | Implement with Vue 3 + Tailwind/DaisyUI (omit `deprecated/`, `v-license-badge`). |
| `composables/*` (40+ composables: `use-item`, `use-permissions`, `use-relation-*`, `use-schema`, `use-versions`, `use-revisions`, `use-flows`, `use-collab`, `use-visual-editing`, `use-preset`, `use-folders`, `use-tfa-setup`, etc.) | **Port** | Port into Admin Panel `composables/` (omit `use-license-form`). |
| `interfaces/*` (45+), `displays/*` (21), `layouts/*` (6), `panels/*` (12), `operations/*` (17) | **Port** | Port incrementally by priority (see Phase 5.3). |
| `directives/*` (7), `rich-text/`, `utils/*` (70+), `constants/`, `lang/`, `themes/`, `styles/`, `assets/` | **Port / Adapt** | Port directives, TipTap rich-text, utilities, i18n, and DaisyUI-mapped themes. |
| `__utils__/`, `test-utils/` | **Port (Tests)** | Port component/composable test helpers into `pocket-cms/tests/`. |

### `directus/sdk/src/`
| Source Path | Disposition | Target / Notes |
| :--- | :--- | :--- |
| `client.ts`, `index.ts`, `auth/`, `rest/`, `realtime/`, `schema/`, `types/`, `utils/` | **Adapt** | Wrap `pocketbase` JS SDK with Directus-compatible methods (`readItems`, `createItem`, `realtime`, etc.). |
| `graphql/` | **Omit / Optional** | Only if GraphQL endpoint is implemented in Phase 3.10. |
