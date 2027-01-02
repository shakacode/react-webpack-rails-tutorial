# react-webpack-rails-tutorial

React on Rails Pro demo app: Rails 8 + React 19 + Redux + React Router + React Server Components (RSC) + Tailwind CSS + SCSS Modules + ReScript + Stimulus/Turbo + Action Cable, served through Thruster and rendered via the React on Rails Pro Node Renderer. Check `Gemfile`/`Gemfile.lock`, `package.json`/`yarn.lock`, `.ruby-version`, and `.nvmrc` for exact dependency and runtime pins (this repo uses Yarn 1.x, not pnpm).

## Architecture Map

### Bundles & Webpack Dispatch

`config/webpack/webpackConfig.js` composes three bundles from `config/webpack/commonWebpackConfig.js` (SWC transpiler; `client/app` source root):

- **Client** (`clientWebpackConfig.js` → `public/packs/`): browser JS + HMR, omits `server-bundle`, emits the RSC client reference manifest.
- **SSR** (`serverWebpackConfig.js` → `ssr-generated/server-bundle.js`): single-chunk CommonJS2 (`target: 'node'`, `node: false`) from `client/app/packs/server-bundle.js`.
- **RSC** (`rscWebpackConfig.js` → `ssr-generated/rsc-bundle.js`): same entry with `react-on-rails-rsc/WebpackLoader` (runs before SWC/Babel on raw source), `react-server` condition, and `'react-dom/server': false`.

`config/shakapacker.yml` temporarily pins `assets_bundler: webpack` (abstracted by `config/webpack/bundlerUtils.js`) until upstream rspack RSC plugin support lands (`shakacode/react_on_rails_rsc#29`).

| Env var (checked in order) | Bundle(s) built |
| --- | --- |
| `WEBPACK_SERVE` or `CLIENT_BUNDLE_ONLY` | Client only |
| `SERVER_BUNDLE_ONLY` | SSR only |
| `RSC_BUNDLE_ONLY` | RSC only |
| None | Client + SSR + RSC |

### Pro Node Renderer

Configured in `config/initializers/react_on_rails_pro.rb` and served by `renderer/node-renderer.js` (default `http://localhost:3800`; see `.env.example` for `RENDERER_*` env vars):

- `server_renderer = "NodeRenderer"` with `renderer_use_fallback_exec_js = false` — SSR/RSC raises loudly when the renderer is down instead of falling back to ExecJS.
- `RENDERER_PASSWORD` must match both sides: dev/test default to `local-dev-renderer-password`; in production `renderer/node-renderer.js` throws at boot if unset while `config/initializers/react_on_rails_pro.rb` falls back to that default (causing an auth mismatch if unset on Rails).
- `enable_rsc_support = true` (`rsc_bundle_js_file = "rsc-bundle.js"`, `rsc_payload_generation_url_path = "rsc_payload/"`, mounted via `rsc_payload_route` in `config/routes.rb`).
- Preserve three VM flags in `renderer/node-renderer.js`: `stubTimers: false` (stubbing `setTimeout` silently hangs RSC Flight streams), `additionalContext: { URL, AbortController }` (`NavLink` SSR), and `replayServerAsyncOperationLogs: true` (surfaces async Server Component errors).

### Auto-Bundling, Stores & Routes

- **Auto-bundling** (`config/initializers/react_on_rails.rb`): `components_subdirectory = "ror_components"`, `auto_load_bundle = true`. `bin/rails react_on_rails:generate_packs` scans `client/app/**/ror_components/` to emit per-component packs (`client/app/packs/generated/`) and `client/app/generated/server-bundle-generated.js` (imported by `client/app/packs/server-bundle.js`).
- **Stores:** Redux stores (`routerCommentsStore`, `commentsStore`) are registered manually in `client/app/packs/stores-registration.js`.
- **Stack variants & routes** (see `config/routes.rb` for the full route list):
  - `/` & `/react-router(/*all)` (`PagesController#index`): React + Redux + React Router SSR (`RouterApp.client.jsx` / `RouterApp.server.jsx`).
  - `/server-components` (`PagesController#server_components`): RSC streaming demo (`client/app/bundles/server-components/`).
  - `/rsc_payload/:component_name` (`react_on_rails_pro/rsc_payload#rsc_payload`, layoutless): gem-mounted `rsc_payload_route` streaming length-prefixed NDJSON Flight payloads using request `props`.
  - `/no-router` & `/simple` (`PagesController`): Redux without Router (`App`) and client-only React (`SimpleCommentScreen`, `prerender: false`).
  - `/rescript` (`PagesController#rescript`): ReScript (`client/app/bundles/comments/rescript/`, `bsconfig.json`) wrapped in `ReScriptShow/ror_components/RescriptShow.jsx`.
  - `/stimulus` & `/comments` (`CommentsController`, `stimulus_layout`): Stimulus (`client/app/controllers/comments_controller.js` via `stimulus-bundle.js`, `Turbo.session.drive = false`) + classic CRUD; the form and list endpoints (`/*-form`, `/comment-list`) render layoutless Turbo Frame partials.
