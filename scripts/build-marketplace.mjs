import { cpSync, existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isExternalSource, validateMarketplace } from './validate-plugins.mjs';

function checkSkillFiles(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name === '.git') {
      continue;
    }
    const path = join(directory, entry.name);
    if (lstatSync(path).isSymbolicLink()) {
      throw new Error(`${path}: symbolic links are not supported in bundled skills.`);
    }
    if (entry.isDirectory()) {
      checkSkillFiles(path);
    }
  }
}

export function buildMarketplace(root = process.cwd()) {
  const catalog = validateMarketplace(root, { sourceSkills: true });
  const copies = [];
  for (const plugin of catalog.plugins) {
    if (isExternalSource(plugin.source)) {
      continue;
    }
    const pluginRoot = join(root, 'plugins', plugin.name);
    const sourcePath = join(pluginRoot, '.github', 'plugin.json');
    const manifestPath = existsSync(sourcePath) ? sourcePath : join(pluginRoot, 'plugin.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    if (manifest.$schema) {
      continue;
    }
    for (const skillPath of manifest.skills) {
      if (!/^\.\/skills\/[A-Za-z0-9][A-Za-z0-9_-]*$/.test(skillPath)) {
        throw new Error(`${plugin.name}: declared skill paths must use ./skills/<name>.`);
      }
      const source = join(root, skillPath);
      const destination = join(pluginRoot, skillPath);
      if (!existsSync(source)) {
        console.warn(`::warning::${plugin.name}: shared skill ${source} not found; keeping plugin-local skill ${destination}.`);
        checkSkillFiles(destination);
        continue;
      }
      checkSkillFiles(source);
      copies.push({ source, destination });
    }
  }
  for (const { source, destination } of copies) {
    cpSync(source, destination, {
      recursive: true,
      filter: (path) => basename(path) !== '.git',
    });
  }
  validateMarketplace(root);
  return catalog;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 2) {
      throw new Error('Usage: node scripts/build-marketplace.mjs');
    }
    const catalog = buildMarketplace();
    console.log(`Built ${catalog.plugins.length} plugin(s) for marketplace.`);
  } catch (error) {
    console.error(`Build failed: ${error.message}`);
    process.exitCode = 1;
  }
}
