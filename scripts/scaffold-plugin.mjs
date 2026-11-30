import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getPluginSource, validateMarketplace, validatePluginName } from './validate-plugins.mjs';

try {
  if (process.argv.length !== 3) {
    throw new Error('Usage: node scripts/scaffold-plugin.mjs <plugin-name>');
  }
  const name = process.argv[2];
  validatePluginName(name);
  const pluginRoot = join(process.cwd(), 'plugins', name);
  if (existsSync(pluginRoot)) {
    throw new Error(`${name} already exists. Refusing to overwrite it.`);
  }
  const catalog = validateMarketplace(process.cwd(), { sourceSkills: true });
  if (catalog.plugins.some((plugin) => plugin.name === name)) {
    throw new Error(`${name} is already registered.`);
  }
  const manifest = {
    $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
    name,
    description: `Tools and skills for ${name}.`,
    version: '0.1.0',
  };
  mkdirSync(pluginRoot);
  mkdirSync(join(pluginRoot, 'skills', 'example'), { recursive: true });
  writeFileSync(join(pluginRoot, 'plugin.json'), `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'wx' });
  writeFileSync(join(pluginRoot, 'README.md'),
    `# ${name}\n\n${manifest.description}\n\nReplace the example skill with your plugin instructions.\n`,
    { flag: 'wx' });
  writeFileSync(join(pluginRoot, 'skills', 'example', 'SKILL.md'),
    `---\nname: example\ndescription: Use when asked to demonstrate the ${name} plugin.\n---\n\n# Example\n\nConfirm that the ${name} plugin is available. Replace this with your workflow.\n`,
    { flag: 'wx' });
  catalog.plugins.push({
    name,
    description: manifest.description,
    version: manifest.version,
    source: getPluginSource(catalog, name),
  });
  writeFileSync(join(process.cwd(), '.github', 'plugin', 'marketplace.json'),
    `${JSON.stringify(catalog, null, 2)}\n`);
  console.log(`Created plugins/${name} and registered it in marketplace.json.`);
} catch (error) {
  console.error(`Scaffolding failed: ${error.message}`);
  process.exitCode = 1;
}
