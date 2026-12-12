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

- [ ] **1.1 Clean Up Blog-Specific Artifacts in `pocket-cms`**
  - Audit existing `pb_migrations/*`, `pb_hooks/pages/(navbarLayout)/*`, `pb_hooks/pages/utils/*` (`blog.js`, `collection.js`, `zendesk.js`, `discord.js`, `analytics.js`) and decide whether to archive, namespace under `/blog`, or remove them.
  - Update `pocket-cms/package.json` metadata, scripts, and `AGENTS.md` to reflect `pocket-cms` instead of `pocket-blog`.
- [ ] **1.2 Upgrade Frontend Build Pipeline (`scripts/build-js.mjs` → Vite or Enhanced esbuild)**
  - Directus `app/src/` has 10 modules, 24 Pinia stores, 45+ interfaces, 21 displays, 6 layouts, and 12 panels. The current regex-based `template:` precompiler in `scripts/build-js.mjs` will not scale to `.vue` SFCs or Pinia.
  - Add `pinia`, `@vueuse/core` (as needed), and configure **Vite** (or an SFC-capable esbuild setup) to compile a `src/` Studio app directly into `pb_public/app/` while preserving PocketPages SSR entrypoints.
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

---

## 4. Phase 3 — Backend API & Services (PocketPages EJS `pb_hooks/pages/` + `pb_hooks/lib/cms/`)

> **Backend Architecture Rule:** **PocketPages EJS** (`pb_hooks/pages/` with `<script server>`) is the backend layer for both SSR pages and CMS REST/JSON endpoints (`pb_hooks/pages/api/cms/...`), delegating business logic to `pb_hooks/lib/cms/*.js`. `pb_hooks/main.pb.js` is reserved for PocketBase lifecycle hooks (`onRecordAfter*`, `cronAdd`, `routerUse`). All core CMS REST routes have been migrated into PocketPages EJS under `pb_hooks/pages/api/cms/` (`server/*`, `users/me`, `settings`, `collections/*`, `fields/*`, `schema/*`, `items/*`, `flows/trigger/*`, `versions/*/promote`, `assets/*`, `shares/info/*`, `utils/import/*`, `utils/export/*`, and `[resource]/*`).

Port `directus/api/src/controllers/` and `directus/api/src/services/` into PocketPages `pb_hooks/pages/api/cms/` handlers backed by `pb_hooks/lib/cms/*.js` service helpers.

- [ ] **3.1 Middleware & Request Pipeline**
  - Port `directus/api/src/middleware/` equivalents into `pb_hooks/main.pb.js` (`routerUse`) and `pb_hooks/pages/+middleware.js`:
    - Token extraction & auth context (`authenticate.ts`, `extract-token.ts`) using PocketBase `e.auth`.
    - Collection existence & active checks (`collection-exists.ts`, `collection-active.ts`).
    - Query sanitization (`sanitize-query.ts` — translating Directus `fields`, `filter`, `sort`, `limit`, `offset`, `page`, `search`, `deep`, `aggregate`, `groupBy` into PocketBase queries).
    - Rate limiting (`rate-limiter-*.ts`), CORS (`cors.ts`), cache headers (`cache.ts`), and unified error handler (`error-handler.ts`).
- [x] **3.2 Items & Query Engine (`pb_hooks/lib/cms/router.js`, `pb_hooks/lib/cms/filter.js`, `pb_hooks/lib/cms/aggregate.js`)**
  - Built Directus filter AST → PocketBase filter compiler (`_eq`, `_neq`, `_lt`, `_lte`, `_gt`, `_gte`, `_in`, `_nin`, `_null`, `_nnull`, `_contains`, `_starts_with`, `_ends_with`, `_and`, `_or`).
  - Implemented `/api/cms/items/:collection` & `/api/cms/items/:collection/:id` (`GET`, `POST` single/batch, `PATCH`, `DELETE`).
  - Implemented `aggregate` (`count`, `countDistinct`, `sum`, `avg`, `min`, `max`) and `groupBy` via `$app.db().newQuery(...)` with strict identifier allowlisting.
  - *Remaining:* Singleton endpoints (`/api/cms/items/:singleton`).
