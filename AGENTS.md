# AGENTS.md - Project Best Practices & Guidelines

Guidelines and coding standards for AI agents working in this PocketPages & PocketBase CMS codebase (`pocket-cms`).

## Architecture & Code Structure

### 1. Backend: PocketPages EJS (`pb_hooks/pages/`) & CMS Services (`pb_hooks/lib/cms/`)
- **Keep Views Clean**: Delegate data processing, permissions, schema, flows, and view model assembly to helper functions in `pb_hooks/lib/cms/` or `pb_hooks/pages/utils/`.
- **PocketPages EJS API & SSR**: Implement CMS REST/JSON endpoints and SSR entrypoints under `pb_hooks/pages/` using `<script server>` blocks. Keep `pb_hooks/main.pb.js` for PocketBase lifecycle hooks (`onRecordAfter*`, `cronAdd`, `routerUse`).
- **Port 8090**: Keep PocketBase serving on `127.0.0.1:8090` (`npm run dev` / `npm run start`).
- **Database Queries**: Use PocketBase `$app` methods (such as `$app.findRecordsByFilter` and `$app.db()`) within Goja-safe CommonJS modules.

### 2. Analytics & Privacy
- **Server-Side Tracking**: Track analytics events (e.g. search queries, item views) on the backend using `trackGAEvent` via GA4 Measurement Protocol (`$http.send`).
- **Privacy Compliance**:
  - Always enforce `anonymize_ip: true` and `allow_google_signals: false` to avoid privacy and Google Search Console tracking violations.
  - Sanitize all user search inputs using `sanitizeSearchTerm` before logging or sending analytics events (remove HTML tags, emails, credentials, and URL tokens).

### 3. Frontend & Styling
- **Tailwind & DaisyUI**: Use DaisyUI component classes (e.g. `btn`, `card`, `badge`, `join`) and Tailwind utility classes.
- **Theme Compatibility**: Ensure layouts support both `nord` and `dark` themes.
- **Interactive Badges**: Tag and category badges should use interactive styling (`hover:bg-base-content hover:text-base-100 transition-all duration-200 cursor-pointer`) and link directly to search URLs (`?query=<tag>`).

### 4. Code Quality & Verification
- **Syntax Check**: Run `node -c` on modified backend JavaScript files (`common.js`, `pocket.js`, `main.pb.js`) to verify syntax before declaring completion.