- **Comments DB & Action Cable:** PostgreSQL (`db/schema.rb`, `comments` table; keep historic dev DB name `react-webpack-rails-tutoria-developmentl` in `config/database.yml`). `Comment` (`app/models/comment.rb`) broadcasts via `after_commit` → `CommentRelayJob` → `CommentsChannel` (`/cable`; Redis in dev/prod, `async` in test). `lib/tasks/daily.rake` (`rake daily`) deletes comments older than 24 hours.

## Conventions

- **Component placement:** Put React on Rails entry points in `client/app/**/ror_components/` for auto-bundling; split divergent client/server entries as `Name.client.jsx` / `Name.server.jsx` (`RouterApp`) and wrap ReScript entries in a thin `.jsx` file (`RescriptShow.jsx`).
- **`'use client'` directives:** Add `'use client'` to every non-RSC entry module, `stores-registration.js` (loaded by `server-bundle.js`, which is also the RSC entry), `stimulus-bundle.js`, and interactive client components imported by Server Components (`TogglePanel.jsx`, `LiveActivityRefresher.jsx`). Omit it on Server Components (`ServerComponentsPage.jsx`, `LiveActivity.jsx`, `ServerInfo.jsx`, `CommentsFeed.jsx`) so they do not pull `os`, `lodash`, `marked`, or `sanitize-html` into their generated client pack (shared layout packs like `NavigationBarApp` and `stimulus-bundle`, plus legacy entries like `SimpleCommentScreen` and `Comment.jsx`, import client deps independently).
- **RSC data fetching & refetching:** Fetch ActiveRecord data in the Rails controller and pass JSON props to `stream_react_component` inside `stream_view_containing_react_components` (`include ReactOnRailsPro::Stream`). Client-driven refetches use `useRSC().refetchComponent` + `<RSCRoute>` inside local `<Suspense>` and `<ErrorBoundary>` (`LiveActivityRefresher.jsx`). `RSC_SUSPENSE_DEMO_DELAY=true` adds artificial Suspense delays (off locally; set in `.controlplane/templates/app.yml`).
- **Pro imports, styling & sanitization:** Import `'react-on-rails-pro'` directly in first-party JS (`commonWebpackConfig.js` aliases exact `'react-on-rails$'` only for third-party packages like `rescript-react-on-rails`). Tailwind CSS is primary; SCSS Modules use default exports (`namedExport: false`). Sanitize rendered comment HTML with `sanitize-html`.
- **Generated files:** Regenerate `.res.js` (`yarn res:build`), i18n (`bin/rails react_on_rails:locale`), and packs (`bin/rails react_on_rails:generate_packs`) instead of hand-editing generated output.

## Build, Dev & Conductor Compatibility