- [x] **3.3 Schema, Collections, Fields & Relations APIs (`pb_hooks/lib/cms/schema.js`)**
  - Implemented `GET/POST/PATCH/DELETE /api/cms/collections`, `GET/POST/DELETE /api/cms/fields/:collection`, `GET/POST/PATCH/DELETE /api/cms/relations`, `/api/cms/schema/snapshot`, and `/api/cms/schema/diff`.
  - *Remaining:* `/api/cms/schema/apply`.
- [x] **3.4 Permissions & Accountability Engine (`pb_hooks/lib/cms/permissions.js`)**
  - Implemented `resolveUserAccess`, `checkCollectionPermission`, `applyFieldAllowlist`, and `validateRecordAgainstRule` (`$CURRENT_USER`, `$CURRENT_ROLE`, `$NOW`).
- [ ] **3.5 Auth, Users, TFA & Shares**
  - Map `controllers/auth.ts` (`/login`, `/refresh`, `/logout`, `/password/request`, `/password/reset`, `/oauth/:provider`) to PocketBase auth endpoints (`/api/collections/users/auth-with-password`, `auth-with-oauth2`, `request-password-reset`, `auth-refresh`).
  - Map `controllers/users.ts` (`/users/me`, `/users/invite`, `/users/me/tfa/*`) using PB users + MFA/OTP + `$app.newMailClient()`.
  - Port `controllers/shares.ts` (public share links with optional password, expiry, and `max_uses` tracking).
  - *Defer/Evaluate:* `auth/drivers/ldap.ts` and `saml.ts` require native/Node libraries — implement only if enterprise SSO is required (via Go PocketBase plugin or OIDC bridge).
- [x] **3.6 Files, Assets & Import/Export (`pb_hooks/lib/cms/router.js`, `pb_hooks/lib/cms/aggregate.js`)**
  - Implemented `/api/cms/files`, `/api/cms/folders`, `/api/cms/assets/:id` (redirecting to PocketBase `/api/files/cms_files/:id/:filename` with `?thumb=WxH` mapping), `GET /api/cms/utils/export/:collection`, and `POST /api/cms/utils/import/:collection` (JSON & CSV).
  - *Remaining:* TUS resumable chunked uploads (`tus.ts`) if large-file chunking is required.
- [x] **3.7 Activity, Revisions & Content Versioning (`pb_hooks/lib/cms/activity.js`)**
  - Hooked `onRecordAfterCreateSuccess`, `onRecordAfterUpdateSuccess`, `onRecordAfterDeleteSuccess` in `pb_hooks/lib/cms/router.js` to write `cms_activity` and `cms_revisions` deltas.
  - Implemented `POST /api/cms/versions/:id/promote` via `promoteVersion`.
- [x] **3.8 Flows & Operations Engine (`pb_hooks/lib/cms/flows.js`)**
  - Implemented Flow runner (`runFlow`, `triggerFlowsForEvent`, `POST /api/cms/flows/trigger/:id`) with `condition`, `transform`, `item-read`, `item-create`, `item-update`, `item-delete`, `request`, `mail`, `notification`, `log`, `trigger`, `throw-error`.
  - *Remaining:* `schedule` cron registration (`cronAdd`), `json-web-token`, `exec`, `sleep`, and `ai-text`/`ai-image`.
- [x] **3.9 Server Info, Settings, Presets, Dashboards, Notifications, Translations, Comments, Utils**
  - Implemented `/api/cms/server/ping`, `/api/cms/server/health`, `/api/cms/server/info`, `/api/cms/settings`, `/api/cms/shares/info/:id`, and `GET/POST/PATCH/DELETE` system resource routes for `roles`, `policies`, `access`, `permissions`, `relations`, `files`, `folders`, `activity`, `revisions`, `versions`, `shares`, `presets`, `dashboards`, `panels`, `flows`, `operations`, `notifications`, `comments`, `translations`, `users`.
