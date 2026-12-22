# Plugin marketplace

Requires Node.js 24. Run commands from the repository root; no dependencies
or installation steps are needed.
Keep the paths quoted as shown: on Windows, these commands work in both
PowerShell and Git Bash. Git Bash strips unquoted backslashes.

## Marketplace catalog

| Plugin | Version | Features | Included skills |
| --- | --- | --- | --- |
| [frontend-toolkit](plugins/frontend-toolkit/README.md) | 0.1.0 | Frontend design, icons, SEO, and Payload CMS workflows | [Agentic SEO](skills/Agentic-SEO-Skill/SKILL.md), [Iconify](skills/iconify-skill/SKILL.md), [Impeccable](skills/impeccable/SKILL.md), [Payload](skills/payload/SKILL.md) |
| [impeccable](https://github.com/pbakaus/impeccable) | 4.13.20 | External: design fluency with 24 commands and anti-pattern detection | [upstream skills](https://github.com/pbakaus/impeccable/tree/main/plugin/skills) |
| [superpowers](https://github.com/obra/superpowers) | 7.1.0 | External: TDD, debugging, collaboration patterns, and proven techniques | [upstream skills](https://github.com/obra/superpowers/tree/main/skills) |

Keep one row per plugin, updating its version, features, and skills as the
marketplace changes.

`main` contains the source skills at the repository root, without copies inside
the frontend toolkit plugin. The generated `marketplace` branch contains the
installable bundles. See [Publishing](#publishing) for how they are built.

## Installation

Run skill installation commands from the project where you want to use the
skills. Choose either `npx skills` (requires Node.js) or a recent GitHub CLI
with `gh skill` support. Both install skills, not plugin bundles; installing
skills into a consuming project does not change this marketplace's source
layout.

### Skills with npx

Install the four frontend toolkit skills for GitHub Copilot:

```powershell
npx skills add spidyskip/plugins-marketplace --skill seo iconify-skill impeccable payload --agent github-copilot
```

For just one skill, keep only its name after `--skill`. Agentic SEO's skill
name is `seo`, not its directory name `Agentic-SEO-Skill`.
Installation defaults to the current project; add `-g` for user-wide access.

### Skills with GitHub CLI

Install individual skills by their repository paths:

```powershell
gh skill install spidyskip/plugins-marketplace skills/Agentic-SEO-Skill --agent github-copilot
gh skill install spidyskip/plugins-marketplace skills/iconify-skill --agent github-copilot
gh skill install spidyskip/plugins-marketplace skills/impeccable --agent github-copilot
gh skill install spidyskip/plugins-marketplace skills/payload --agent github-copilot
```

Run only the commands for the skills you need. The default scope is the
current project; add `--scope user` for user-wide access. For private
repositories, authenticate with `gh auth login` using an account with access.

### Plugin bundles

Install plugin bundles from the **`marketplace` branch**, not `main`.
After the first successful publishing run, configure this marketplace in
VS Code's user settings:

```json
{
  "chat.plugins.marketplaces": [
    "spidyskip/plugins-marketplace#marketplace"
  ]
}
```

Preserve any other configured marketplaces. Open **Chat: Open Customizations**,
browse the marketplace, and install `frontend-toolkit`. If the marketplace was
previously registered from `main`, replace that source and refresh it before
reinstalling the plugin. Start a fresh session to load its skills.

For Copilot CLI, you can register a local checkout of the generated branch:

```powershell
git clone --branch marketplace --single-branch https://github.com/spidyskip/plugins-marketplace.git plugin-marketplace-install
copilot plugin marketplace add ".\plugin-marketplace-install"
copilot plugin install frontend-toolkit@spidyskip-marketplace
```

Update that checkout with `git pull` before refreshing the local marketplace.

References: [Skills CLI](https://github.com/vercel-labs/skills#install-a-skill)
and [gh skill install](https://cli.github.com/manual/gh_skill_install).
VS Code supports branch selection with the
[`owner/repo#ref` marketplace format](https://code.visualstudio.com/docs/agents/reference/agent-plugin-reference#_marketplace-source-formats).

## Publishing

The separate [Publish marketplace](.github/workflows/publish-marketplace.yml)
workflow runs on pushes to `main`. It copies the skills declared in each
plugin's manifest and publishes the resulting snapshot to `marketplace`.

Manifest paths are **`./skills/<name>` on both branches**. For example:

```text
plugin.json entry: ./skills/payload
copy from main:   skills/payload/
copy destination: plugins/frontend-toolkit/skills/payload/
```

The workflow does not rewrite, move, or replace manifests. It copies complete
selected skill directories, including supporting files, without bundling
unselected skills. If a selected skill is absent from the shared `skills/`
folder, it emits a warning and keeps the existing plugin-local skill unchanged.
This allows private skills to live only inside a plugin. A skill missing or
invalid in both locations still fails validation. When a shared source exists,
it is copied as before.

Scaffolded plugins that already contain their own skills are left unchanged.
Nested `.git` metadata is excluded; symbolic links inside selected skills fail
the copy.

The published tree is built fresh from `main`, so removed plugins and deselected
copies disappear. The canonical root `skills/` tree remains on both branches.
Git LFS content is fetched before copying.

Edit source skills and plugin selections **only on `main`**. Do not edit
`marketplace` manually: it is generated and its tree is replaced on each publish.
Publishing is serialized; stale main snapshots are skipped, and non-fast-forward
pushes fail instead of force-pushing. Identical snapshots do not create extra
commits. Pull requests and other branches never trigger this workflow.

Only the publishing workflow has `contents: write`, using the checkout's
`GITHUB_TOKEN`; no new secrets are required. Repository rules must allow that
token to create and update `marketplace`. The token's pushes do not trigger
another workflow run.

For local packaging checks, run the builder **only in a disposable checkout**:

```powershell
node ".\scripts\build-marketplace.mjs"
```

It only adds skill copies to that checkout; it does not change manifests or
push anything.
`publish-marketplace.mjs` is intended for CI: it requires a clean checkout of
the current `origin/main`, generates the bundle, and pushes only `marketplace`.

## Scaffold a plugin

```powershell
node ".\scripts\scaffold-plugin.mjs" my-plugin
```

Creates this template and registers it in
[marketplace.json](.github/plugin/marketplace.json):

```text
plugins/
  my-plugin/
    plugin.json
    README.md
    skills/
      example/
        SKILL.md
```

Names use lowercase letters, digits, and single hyphens, with a maximum of
64 characters. Existing directories and registrations are never overwritten.
The existing marketplace must pass validation before scaffolding.
Generated source paths are relative to `metadata.pluginRoot` when configured,
or to the repository root otherwise.

Edit the generated manifest, README, and example skill. Keep the plugin's
description and version synchronized with its marketplace entry.

## Add an external plugin

External plugins live in their own GitHub repositories and are referenced from
[marketplace.json](.github/plugin/marketplace.json) with an object `source`.
They have no directory under `plugins/`, and the publishing workflow does not
copy or bundle their files; clients fetch them directly from the source
repository at install time.

Add an entry to the `plugins` array:

```json
{
  "name": "superpowers",
  "description": "Core skills library: TDD, debugging, collaboration patterns.",
  "version": "7.1.0",
  "source": { "source": "github", "repo": "obra/superpowers" }
}
```

When the plugin is a subdirectory of its repository, add a `path`:

```json
{
  "name": "impeccable",
  "description": "Design fluency for frontend development.",
  "version": "4.13.20",
  "source": { "source": "github", "repo": "pbakaus/impeccable", "path": "plugin" }
}
```

Supported external source types are `github` (`repo` in `owner/name` form,
optional `path`, `ref`, and `sha`), `git-subdir` (`url` and `path`), and `url`
(a git URL ending in `.git`). Pin `sha` to a full 40-character commit hash for
reproducible installs. Keep `name`, `description`, and `version` synchronized
with the upstream `plugin.json` so the catalog stays accurate. Validation
rejects an external entry that also has a local `plugins/<name>` directory.

## Validate

```powershell
node ".\scripts\validate-plugins.mjs" --source
```

Checks this repository's template convention:

- Valid marketplace JSON with a name, owner name, and plugins array.
- Every directory directly under `plugins/` is registered exactly once.
- External entries use a supported object `source` (`github`, `git-subdir`,
  or `url`) with the required fields, and have no local `plugins/<name>`
  directory.
- Plugin sources are relative to `metadata.pluginRoot` when configured,
  or to the repository root otherwise. Each must resolve to `plugins/<name>`.
- Each plugin has a manifest with non-empty name, description, and
  version fields matching its marketplace entry, and a non-empty README.
- Scaffolded plugins use a root `plugin.json` with the Agent Plugins 1.0.0
  schema, a name matching their directory, and at least one skill directory.
  Every directory directly under its `skills/` has a non-empty `SKILL.md`.
- Bundle manifests use `.github/plugin.json` without `$schema` and a non-empty
  `skills` array containing `./skills/<name>` paths. With `--source`, those
  declarations are checked against the canonical repository `skills/` tree
  when the shared skill exists, or against the plugin-local directory otherwise.
  Without `--source`, the validator requires the copies inside each plugin.
  Each selected skill must contain a non-empty `SKILL.md`, without duplicate
  paths or directory symlinks. Legacy `../../skills/<name>` references remain
  supported by validation, but the copying workflow requires `./skills/<name>`.
  Unselected skills are not validated.

This is a structure check, not a full JSON Schema or skill-content validator.
An empty marketplace is valid when no plugins exist. These scripts support
local plugins under `plugins/`. Supported source conventions are:

| `metadata.pluginRoot` | Plugin `source` |
| --- | --- |
| `./plugins` (current configuration) | `./<name>` |
| Omitted, `.`, or `./` | `./plugins/<name>` |

Combining `pluginRoot: "./plugins"` with `source: "./plugins/<name>"`
prefixes the directory twice, producing `plugins/plugins/<name>` and a
"Plugin source directory not found" error. Refresh the marketplace after
publishing a catalog fix to replace cached metadata.

Symlinked plugin directories and skill entries
are rejected. Existing skill content and files such as `plugins/external.json`
are untouched.

Validation errors are printed to stderr with exit code 1.
[GitHub Actions](.github/workflows/validate-plugins.yml) runs validation and
the script tests on pushes, pull requests, and manual dispatch. This workflow
does not publish; [publishing](.github/workflows/publish-marketplace.yml) is
independent and runs only on pushes to `main`.

## Test the scripts

```powershell
node --test ".\scripts\plugins.test.mjs"
```

Tests create temporary marketplaces and local Git remotes, then remove them.
They never publish to GitHub.
