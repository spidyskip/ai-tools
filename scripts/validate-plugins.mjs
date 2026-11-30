import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function validatePluginName(name) {
  if (typeof name !== 'string' || name.length > 64 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) {
    throw new Error('Plugin name must be lowercase kebab-case, at most 64 characters.');
  }
}

function requireText(path) {
  const text = readFileSync(path, 'utf8');
  if (!text.trim()) {
    throw new Error(`${path} must not be empty.`);
  }
  return text;
}

function requireField(object, field, context) {
  if (typeof object?.[field] !== 'string' || !object[field].trim()) {
    throw new Error(`${context}: ${field} must be a non-empty string.`);
  }
}

export function validateMarketplace(root = process.cwd()) {
  const catalogPath = join(root, '.github', 'plugin', 'marketplace.json');
  const catalog = JSON.parse(requireText(catalogPath));
  requireField(catalog, 'name', catalogPath);
  requireField(catalog?.owner, 'name', `${catalogPath} owner`);
  if (!Array.isArray(catalog.plugins)) {
    throw new Error(`${catalogPath}: plugins must be an array.`);
  }
  if (catalog.metadata?.pluginRoot !== undefined && catalog.metadata.pluginRoot !== './plugins') {
    throw new Error(`${catalogPath}: these scripts require metadata.pluginRoot to be ./plugins or omitted.`);
  }

  const registered = new Map();
  for (const entry of catalog.plugins) {
    validatePluginName(entry?.name);
    if (registered.has(entry.name)) {
      throw new Error(`Duplicate plugin name: ${entry.name}.`);
    }
    if (entry.source !== `./plugins/${entry.name}` && entry.source !== `plugins/${entry.name}`) {
      throw new Error(`${entry.name}: source must be ./plugins/${entry.name}. Only local plugins are supported.`);
    }
    registered.set(entry.name, entry);
  }

  const pluginsRoot = join(root, 'plugins');
  if (!lstatSync(pluginsRoot).isDirectory()) {
    throw new Error(`${pluginsRoot} must be a directory, not a symbolic link or file.`);
  }
  const found = new Set();
  for (const directory of readdirSync(pluginsRoot, { withFileTypes: true })) {
    if (directory.isSymbolicLink()) {
      throw new Error(`${directory.name}: symbolic links are not supported in plugins/.`);
    }
    if (!directory.isDirectory()) {
      continue;
    }
    const name = directory.name;
    validatePluginName(name);
    const entry = registered.get(name);
    if (!entry) {
      throw new Error(`${name} is not registered in marketplace.json.`);
    }
    const pluginRoot = join(pluginsRoot, name);
    const manifestPath = join(pluginRoot, 'plugin.json');
    const manifest = JSON.parse(requireText(manifestPath));
    for (const field of ['$schema', 'name', 'description', 'version']) {
      requireField(manifest, field, manifestPath);
    }
    if (manifest.$schema !== 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json') {
      throw new Error(`${manifestPath}: $schema must target Agent Plugins 1.0.0.`);
    }
    if (manifest.name !== name) {
      throw new Error(`${manifestPath}: name must match directory and marketplace name ${name}.`);
    }
    for (const field of ['description', 'version']) {
      if (entry[field] !== manifest[field]) {
        throw new Error(`${name}: marketplace ${field} must match plugin.json.`);
      }
    }
    requireText(join(pluginRoot, 'README.md'));
    const skillsRoot = join(pluginRoot, 'skills');
    const skills = readdirSync(skillsRoot, { withFileTypes: true });
    if (!skills.some((skill) => skill.isDirectory())) {
      throw new Error(`${name}: skills/ must contain at least one skill directory with SKILL.md.`);
    }
    for (const skill of skills) {
      if (skill.isSymbolicLink()) {
        throw new Error(`${name}: symbolic links are not supported in skills/.`);
      }
      if (skill.isDirectory()) {
        requireText(join(skillsRoot, skill.name, 'SKILL.md'));
      }
    }
    found.add(name);
  }

  for (const name of registered.keys()) {
    if (!found.has(name)) {
      throw new Error(`${name}: registered plugin directory is missing from plugins/.`);
    }
  }
  return catalog;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 2) {
      throw new Error('Usage: node scripts/validate-plugins.mjs');
    }
    const catalog = validateMarketplace();
    console.log(`Validated ${catalog.plugins.length} plugin(s).`);
  } catch (error) {
    console.error(`Validation failed: ${error.message}`);
    process.exitCode = 1;
  }
}
