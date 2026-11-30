# Frontend toolkit

The [.github/plugin.json](.github/plugin.json) manifest references existing
repository skills relative to this plugin's root:

- [Agentic SEO](../../skills/Agentic-SEO-Skill/SKILL.md)
- [Iconify](../../skills/iconify-skill/SKILL.md)
- [Impeccable](../../skills/impeccable/SKILL.md)
- [Payload](../../skills/payload/SKILL.md)

The skill paths use `../../skills/<name>`. No skill files are copied, moved,
or symlinked into this plugin.

These references require the full repository layout. Exporting or installing
only this plugin directory does not include the referenced skills.
The installed Copilot CLI tested here does not discover `.github/plugin.json`
with `--plugin-dir`; repository structure validation is not a client
compatibility check.
