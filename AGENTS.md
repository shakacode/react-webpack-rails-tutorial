# react-webpack-rails-tutorial

React on Rails Pro demo app: Rails 8 + React 19 + Redux + React Router + React Server Components (RSC) + Tailwind CSS + SCSS Modules + ReScript + Stimulus/Turbo + Action Cable, served through Thruster and rendered via the React on Rails Pro Node Renderer. Check `Gemfile`, `package.json`, `.ruby-version`, and `.nvmrc` for exact runtime and dependency pins (this repo uses Yarn 1.x, not pnpm).

## Architecture Map

### Bundles & Webpack Dispatch

`config/webpack/webpackConfig.js` composes three bundles from `config/webpack/commonWebpackConfig.js` (SWC transpiler; `client/app` source root):

- **Client bundle** (`config/webpack/clientWebpackConfig.js`) → `public/packs/`: browser JS + HMR, deletes `server-bundle`, runs `RSCWebpackPlugin({ isServer: false })` scoped to `client/app` to emit the client reference manifest, and injects `jQuery`/`$`/`ActionCable` via `ProvidePlugin`.
- **SSR bundle** (`config/webpack/serverWebpackConfig.js`) → `ssr-generated/server-bundle.js`: single-chunk CommonJS2 (`target: 'node'`, `node: false`) built from `client/app/packs/server-bundle.js` with `RSCWebpackPlugin({ isServer: true })`.
- **RSC bundle** (`config/webpack/rscWebpackConfig.js`) → `ssr-generated/rsc-bundle.js`: built from `client/app/packs/server-bundle.js` with `react-on-rails-rsc/WebpackLoader` (runs before SWC/Babel on raw source), `conditionNames: ['react-server', '...']`, and `'react-dom/server': false`.

`config/shakapacker.yml` temporarily pins `assets_bundler: webpack` (with `config/webpack/bundlerUtils.js` abstracting webpack vs rspack) until upstream rspack RSC plugin support lands (`shakacode/react_on_rails_rsc#29`).

| Env var (checked in order) | Bundle(s) built |
| --- | --- |
| `WEBPACK_SERVE` or `CLIENT_BUNDLE_ONLY` | Client only |
| `SERVER_BUNDLE_ONLY` | SSR only |
| `RSC_BUNDLE_ONLY` | RSC only |
| None | Client + SSR + RSC |

### Pro Node Renderer

Configured in `config/initializers/react_on_rails_pro.rb` and served by `renderer/node-renderer.js` (default `http://localhost:3800`; configurable via `RENDERER_URL`, `RENDERER_HOST`, `RENDERER_PORT`, `RENDERER_WORKERS_COUNT`, `RENDERER_LOG_LEVEL`, `RENDERER_SERVER_BUNDLE_CACHE_PATH`):

- `config.server_renderer = "NodeRenderer"` with `config.renderer_use_fallback_exec_js = false` — SSR/RSC requests raise loudly when the renderer is unavailable instead of falling back to ExecJS.
- `RENDERER_PASSWORD` must match on Rails and Node: both default to `local-dev-renderer-password` in dev/test, while in production `renderer/node-renderer.js` throws at boot if unset and `config/initializers/react_on_rails_pro.rb` still falls back to that default (causing an auth mismatch if Rails lacks the env var).
- `config.enable_rsc_support = true`, `config.rsc_bundle_js_file = "rsc-bundle.js"`, `config.rsc_payload_generation_url_path = "rsc_payload/"`, mounted via `rsc_payload_route` in `config/routes.rb`.
- Keep three VM flags in `renderer/node-renderer.js`: `stubTimers: false` (stubbing `setTimeout` silently hangs React's RSC Flight stream), `additionalContext: { URL, AbortController }` (`react-router-dom`'s `NavLink` needs `URL` during SSR), and `replayServerAsyncOperationLogs: true` (surfaces async Server Component errors).

### Auto-Bundling & Store Registration

- `config/initializers/react_on_rails.rb` sets `components_subdirectory = "ror_components"` and `auto_load_bundle = true`.
- `bin/rails react_on_rails:generate_packs` scans `client/app/**/ror_components/` and emits per-component packs (`client/app/packs/generated/`) plus `client/app/generated/server-bundle-generated.js` (imported by `client/app/packs/server-bundle.js`).
- Redux stores (`routerCommentsStore`, `commentsStore`) are manually registered in `client/app/packs/stores-registration.js`, loaded by both `app/views/layouts/application.html.erb` and `client/app/packs/server-bundle.js`.

### Routes, Stack Variants & Comments Data