- [ ] **3.10 Optional / Advanced Subsystems (Evaluate Scope)**
  - **OpenAPI Spec Generation (`controllers/server.ts`, `services/specifications/`, `packages/specs/`)**: Dynamic OpenAPI 3.0 spec (`/server/specs/oas`) generated from `cms_collections`, `cms_fields`, and `cms_permissions`.
  - **Email Templates (`services/mail/`)**: Port Liquid/HTML email templates (user invite, password reset, flow mail notifications) to EJS or string templates rendered before `$app.newMailClient().send(...)`.
  - **GraphQL (`controllers/graphql.ts`, `services/graphql/`)**: Not native to PocketBase/Goja. Add only if GraphQL consumers exist (via Go extension or sidecar).
  - **AI Module (`api/src/ai/` — chat, tools, MCP, providers)**: Port `ai/providers` and `ai/tools` using `$http.send` to LLM REST APIs; MCP OAuth (`mcp-oauth`) can be implemented as custom `routerAdd` endpoints if needed.
  - **Extensions (`api/src/extensions/`, `packages/extensions*`)**: PocketBase loads `pb_hooks/*.pb.js` at startup; replace Directus dynamic extension manager with a convention-based `pb_hooks/extensions/` loader + frontend dynamic module registry.
  - **Multi-Instance Sync (`bus/`, `lock/`, `redis/`, `synchronization.ts`)**: Directus uses Redis/memory bus & locks for horizontal scaling. PocketBase is single-node SQLite by default, so these can be **omitted** (use SQLite transactions / PB in-memory state instead).
  - **Deployment / License / Telemetry / Metrics (`deployment.ts`, `license.ts`, `telemetry/`, `metrics.ts`)**: Omit Directus Cloud/commercial licensing & telemetry; keep optional Prometheus/health metrics if needed.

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

- [x] **5.1 Admin Panel Shell, Routing, Auth & Stores (MVP in `pb_hooks/pages/admin/index.ejs` & `pb_public/admin/admin.js`)**
  - Created initial Vue 3 + Tailwind/DaisyUI Admin Panel at `/admin` with login screen (user & superuser), Module Bar (`content`, `files`, `users`, `activity`, `flows`, `settings`), Collection/System sidebar, tabular item browser, JSON create/edit modal, Data Model creation (collections & fields), Project Settings editor, and manual Flow trigger.
  - *Remaining:* Full Pinia stores, dedicated auth/onboarding routes (`reset-password`, `accept-invite`, `tfa-setup`, `setup`, `shared`), Command Palette, and Notifications drawer.
- [ ] **5.2 Core Admin & Studio Modules (`app/src/modules/`)**
  1. `content`: Collection browser, item detail form, batch edit, archive/delete, revisions/versions drawer, comments, shares.
  2. `files`: Media library, folder tree, upload/dropzone, image focal-point/cropper & metadata editor.
  3. `users`: User directory, invite flow, role/policy assignment, TFA & profile editor.
  4. `activity`: Audit log viewer & revision diff inspector.
  5. `settings` (Admin Configuration — `app/src/modules/settings/routes/`):
     - `data-model`: Visual Data Model builder (create/edit/delete collections, fields, interfaces, displays, relations).
     - `roles` & `policies`: Role hierarchy, Policy editor, and granular Collection/Field Permissions Matrix.
     - `project`: Project name, URL, branding, security/auth policies, asset presets, custom CSS.
     - `presets`: Bookmarks & default collection layouts.
     - `translations`: i18n string management.
     - `appearance`: Light/dark theme & module bar customization.
     - `system-logs`: Server & request log viewer.
     - `ai` & `mcp-oauth-clients`: AI provider settings & MCP OAuth clients (if AI/MCP enabled).
     - `extensions` / `marketplace` / `license`: Adapt `extensions` to list loaded `pb_hooks/extensions/*`; omit commercial `license`/`marketplace` unless needed.
  6. `flows`: Visual flow builder (trigger + operation node graph + run logs).
  7. `insights`: Dashboard grid + panel configuration.
  8. `visual` (Visual Editing) & `deployment`: Port only if required.
