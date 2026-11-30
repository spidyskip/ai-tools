# Frontend toolkit

On `main`, the source manifest selects these canonical repository skills:

- [Agentic SEO](../../skills/Agentic-SEO-Skill/SKILL.md)
- [Iconify](../../skills/iconify-skill/SKILL.md)
- [Impeccable](../../skills/impeccable/SKILL.md)
- [Payload](../../skills/payload/SKILL.md)

The [.github/plugin.json](.github/plugin.json) manifest uses `./skills/<name>`
paths on both branches. The separate publishing workflow runs on pushes to
`main`, copying the selected root-level skill directories and their supporting
files into this plugin's `skills/` directory on `marketplace`. The manifest
itself stays unchanged.

Install from `marketplace`, not `main`. See the repository's
[installation instructions](../../README.md#plugin-bundles). Update the
canonical skills and source manifest on `main`; the publishing workflow
maintains the copies automatically.
