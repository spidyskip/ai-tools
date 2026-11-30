import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const scaffold = fileURLToPath(new URL('./scaffold-plugin.mjs', import.meta.url));
const validate = fileURLToPath(new URL('./validate-plugins.mjs', import.meta.url));

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'plugin-marketplace-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, '.github', 'plugin'), { recursive: true });
  mkdirSync(join(root, 'plugins'));
  writeFileSync(join(root, 'plugins', 'external.json'), '[]\n');
  saveCatalog(root, {
    name: 'test-marketplace',
    owner: { name: 'test-owner' },
    metadata: { description: 'Keep this metadata' },
    plugins: [],
  });
  return root;
}

function saveCatalog(root, catalog) {
  writeFileSync(join(root, '.github', 'plugin', 'marketplace.json'), JSON.stringify(catalog));
}

function catalog(root) {
  return JSON.parse(readFileSync(join(root, '.github', 'plugin', 'marketplace.json'), 'utf8'));
}

function run(script, root, ...args) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8' });
  assert.ifError(result.error);
  return result;
}

function createPlugin(root) {
  const result = run(scaffold, root, 'my-tools');
  assert.equal(result.status, 0, result.stderr);
}

function createBundle(root, source = './plugins/frontend-toolkit') {
  const manifest = {
    name: 'frontend-toolkit',
    description: 'Shared frontend skills.',
    version: '0.1.0',
    skills: ['../../skills/shared-one', '../../skills/shared-two'],
  };
  const pluginRoot = join(root, 'plugins', 'frontend-toolkit');
  mkdirSync(join(pluginRoot, '.github'), { recursive: true });
  writeFileSync(join(pluginRoot, '.github', 'plugin.json'), JSON.stringify(manifest));
  writeFileSync(join(pluginRoot, 'README.md'), '# Frontend toolkit\n');
  for (const name of ['shared-one', 'shared-two']) {
    mkdirSync(join(root, 'skills', name), { recursive: true });
    writeFileSync(join(root, 'skills', name, 'SKILL.md'),
      `---\nname: ${name}\ndescription: A shared skill.\n---\n\nUse the shared skill.\n`);
  }
  const data = catalog(root);
  data.plugins.push({
    name: manifest.name,
    description: manifest.description,
    version: manifest.version,
    source,
  });
  saveCatalog(root, data);
  return manifest;
}

test('scaffolds a usable template, registers it, and preserves existing content', (t) => {
  const root = fixture(t);
  createPlugin(root);
  const plugin = JSON.parse(readFileSync(join(root, 'plugins', 'my-tools', 'plugin.json'), 'utf8'));
  assert.equal(plugin.name, 'my-tools');
  assert.ok(readFileSync(join(root, 'plugins', 'my-tools', 'README.md'), 'utf8').trim());
  assert.match(readFileSync(join(root, 'plugins', 'my-tools', 'skills', 'example', 'SKILL.md'), 'utf8'),
    /^---\r?\nname: example\r?\ndescription:/);
  assert.deepEqual(catalog(root).plugins, [{
    name: 'my-tools',
    description: plugin.description,
    version: plugin.version,
    source: './plugins/my-tools',
  }]);
  assert.equal(catalog(root).metadata.description, 'Keep this metadata');
  assert.equal(readFileSync(join(root, 'plugins', 'external.json'), 'utf8'), '[]\n');
  const result = run(validate, root);
  assert.equal(result.status, 0, result.stderr);
});

test('refuses duplicate scaffolding without changing files or registration', (t) => {
  const root = fixture(t);
  createPlugin(root);
  const before = readFileSync(join(root, '.github', 'plugin', 'marketplace.json'), 'utf8');
  const result = run(scaffold, root, 'my-tools');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /already exists|already registered/i);
  assert.equal(readFileSync(join(root, '.github', 'plugin', 'marketplace.json'), 'utf8'), before);
});

test('refuses an existing unregistered target directory without overwriting it', (t) => {
  const root = fixture(t);
  mkdirSync(join(root, 'plugins', 'my-tools'));
  writeFileSync(join(root, 'plugins', 'my-tools', 'keep.txt'), 'untouched');
  const result = run(scaffold, root, 'my-tools');
  assert.equal(result.status, 1);
  assert.equal(readFileSync(join(root, 'plugins', 'my-tools', 'keep.txt'), 'utf8'), 'untouched');
  assert.deepEqual(catalog(root).plugins, []);
});

test('rejects invalid names before modifying the marketplace', (t) => {
  const root = fixture(t);
  for (const name of ['../outside', 'Bad Name', 'a--b', 'a'.repeat(65)]) {
    const result = run(scaffold, root, name);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /name/i);
  }
  assert.deepEqual(catalog(root).plugins, []);
});

test('accepts an empty marketplace and ignores unrelated files', (t) => {
  const root = fixture(t);
  const result = run(validate, root);
  assert.equal(result.status, 0, result.stderr);
});

test('detects an unregistered local plugin', (t) => {
  const root = fixture(t);
  createPlugin(root);
  const data = catalog(root);
  data.plugins = [];
  saveCatalog(root, data);
  const result = run(validate, root);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /my-tools.*not registered/i);
});

test('detects registered plugins whose directory is missing', (t) => {
  const root = fixture(t);
  const data = catalog(root);
  data.plugins.push({ name: 'missing', source: './plugins/missing' });
  saveCatalog(root, data);
  const result = run(validate, root);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /missing/i);
});