- [ ] **5.3 Interfaces, Displays, Layouts & Panels**
  - **Layouts (`app/src/layouts/`)**: `tabular` (priority 1), `cards`, `kanban`, `calendar`, `map`.
  - **Interfaces (`app/src/interfaces/`)**:
    - Core inputs: `input`, `input-multiline`, `input-code`, `input-hash`, `boolean`, `datetime`, `slider`, `select-dropdown`, `select-multiple-dropdown`, `select-radio`, `select-multiple-checkbox`, `select-color`, `select-icon`, `tags`.
    - Rich text & JSON: `input-rich-text-html`, `input-rich-text-md`, `input-block-editor`, `list`.
    - Relational & Files: `file`, `file-image`, `files`, `select-dropdown-m2o`, `list-o2m`, `list-m2m`, `list-m2a`, `list-o2m-tree-view`, `collection-item-dropdown`, `translations`.
    - Presentation & Groups: `presentation-divider`, `presentation-header`, `presentation-notice`, `presentation-links`, `group-detail`, `group-accordion`, `group-tabs`, `group-raw`.
  - **Displays (`app/src/displays/`)**: `raw`, `formatted-value`, `formatted-json-value`, `boolean`, `datetime`, `color`, `icon`, `labels`, `rating`, `filesize`, `mime-type`, `image`, `file`, `user`, `collection`, `related-values`, `translations`, `hash`.
  - **Panels (`app/src/panels/`)**: `metric`, `metric-list`, `list`, `label`, `variable`, `relational-variable`, `meter`, `bar-chart`, `line-chart`, `pie-chart`, `time-series`.
- [ ] **5.4 Directives, Rich-Text, Localization & Themes**
  - Port Vue directives (`app/src/directives/`: `click-outside`, `context-menu`, `focus`, `input-auto-width`, `markdown`, `prevent-focusout`, `tooltip`) and rich-text editor setup (`app/src/rich-text/`).
  - Port `packages/visual-editing` bridge if live-preview/visual editing is used.
  - Port i18n message bundles (`app/src/lang/` via `vue-i18n` or lightweight `$t` composable) and light/dark theme presets (`app/src/themes/`) integrated with DaisyUI themes.

---

## 7. Phase 6 — Verification, Testing & Deployment

- [ ] **6.1 Backend & Hook Verification**
  - Run `npm run check` (`node -c`) on all `pb_hooks/**/*.js` and `pb_migrations/*.js` files.
  - Add unit & integration tests in `pocket-cms/tests/` (using `node --test`) covering:
    - Query filter/aggregate translation
    - Policy/permission evaluation (row-level + field-level)
    - Schema sync (`cms_collections`/`cms_fields` ↔ PocketBase collections)
    - Activity/revision logging & version promotion
    - Flow trigger & operation execution
- [ ] **6.2 Frontend & E2E Verification**
  - Verify production bundle build (`npm run build`), CSS compilation, and zero console/hydration errors across all Studio modules.
  - Add Playwright/browser smoke tests for login, data model creation, CRUD items, file upload, and flow execution.
- [ ] **6.3 CLI, Deployment & Data Migration**
  - Port essential CLI commands (`directus/api/src/cli/commands/` — e.g. `bootstrap`, `schema snapshot/apply`, `users create`) as `pocket-cms/scripts/` or PocketBase CLI subcommands.
  - Create a one-time Directus-to-PocketBase data import script (`scripts/import-directus.mjs`) if migrating existing Directus SQLite/Postgres data into `pb_data/data.db` and `pb_data/storage/`.
  - Update `.env.example`, `README.md`, `Dockerfile` (if containerizing instead of `phio`), and deployment scripts for `pocket-cms`.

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