| Route(s) | Controller (Layout) | Frontend & Notes |
| --- | --- | --- |
| `/`, `/react-router(/*all)` | `PagesController#index` (`application`) | React + Redux (`routerCommentsStore`) + React Router (`RouterApp.client.jsx` / `RouterApp.server.jsx`), SSR |
| `/server-components` | `PagesController#server_components` (`application`) | RSC streaming demo (`client/app/bundles/server-components/`): `ServerInfo`, `TogglePanel`, `LiveActivity` + `LiveActivityRefresher`, `CommentsFeed` |
| `/rsc_payload/:component_name` | `react_on_rails_pro/rsc_payload#rsc_payload` (none) | Gem-mounted via `rsc_payload_route`; streams length-prefixed NDJSON Flight payloads for named Server Components using request `props` |
| `/no-router` | `PagesController#no_router` (`application`) | React + Redux (`commentsStore`) without React Router (`App`) |
| `/simple` | `PagesController#simple` (`application`) | Client-only React (`SimpleCommentScreen`, `prerender: false`) |
| `/rescript` | `PagesController#rescript` (`application`) | ReScript (`client/app/bundles/comments/rescript/`, `bsconfig.json`, `in-source: true`, `.res.js` output) wrapped by `ReScriptShow/ror_components/RescriptShow.jsx` |
| `/stimulus`, `/comments` | `CommentsController` (`stimulus_layout`) | Stimulus (`client/app/controllers/comments_controller.js` via `client/app/packs/stimulus-bundle.js`, `Turbo.session.drive = false`) + classic Rails CRUD |
| `/horizontal-form`, `/stacked-form`, `/inline-form`, `/comment-list` | `CommentsController` (partial / no layout) | Turbo Frame HTML fragments (`render partial: "comments/turbo/..."`) |

- **Comments DB & Action Cable:** PostgreSQL (`db/schema.rb`, `comments` table). `Comment` (`app/models/comment.rb`) broadcasts via `after_commit` → `CommentRelayJob` → `CommentsChannel` (`stream_from "comments"`, mounted at `/cable`; Redis adapter in dev/prod, `async` in test). `lib/tasks/daily.rake` (`rake daily`) deletes comments older than 24 hours. Keep the historic dev DB name (`react-webpack-rails-tutoria-developmentl`) in `config/database.yml`.

## Conventions

- **Component placement:** Put every React on Rails entry-point component in a `ror_components/` subdirectory under `client/app/` for auto-bundling. Split divergent client/server entry points into `Name.client.jsx` and `Name.server.jsx` (see `RouterApp`). Wrap ReScript entry points with a thin `.jsx` file in `ror_components/` (see `RescriptShow.jsx`).
- **`'use client'` directives:** Put `'use client'` at the top of every non-RSC entry module (`ror_components/` components using hooks/Redux/browser APIs, `client/app/packs/stores-registration.js`, `client/app/packs/stimulus-bundle.js`) and every interactive client component imported by a Server Component (`TogglePanel.jsx`, `LiveActivityRefresher.jsx`). Keep `'use client'` in `stores-registration.js` because `server-bundle.js` is also the RSC entry point. Omit `'use client'` on Server Components (`ServerComponentsPage.jsx`, `LiveActivity.jsx`, `ServerInfo.jsx`, `CommentsFeed.jsx`) so the Server Components themselves do not pull `os`, `lodash`, `marked`, or `sanitize-html` into their generated client pack (shared layout packs such as `NavigationBarApp` and `stimulus-bundle`, plus legacy entries like `SimpleCommentScreen` and `Comment.jsx`, import client-side dependencies independently).
- **RSC data fetching & refetching:** Fetch ActiveRecord data in the Rails controller and pass serializable JSON props to `stream_react_component` inside `stream_view_containing_react_components` (via `include ReactOnRailsPro::Stream` in `PagesController`). For client-driven RSC refetches, use `useRSC().refetchComponent` + `<RSCRoute>` inside a local `<Suspense>` and `<ErrorBoundary>` (see `LiveActivityRefresher.jsx`). `RSC_SUSPENSE_DEMO_DELAY=true` adds artificial Suspense delays (off locally; set to `'true'` in the shared `.controlplane/templates/app.yml` template unless overridden per GVC).
- **Pro package imports:** Import `'react-on-rails-pro'` directly in first-party JS; `commonWebpackConfig.js` aliases exact `'react-on-rails$'` only for third-party packages like `rescript-react-on-rails`.
- **Styling & sanitization:** Tailwind CSS is primary; SCSS Modules use default exports (`namedExport: false`, `exportLocalsConvention: 'camelCase'`) with `client/app/assets/styles/app-variables.scss` globally injected. Sanitize rendered comment HTML with `sanitize-html` (see `CommentsFeed.jsx` and `client/app/bundles/comments/rescript/bindings/SanitizeHtml.res`).
- **Generated assets:** ReScript (`.res.js`), i18n (`client/app/libs/i18n/translations.js`, `default.js`), and packs (`client/app/packs/generated/`, `client/app/generated/server-bundle-generated.js`) are generated — regenerate them via `yarn res:build`, `bin/rails react_on_rails:locale`, and `bin/rails react_on_rails:generate_packs` rather than editing them directly.

