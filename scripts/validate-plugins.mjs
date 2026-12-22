import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function validatePluginName(name) {
  if (typeof name !== 'string' || name.length > 64 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) {
    throw new Error('Plugin name must be lowercase kebab-case, at most 64 characters.');
  }
}

export function getPluginSource(catalog, name) {
  return catalog.metadata?.pluginRoot === './plugins' ? `./${name}` : `./plugins/${name}`;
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

export function isExternalSource(source) {
  return typeof source === 'object' && source !== null && !Array.isArray(source);
}

function validateExternalSource(entry) {
  const source = entry.source;
  if (source.source === 'github') {
    if (typeof source.repo !== 'string' || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(source.repo)) {
      throw new Error(`${entry.name}: github source requires repo in owner/name format.`);
    }
  } else if (source.source === 'git-subdir' || source.source === 'url') {
    if (typeof source.url !== 'string' || !source.url.trim()) {
      throw new Error(`${entry.name}: ${source.source} source requires a non-empty url.`);
    }
    if (source.source === 'git-subdir' && (typeof source.path !== 'string' || !source.path.trim())) {
      throw new Error(`${entry.name}: git-subdir source requires a non-empty path.`);
    }
  } else {
    throw new Error(`${entry.name}: external source type must be github, git-subdir, or url.`);
  }
  for (const field of ['path', 'ref']) {
    if (source[field] !== undefined && (typeof source[field] !== 'string' || !source[field].trim())) {
      throw new Error(`${entry.name}: external source ${field} must be a non-empty string when provided.`);
    }
  }
  if (source.sha !== undefined && !/^[0-9a-f]{40}$/.test(source.sha)) {
    throw new Error(`${entry.name}: external source sha must be a full 40-character commit hash.`);
  }
}

function validateManifest(pluginRoot, entry, manifestPath) {
  const manifest = JSON.parse(requireText(manifestPath));
  for (const field of ['name', 'description', 'version']) {
    requireField(manifest, field, manifestPath);
  }
  if (manifest.name !== entry.name) {
    throw new Error(`${manifestPath}: name must match marketplace name ${entry.name}.`);
  }
  for (const field of ['description', 'version']) {
    if (entry[field] !== manifest[field]) {
      throw new Error(`${entry.name}: marketplace ${field} must match plugin.json.`);
    }
  }
  requireText(join(pluginRoot, 'README.md'));
  return manifest;
}

function validateBundleSkills(root, pluginRoot, entry, manifest, sourceSkills) {
  if (manifest.$schema !== undefined) {
    throw new Error(`${entry.name}: custom skill paths require a Copilot-format manifest without $schema.`);
  }
  if (!Array.isArray(manifest.skills) || manifest.skills.length === 0) {
    throw new Error(`${entry.name}: skills must be a non-empty array of skill directory paths.`);
  }
  const seen = new Set();
  const validatedRoots = new Set();
  for (const skillPath of manifest.skills) {
    const isSharedSkill = typeof skillPath === 'string'
      && /^\.\.\/\.\.\/skills\/[A-Za-z0-9][A-Za-z0-9_-]*$/.test(skillPath);
    const isLocalSkill = typeof skillPath === 'string'
      && /^\.\/skills\/[A-Za-z0-9][A-Za-z0-9_-]*$/.test(skillPath);
    if (!isSharedSkill && !isLocalSkill) {
      throw new Error(`${entry.name}: each skill path must use ../../skills/<name> or ./skills/<name>.`);
    }

    const useSharedSource = isSharedSkill
      || (sourceSkills && isLocalSkill && existsSync(join(root, skillPath)));
    const skillsRoot = join(useSharedSource ? root : pluginRoot, 'skills');
    if (!validatedRoots.has(skillsRoot)) {
      const directory = lstatSync(skillsRoot);
      if (!directory.isDirectory() || directory.isSymbolicLink()) {
        throw new Error(`${entry.name}: ${skillsRoot} must be a directory, not a symbolic link or file.`);
      }
      validatedRoots.add(skillsRoot);
    }

    const directory = join(isLocalSkill && useSharedSource ? root : pluginRoot, skillPath);
    if (seen.has(directory)) {
      throw new Error(`${entry.name}: duplicate skill path ${skillPath}.`);
    }
    const skillDirectory = lstatSync(directory);
    if (!skillDirectory.isDirectory() || skillDirectory.isSymbolicLink()) {
      throw new Error(`${entry.name}: ${skillPath} must be a directory, not a symbolic link or file.`);
    }
    requireText(join(directory, 'SKILL.md'));
    seen.add(directory);
  }
}

export function validateMarketplace(root = process.cwd(), { sourceSkills = false } = {}) {
  const catalogPath = join(root, '.github', 'plugin', 'marketplace.json');
  const catalog = JSON.parse(requireText(catalogPath));
  requireField(catalog, 'name', catalogPath);
  requireField(catalog?.owner, 'name', `${catalogPath} owner`);
  if (!Array.isArray(catalog.plugins)) {
    throw new Error(`${catalogPath}: plugins must be an array.`);
  }
  const pluginRoot = catalog.metadata?.pluginRoot;
  if (![undefined, '.', './', './plugins'].includes(pluginRoot)) {
    throw new Error(`${catalogPath}: metadata.pluginRoot must be ./plugins, ., ./, or omitted.`);
  }

  const registered = new Map();
  for (const entry of catalog.plugins) {
    validatePluginName(entry?.name);
    if (registered.has(entry.name)) {
      throw new Error(`Duplicate plugin name: ${entry.name}.`);
    }
    if (isExternalSource(entry.source)) {
      validateExternalSource(entry);
      registered.set(entry.name, entry);
      continue;
    }
    const expectedSource = getPluginSource(catalog, entry.name);
    if (entry.source !== expectedSource && entry.source !== expectedSource.slice(2)) {
      throw new Error(`${entry.name}: source must be ${expectedSource} for the configured metadata.pluginRoot.`);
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
    if (isExternalSource(entry.source)) {
      throw new Error(`${name}: external plugins must not have a plugins/${name} directory.`);
    }
    const pluginRoot = join(pluginsRoot, name);
    const sharedManifestPath = join(pluginRoot, '.github', 'plugin.json');
    const usesSharedSkills = existsSync(sharedManifestPath);
    const manifestPath = usesSharedSkills ? sharedManifestPath : join(pluginRoot, 'plugin.json');
    const manifest = validateManifest(pluginRoot, entry, manifestPath);
    if (usesSharedSkills || (manifest.$schema === undefined && manifest.skills !== undefined)) {
      validateBundleSkills(root, pluginRoot, entry, manifest, sourceSkills);
      found.add(name);
      continue;
    }
    requireField(manifest, '$schema', manifestPath);
    if (manifest.$schema !== 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json') {
      throw new Error(`${manifestPath}: $schema must target Agent Plugins 1.0.0.`);
    }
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
    if (!found.has(name) && !isExternalSource(registered.get(name).source)) {
      throw new Error(`${name}: registered plugin directory is missing from plugins/.`);
    }
  }
  return catalog;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 2 && !(process.argv.length === 3 && process.argv[2] === '--source')) {
      throw new Error('Usage: node scripts/validate-plugins.mjs [--source]');
    }
    const catalog = validateMarketplace(process.cwd(), { sourceSkills: process.argv[2] === '--source' });
    console.log(`Validated ${catalog.plugins.length} plugin(s).`);
  } catch (error) {
    console.error(`Validation failed: ${error.message}`);
    process.exitCode = 1;
  }
}
