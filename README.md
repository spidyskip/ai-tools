# Plugin marketplace

Requires Node.js 24. Run commands from the repository root; no dependencies
or installation steps are needed.
Keep the paths quoted as shown: on Windows, these commands work in both
PowerShell and Git Bash. Git Bash strips unquoted backslashes.

## Marketplace catalog

| Plugin | Version | Features | Included skills |
| --- | --- | --- | --- |
| [frontend-toolkit](plugins/frontend-toolkit/README.md) | 0.1.0 | Frontend design, icons, SEO, and Payload CMS workflows | [Agentic SEO](skills/Agentic-SEO-Skill/SKILL.md), [Iconify](skills/iconify-skill/SKILL.md), [Impeccable](skills/impeccable/SKILL.md), [Payload](skills/payload/SKILL.md) |

Keep one row per plugin, updating its version, features, and skills as the
marketplace changes.

Skills are referenced, not copied; this bundle requires the full repository
checkout. The tested Copilot CLI does not discover its `.github/plugin.json`
manifest. See the [plugin README](plugins/frontend-toolkit/README.md) for details.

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

Plugin bundles use Copilot's plugin manager instead. After the catalog is
published and the bundle has a client-compatible layout, the standard
marketplace installation commands are:

```powershell
copilot plugin marketplace add spidyskip/plugins-marketplace
copilot plugin install frontend-toolkit@spidyskip-marketplace
```

**Current limitation:** the tested CLI does not load this bundle's
`.github/plugin.json` manifest, and a plugin-directory-only installation
would omit its referenced repository-level skills. Use the individual
skill installation commands above for now.

References: [Skills CLI](https://github.com/vercel-labs/skills#install-a-skill)
and [gh skill install](https://cli.github.com/manual/gh_skill_install).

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

## Validate

```powershell
node ".\scripts\validate-plugins.mjs"
```

Checks this repository's template convention:

- Valid marketplace JSON with a name, owner name, and plugins array.
- Every directory directly under `plugins/` is registered exactly once.
- Plugin sources are relative to `metadata.pluginRoot` when configured,
  or to the repository root otherwise. Each must resolve to `plugins/<name>`.
- Each plugin has a manifest with non-empty name, description, and
  version fields matching its marketplace entry, and a non-empty README.
- Scaffolded plugins use a root `plugin.json` with the Agent Plugins 1.0.0
  schema, a name matching their directory, and at least one skill directory.
  Every directory directly under its `skills/` has a non-empty `SKILL.md`.
- Shared-skill bundles use `.github/plugin.json` without `$schema` and a
  non-empty `skills` array. Every reference must use `../../skills/<name>`
  to point directly inside the repository's `skills/` directory, without
  duplicates or directory symlinks, and contain a non-empty `SKILL.md`.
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
the script tests on pushes, pull requests, and manual dispatch.

## Test the scripts

```powershell
node --test ".\scripts\plugins.test.mjs"
```

Tests create temporary marketplaces and remove them afterward.