test('rejects duplicate names and unsafe or mismatching sources', (t) => {
  const root = fixture(t);
  createPlugin(root);
  const data = catalog(root);
  saveCatalog(root, { ...data, plugins: [...data.plugins, data.plugins[0]] });
  let result = run(validate, root);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /duplicate/i);
  for (const source of ['../outside', './plugins/other', { source: 'github', repo: 'owner/repo' }]) {
    saveCatalog(root, { ...data, plugins: [{ ...data.plugins[0], source }] });
    result = run(validate, root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /source/i);
  }
});

test('detects missing template files', async (t) => {
  for (const file of ['plugin.json', 'README.md', join('skills', 'example', 'SKILL.md')]) {
    await t.test(file, (t) => {
      const root = fixture(t);
      createPlugin(root);
      rmSync(join(root, 'plugins', 'my-tools', file));
      const result = run(validate, root);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /plugin\.json|README\.md|SKILL\.md/);
    });
  }
});

test('rejects missing manifest fields and metadata mismatches', async (t) => {
  for (const field of ['$schema', 'name', 'description', 'version']) {
    await t.test(field, (t) => {
      const root = fixture(t);
      createPlugin(root);
      const path = join(root, 'plugins', 'my-tools', 'plugin.json');
      const manifest = JSON.parse(readFileSync(path, 'utf8'));
      manifest[field] = field === 'name' ? 'wrong-name' : '';
      writeFileSync(path, JSON.stringify(manifest));
      const result = run(validate, root);
      assert.equal(result.status, 1);
      assert.ok(result.stderr.includes(field), result.stderr);
    });
  }
});

test('reports malformed catalog data explicitly and does not scaffold', (t) => {
  const root = fixture(t);
  for (const data of ['{broken', '{"plugins":{}}', 'null']) {
    writeFileSync(join(root, '.github', 'plugin', 'marketplace.json'), data);
    const result = run(scaffold, root, 'my-tools');
    assert.equal(result.status, 1);
    assert.ok(result.stderr.trim());
    assert.equal(readFileSync(join(root, '.github', 'plugin', 'marketplace.json'), 'utf8'), data);
  }
});

test('validates a plugin bundle referencing repository skills without requiring copies', (t) => {
  const root = fixture(t);
  createBundle(root);
  mkdirSync(join(root, 'skills', 'unselected'));
  const result = run(validate, root);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(catalog(root).plugins.map((plugin) => plugin.source), ['./plugins/frontend-toolkit']);
});

test('scaffolds a regular plugin alongside a shared-skill bundle', (t) => {
  const root = fixture(t);
  createBundle(root);
  createPlugin(root);
  assert.equal(catalog(root).plugins.length, 2);
  const result = run(validate, root);
  assert.equal(result.status, 0, result.stderr);
});

test('uses pluginRoot for both shared bundles and newly scaffolded plugin sources', (t) => {
  const root = fixture(t);
  const data = catalog(root);
  data.metadata.pluginRoot = './plugins';
  saveCatalog(root, data);
  createBundle(root, './frontend-toolkit');
  createPlugin(root);
  assert.deepEqual(catalog(root).plugins.map((plugin) => plugin.source),
    ['./frontend-toolkit', './my-tools']);
  const result = run(validate, root);
  assert.equal(result.status, 0, result.stderr);
});

test('rejects pluginRoot that would prefix repository-relative sources twice', (t) => {
  const root = fixture(t);
  createBundle(root);
  const data = catalog(root);
  data.metadata.pluginRoot = './plugins';
  saveCatalog(root, data);
  const validation = run(validate, root);
  assert.equal(validation.status, 1);
  assert.match(validation.stderr, /pluginRoot/);
  const scaffolding = run(scaffold, root, 'my-tools');
  assert.equal(scaffolding.status, 1);
  assert.match(scaffolding.stderr, /pluginRoot/);
  assert.equal(catalog(root).plugins.length, 1);
});

test('accepts an explicit repository-root pluginRoot without duplicating plugin paths', (t) => {
  const root = fixture(t);
  const data = catalog(root);
  data.metadata.pluginRoot = './';
  saveCatalog(root, data);
  createBundle(root);
  createPlugin(root);
  const result = run(validate, root);
  assert.equal(result.status, 0, result.stderr);
});

test('requires a shared-skill bundle to be registered and match catalog metadata', (t) => {
  const root = fixture(t);
  createBundle(root);
  const data = catalog(root);
  saveCatalog(root, { ...data, plugins: [] });
  let result = run(validate, root);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /not registered/i);
  saveCatalog(root, {
    ...data,
    plugins: [{ ...data.plugins[0], version: '9.0.0' }],
  });
  result = run(validate, root);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /version/i);
});

test('detects missing referenced skills', (t) => {
  const root = fixture(t);
  createBundle(root);
  rmSync(join(root, 'skills', 'shared-two', 'SKILL.md'));
  const result = run(validate, root);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /shared-two.*SKILL\.md/);
});

test('rejects invalid bundle skill references and incompatible manifest formats', async (t) => {
  for (const skills of [[], null, './skills/shared-one', ['../outside'], ['./skills/../outside'],
    ['C:\\outside'], ['../../skills/shared-one', '../../skills/shared-one']]) {
    await t.test(JSON.stringify(skills), (t) => {
      const root = fixture(t);
      const manifest = createBundle(root);
      writeFileSync(join(root, 'plugins', 'frontend-toolkit', '.github', 'plugin.json'),
        JSON.stringify({ ...manifest, skills }));
      const result = run(validate, root);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /skill/i);
    });
  }
  await t.test('Agent Plugins schema does not support custom skill paths', (t) => {
    const root = fixture(t);
    const manifest = createBundle(root);
    writeFileSync(join(root, 'plugins', 'frontend-toolkit', '.github', 'plugin.json'), JSON.stringify({
      ...manifest,
      $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
    }));
    const result = run(validate, root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /\$schema|Copilot/);
  });
});