## Build, Dev & Conductor Compatibility

Run Ruby, Bundler, Node, Yarn, and git hook-sensitive commands through `bin/conductor-exec` in non-interactive shells (such as Conductor or agent runners) that do not source `.zshrc` and would otherwise pick up system Ruby/Node. When `mise` is installed, it runs `mise exec -- ...` (resolving `.ruby-version` and `.nvmrc` when mise idiomatic version-file support or local mise config is enabled) and falls back to direct execution otherwise (background: [react_on_rails-demos#105](https://github.com/shakacode/react_on_rails-demos/issues/105)).

```bash
# First-time setup (bundle, yarn, db:prepare, locales)
bin/conductor-exec bin/setup --skip-server

# Development stack with HMR (precompiles ReScript + locales, then starts Procfile.dev)
bin/conductor-exec bin/dev

# Local validation script (starts/reuses Node renderer on port 3800, then runs bin/ci;
# bin/ci omits scss_lint — also run `bundle exec rake lint:scss` for SCSS edits)
.agents/shaka/bin/validate

# Check-only targeted checks (SSR/RSC RSpec specs need `yarn build:test` + Node renderer running)
bin/conductor-exec bin/rspec
bin/conductor-exec yarn test:client
bin/conductor-exec bin/rubocop
bin/conductor-exec yarn lint:eslint
bin/conductor-exec yarn prettier --list-different <changed-files> # repo-wide `yarn lint:prettier` flags pre-existing/generated files
bin/conductor-exec bundle exec rake lint:scss

# Auto-fixing / mutating commands (rewrite files in place)
bin/conductor-exec bin/rubocop -a
bin/conductor-exec yarn lint            # runs eslint --fix && prettier --w
bin/conductor-exec bundle exec rake lint # runs build_rescript, rubocop, `yarn lint` (mutates), scss_lint

# Git hook-sensitive commands
bin/conductor-exec git commit -m "message"
```

- **`Procfile.dev` processes (6):** `rescript` (`yarn res:watch`), `rails` (`bundle exec thrust bin/rails server -p 3000`), `wp-client` (`bin/shakapacker-dev-server` on port 3035), `wp-server` (`SERVER_BUNDLE_ONLY=yes bin/shakapacker --watch`), `wp-rsc` (`RSC_BUNDLE_ONLY=yes bin/shakapacker --watch`), and `node-renderer` (`node renderer/node-renderer.js` on port 3800). Run Redis separately as a system service (`brew services start redis`). Prefer `bin/dev` (HMR) or `yarn build:dev` / `yarn build:test` for static builds; the older `Procfile.dev-static-assets` and `Procfile.dev-prod-assets` (`bin/dev static` / `bin/dev prod`) omit `node-renderer` and spawn `redis-server`, so they fail SSR unless you start `node renderer/node-renderer.js` separately and stop system Redis.

## Testing & CI

- **Spec layout:**
  - `spec/requests/` — HTTP, SSR (`server_render_check_spec.rb`), and RSC payload streaming (`server_components_spec.rb`)
  - `spec/system/` — Capybara + custom `:headless_chrome` end-to-end specs (`server_components_demo_spec.rb`, `react_router_demo_spec.rb`, `pages_spec.rb`, comment CRUD)
  - `spec/rescript/`, `spec/stimulus/` — browser specs for `/rescript` and `/stimulus`
  - `spec/initializers/react_on_rails_pro_spec.rb`, `spec/cpflow_review_app_contract_spec.rb` — Pro config and `cpflow` contract specs
  - `client/__tests__/` & `client/app/**/*.spec.js(x)` — Jest unit tests (`yarn test:client`)
- **Running RSpec & CI locally:** `config/initializers/react_on_rails.rb` pins test `generated_assets_dir` to `public/packs`, and `spec/rails_helper.rb` auto-compiles only `:js`/`:server_rendering`-tagged specs. For standalone `bin/rspec`, build test assets with `yarn build:test` and start `node renderer/node-renderer.js` first; `bin/ci` runs setup, RuboCop, ESLint, test asset builds, RSpec, and Jest (requiring PostgreSQL, Chrome, and the renderer running), and `.agents/shaka/bin/validate` manages the renderer automatically. For SCSS edits, also run `bundle exec rake lint:scss` (covered by `lint_test.yml` via `rake lint`, which mutates JS via `yarn lint:prettier --w` rather than failing on formatting).
- **GitHub Actions workflows:** `rspec_test.yml` (`rake ci:rspec` with Postgres, Chrome/Xvfb, and Node renderer), `lint_test.yml` (`rake lint`), `js_test.yml` (`rake ci:js`), and `demo-fleet-smoke.yml` all run on pushes/PRs to `master` (plus weekly schedule for smoke). `claude-code-review.yml` runs on non-draft same-repo PRs.

## Deployment (Control Plane)

- **Workloads & deploy order:** Managed via `cpflow` (`.controlplane/controlplane.yml`, `.controlplane/templates/`, `.controlplane/Dockerfile`; `Procfile` is ignored on Control Plane). `node-renderer`, `rails`, and `daily-task` share one Docker image; `deploy_order` deploys `node-renderer` first (boot-seeding via `react_on_rails_pro:pre_seed_renderer_cache`, port 3800 `protocol: http2` / h2c with `tcpSocket` probes), then `rails` (Thruster on port 3000 with `protocol: http` — keep `http`, because Control Plane's LB speaks HTTP/1.1 to Thruster and `http2` causes 502s) and `daily-task`.
- **Runtime secrets & env vars (see `.env.example` for local defaults):** `.controlplane/templates/app.yml` mounts `REACT_ON_RAILS_PRO_LICENSE` (required in production; optional in dev/test), `RENDERER_PASSWORD`, and `ROLLING_DEPLOY_TOKEN` (paired with `ROLLING_DEPLOY_PREVIOUS_URLS`) via `cpln://secret/{{APP_SECRETS}}.*`. `SECRET_KEY_BASE` (required by Rails 8.1+ in production) is set as an inline placeholder in `app.yml` for test apps and must be configured per persistent staging/production GVC (see `.controlplane/readme.md`).
- **Triggers:**
  - **Review apps** (`qa-react-webpack-rails-tutorial-<PR>`): an `OWNER`/`MEMBER`/`COLLABORATOR` comments exactly `+review-app-deploy` on a same-repo PR (caller-side `author_association` filter; the reusable `cpflow` workflow verifies current repository permission before privileged work; subsequent pushes redeploy once provisioned; fork PR heads are skipped). Delete with `+review-app-delete` or by closing the PR; `+review-app-help` prints command help (`.github/workflows/cpflow-review-app-help.yml` also posts help on PR open).
  - **Staging:** auto-deploys on push to `master` (`.github/workflows/cpflow-deploy-staging.yml`).
  - **Production:** manual `workflow_dispatch` on `.github/workflows/cpflow-promote-staging-to-production.yml` (`confirm_promotion: "promote"`), gated by the protected `production` GitHub Environment (`CPLN_TOKEN_PRODUCTION`).
- For Control Plane bootstrap, template updates, or `cpflow` version upgrades (all `cpflow-*` workflow SHA pins and the `cpflow` gem must move together), read `.controlplane/readme.md`. Require explicit authorization before dispatching deployments.

## Working Rules

- When asked to address PR review comments, follow `prompts/address-review.md` (authoritative for all agents; it handles paginated comments, issue comments, and resolved-thread filtering).
- Keep `AGENTS.md` as the single source of truth; `CLAUDE.md` imports `@AGENTS.md`.
- Run Ruby, Bundler, Node, Yarn, and git hook-sensitive commands through `bin/conductor-exec`.

## Shaka configuration

Before acting on this repository's Shaka settings:

- Confirm the repository with `gh repo view --json owner,visibility,defaultBranchRef`. Where
  GitHub refuses GraphQL, use the trusted installed `shaka repo view OWNER/REPO` instead.
- Resolve the default branch to its current commit, `SHA`. Load and validate the
  settings with the trusted installed `shaka seam check --root . --ref SHA` command.
  Without `--ref`, the command grants no policy or merge authority.
- Run the fixed command paths it reports from the candidate checkout. Inspect any
  candidate change to those commands before running them, and never rebuild their
  behavior from prose.
- `shaka seam check --root . --local` checks the checkout's syntax only and grants
  no policy.

`AGENTS.md` keeps the boundaries only a person can set.
