# Plugin marketplace

Requires Node.js 24. Run commands from the repository root; no dependencies
or installation steps are needed.
Keep the paths quoted as shown: on Windows, these commands work in both
PowerShell and Git Bash. Git Bash strips unquoted backslashes.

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

Edit the generated manifest, README, and example skill. Keep the plugin's
description and version synchronized with its marketplace entry.

## Validate

```powershell
node ".\scripts\validate-plugins.mjs"
```

Checks this repository's template convention:

- Valid marketplace JSON with a name, owner name, and plugins array.
- Every directory directly under `plugins/` is registered exactly once.
- Each entry points to its matching local directory using
  `./plugins/<name>` or `plugins/<name>`, relative to the repository root.
- Each plugin has a root `plugin.json` using the Agent Plugins 1.0.0 schema,
  with non-empty name, description, and version fields. Its name matches the
  directory and entry; its description and version match the entry.
- Each plugin has a non-empty README and at least one skill directory.
  Every directory directly under its `skills/` has a non-empty `SKILL.md`.

This is a structure check, not a full JSON Schema or skill-content validator.
An empty marketplace is valid. These scripts support local plugins under
`plugins/` only; `metadata.pluginRoot` must be `./plugins` or omitted.
Symlinked plugin directories and skill entries are rejected. Standalone
repository skills and files such as `plugins/external.json` are untouched.

Validation errors are printed to stderr with exit code 1.
[GitHub Actions](.github/workflows/validate-plugins.yml) runs validation and
the script tests on pushes, pull requests, and manual dispatch.

## Test the scripts

```powershell
node --test ".\scripts\plugins.test.mjs"
```

Tests create temporary marketplaces and remove them afterward.