Run Ruby, Bundler, Node, Yarn, and git hook-sensitive commands through `bin/conductor-exec` in non-interactive shells (such as Conductor or agent runners) that skip `.zshrc` and would otherwise pick up system Ruby/Node. When `mise` is installed, it runs `mise exec -- ...` (resolving `.ruby-version` and `.nvmrc` when idiomatic version-file support or local mise config is enabled) and falls back to direct execution otherwise ([react_on_rails-demos#105](https://github.com/shakacode/react_on_rails-demos/issues/105)).

```bash
# Setup and HMR dev stack (bin/dev precompiles ReScript + locales, then starts Procfile.dev)
bin/conductor-exec bin/setup --skip-server
bin/conductor-exec bin/dev

# Local CI script (starts/reuses Node renderer on :3800, runs bin/ci; omits scss_lint)
.agents/shaka/bin/validate

# Check-only targeted checks (standalone bin/rspec needs `yarn build:test` + Node renderer)
bin/conductor-exec bin/rspec
bin/conductor-exec yarn test:client
bin/conductor-exec bin/rubocop
bin/conductor-exec yarn lint:eslint
bin/conductor-exec yarn prettier --list-different <changed-files> # repo-wide `yarn lint:prettier` flags pre-existing/generated files
bin/conductor-exec bundle exec rake lint:scss

# Mutating / auto-fix commands (rewrite files in place)
bin/conductor-exec bin/rubocop -a
bin/conductor-exec yarn lint            # eslint --fix && prettier --w
bin/conductor-exec bundle exec rake lint # build_rescript, rubocop, `yarn lint` (mutates), scss_lint

bin/conductor-exec git commit -m "message"
```

- **`Procfile.dev` (6 processes):** `rescript`, `rails` (Thruster :3000), `wp-client` (HMR :3035), `wp-server` (`SERVER_BUNDLE_ONLY=yes`), `wp-rsc` (`RSC_BUNDLE_ONLY=yes`), and `node-renderer` (:3800). Run Redis separately (`brew services start redis`). Prefer `bin/dev` or `yarn build:dev` / `yarn build:test`; the older `Procfile.dev-static-assets` and `Procfile.dev-prod-assets` omit `node-renderer` and spawn `redis-server`, breaking SSR unless adjusted.

## Testing & CI

- **Specs:** `spec/requests/` (HTTP, SSR, RSC payload streaming), `spec/system/` (Capybara + `:headless_chrome`), `spec/rescript/`, `spec/stimulus/`, `spec/initializers/react_on_rails_pro_spec.rb`, `spec/cpflow_review_app_contract_spec.rb`, and Jest (`client/__tests__/`, `client/app/**/*.spec.js(x)`).
- **Local run caveats:** `config/initializers/react_on_rails.rb` pins test `generated_assets_dir` to `public/packs`, and `spec/rails_helper.rb` auto-compiles only `:js`/`:server_rendering`-tagged specs. Standalone `bin/rspec` needs `yarn build:test` and `node renderer/node-renderer.js`; `bin/ci` runs setup, RuboCop, ESLint, test builds, RSpec, and Jest (requiring PostgreSQL, Chrome, and the renderer); `.agents/shaka/bin/validate` manages the renderer. For SCSS edits, also run `bundle exec rake lint:scss` (`lint_test.yml` runs mutating `rake lint`).
- **GitHub Actions (`.github/workflows/`):** `rspec_test.yml`, `lint_test.yml`, `js_test.yml`, `demo-fleet-smoke.yml`, and `claude-code-review.yml` (check workflow files for exact triggers and filters).

## Deployment (Control Plane)

- **Workloads & deploy order:** Managed via `cpflow` (`.controlplane/controlplane.yml`, `.controlplane/templates/`, `.controlplane/Dockerfile`; `Procfile` is ignored). `deploy_order` deploys `node-renderer` first (boot-seeded, port 3800 `protocol: http2` / h2c), then `rails` (Thruster port 3000 `protocol: http` — keep `http`, because Control Plane's LB speaks HTTP/1.1 and `http2` causes 502s) and `daily-task`.
- **Secrets (see `.env.example` and `.controlplane/readme.md`):** `.controlplane/templates/app.yml` mounts `REACT_ON_RAILS_PRO_LICENSE` (required in production; optional in dev/test), `RENDERER_PASSWORD`, and `ROLLING_DEPLOY_TOKEN` via `cpln://secret/{{APP_SECRETS}}.*`. `SECRET_KEY_BASE` is an inline placeholder in `app.yml` for test apps and must be configured per persistent staging/production GVC.
- **Triggers:** Comment `+review-app-deploy` on a same-repo PR for a review app (`qa-react-webpack-rails-tutorial-<PR>`; caller filters `OWNER`/`MEMBER`/`COLLABORATOR` and the reusable workflow verifies repository permission; once provisioned, subsequent PR pushes redeploy automatically; fork PRs skipped; `+review-app-delete` or PR close removes it). Staging auto-deploys on push to `master`; production promotes via manual `workflow_dispatch` on `cpflow-promote-staging-to-production.yml` (`production` GitHub Environment).
- Read `.controlplane/readme.md` before bootstrapping apps, editing templates, or upgrading `cpflow` (gem and workflow SHA pins must move together). Require explicit authorization before dispatching deployments, and under a no-deployment constraint follow the publication guard in `.controlplane/docs/testing-cpflow-github-actions.md` before pushing.

## Working Rules

- When asked to address PR review comments, follow `prompts/address-review.md` (authoritative for all agents; handles paginated comments, issue comments, and resolved-thread filtering).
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
