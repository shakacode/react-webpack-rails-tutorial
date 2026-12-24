# Testing cpflow GitHub Actions Changes

Generic reusable-workflow behavior belongs upstream in the
[`control-plane-flow` CI automation guide](https://github.com/shakacode/control-plane-flow/blob/v6.4.0/docs/ci-automation.md).
Use this repo note only as the canary checklist for
`react-webpack-rails-tutorial`.

## Local Checks

Install the pinned dependencies, then validate the review-app callers and the
generated workflows:

```sh
bin/conductor-exec bundle check
bin/conductor-exec bundle exec rspec spec/cpflow_review_app_contract_spec.rb
bin/conductor-exec bin/test-cpflow-github-flow bundle exec cpflow
```

cpflow generates `bin/test-cpflow-github-flow`; do not edit it. It ends by
running `bin/test-cpflow-github-flow-custom`, which holds this repo's own checks:
the review-app caller contract and the renderer resources and probes.

The readiness check at the start queries public package registries. To skip it,
pass `true` in place of the cpflow command:

```sh
bin/conductor-exec bin/test-cpflow-github-flow true
```

Neither form contacts the deployment platform, proves an image builds, or proves
deployment readiness.

The full helper requires `actionlint` on `PATH` in addition to the installed
Ruby bundle. Ordinary RSpec contract tests need only Ruby and the bundle; they
exercise the pure-Ruby validator, not the external lint executable. Run the full
helper separately when validating workflow changes.

## Pinned Release

Every cpflow workflow, the promotion job's cpflow actions, its `.cpflow` source
checkout, and the local CLI use cpflow **6.4.0**, pinned to
`497a9ba73bdf627904c0ace8ccc741cc722b94b4` with a readable `v6.4.0` comment.

`bin/check-cpflow-review-app-contract` compares the review-app deploy and delete
callers with the templates in the installed 6.4.0 gem, without loading cpflow
code. It fails when a caller's triggers, permissions, guards, or secrets differ.

The repository variables `REVIEW_APP_PREFIX` and `CPLN_ORG_STAGING` must stay
set: they take precedence over the prefix and org in the pull request's
`controlplane.yml`. The deploy caller also maps the optional
`REVIEW_APP_DOCKER_BUILD_SECRETS` secret, which this repo does not define. A
pull request's Dockerfile can read it during the build, so only ever store
review-grade values there.

Leave `CPFLOW_VERSION` unset for these SHA-pinned callers: upstream builds the
CLI from the same pinned source. The variable-based RubyGems override requires
a release-tag ref and cannot be combined with a commit SHA.

## Upgrading cpflow

1. Compare each `cpflow-*.yml` workflow with the template from the current
   release and note this repo's changes.
2. Update the `cpflow` pin in `Gemfile` and the lockfile.
3. Regenerate by name, because a plain update keeps the old workflow files:

   ```sh
   bin/conductor-exec bundle exec cpflow update-github-actions --staging-branch master \
     --workflows $(cd .github/workflows && ls cpflow-*.yml)
   bin/conductor-exec bin/pin-cpflow-github-ref --version vX.Y.Z <40-character-commit-sha>
   ```

4. Restore this repo's changes:
   - `cpflow-promote-staging-to-production.yml` loads cpflow's actions as
     `shakacode/control-plane-flow/.github/actions/NAME@SHA`, not from
     `./.cpflow`. The pin helper does not update these refs.
   - `.github/cpflow-help.md` describes this app's setup, and the help command
     posts it on pull requests.
5. Update the release constants in `bin/check-cpflow-review-app-contract` and
   `spec/cpflow_review_app_contract_spec.rb`, and the versions in these docs.
6. Run the local checks above.

## Review App Canary

Deployment requires explicit authorization. A push is not unconditionally safe:
the released workflow deploys existing apps, and its intent reconciliation can
honor a newer accepted manual request even if the app was previously absent.
Before any publication under a no-deployment constraint, verify fresh app
absence and the absence of competing accepted intents or queued/running work;
otherwise hold publication. PR body edits alone are not a deploy trigger.

An absent app with a reconciled `pull_request` intent skips creation/build/deploy
and reports `image_built=false`; this is a skip, not a successful canary. The
cross-operation handoff targets default-branch wrappers, so validating a branch
alone does not prove end-to-end deploy/delete reconciliation before merge.

The 5.3.0 integration repair does not establish the cause of the previously
observed active runner with no replica. The existing resource/deadline settings
are preserved; that platform failure remains unresolved until separately
authorized evidence establishes its cause.

1. Open or reuse a same-repository PR.
2. Comment exactly `+review-app-deploy`.
3. Confirm the deploy job checks out the expected upstream Control Plane Flow
   source selected by the generated wrapper's `uses:` ref.
4. Confirm `Setup environment`, `Check if review app exists`,
   `Build Docker image`, and `Deploy to Control Plane` all pass.
5. Open the review-app URL from the PR comment and verify it returns HTTP 200.

Comment-triggered workflows run from the repository default branch. If you are
testing edits to a workflow file before merging, manually dispatch the PR branch
workflow:

```sh
gh workflow run cpflow-deploy-review-app.yml --ref <branch> -f pr_number=<pr-number>
```

## Troubleshooting Signals

### Live Production Does Not Match Its Recorded Release

Promotion stops before changing production when the commit of the newest
`production-*` release differs from the commit in the live image tag. Releases
made before the 6.4.0 upgrade can differ, because their tags point at whatever
`master` was when the release was created. A promotion whose release job failed
leaves the same mismatch. Publish a release for the live commit
as described in
[Recover a missing or stale production release record](https://github.com/shakacode/control-plane-flow/blob/v6.4.0/docs/ci-automation.md#recover-a-missing-or-stale-production-release-record),
then promote again.

### Token Format Error

```text
ERROR: Unknown API token format. Please re-run 'cpln profile login' or set the correct CPLN_TOKEN env variable.
```

The workflow can read `CPLN_TOKEN_STAGING`, but the secret value is not a valid
Control Plane service-account token. Rotate the GitHub secret and rerun the
deploy.

### No Deploy After Push

Pushes redeploy only after the review app already exists. Create the first one
with an exact `+review-app-deploy` PR comment.

### No Visible Workflow Changes

Comment-triggered runs use workflow files from `master`. For PR-branch workflow
edits, use `workflow_dispatch` as shown above or merge first and test with a
real review-app deploy.
