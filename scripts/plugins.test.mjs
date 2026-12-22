import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const scaffold = fileURLToPath(new URL('./scaffold-plugin.mjs', import.meta.url));
const validate = fileURLToPath(new URL('./validate-plugins.mjs', import.meta.url));
const build = fileURLToPath(new URL('./build-marketplace.mjs', import.meta.url));
const publish = fileURLToPath(new URL('./publish-marketplace.mjs', import.meta.url));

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

function createDeclaredBundle(root) {
  const manifest = createBundle(root);
  manifest.skills = ['./skills/shared-one', './skills/shared-two'];
  writeFileSync(join(root, 'plugins', 'frontend-toolkit', '.github', 'plugin.json'),
    JSON.stringify(manifest));
  return manifest;
}

function git(root, ...args) {
  const repository = existsSync(join(root, 'HEAD')) && existsSync(join(root, 'objects'))
    ? ['--git-dir', root] : [];
  const result = spawnSync('git', ['-c', 'user.name=Marketplace Test',
    '-c', 'user.email=marketplace-test@example.invalid', '-c', 'commit.gpgsign=false',
    ...repository, ...args],
  { cwd: root, encoding: 'utf8' });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

function publishingFixture(t) {
  const root = fixture(t);
  createDeclaredBundle(root);
  git(root, 'init', '--initial-branch=main');
  git(root, 'add', '--all');
  git(root, 'commit', '-m', 'Initial source tree');
  const remote = mkdtempSync(join(tmpdir(), 'marketplace-remote-'));
  t.after(() => rmSync(remote, { recursive: true, force: true }));
  git(remote, 'init', '--bare', '--initial-branch=main');
  git(root, 'remote', 'add', 'origin', remote);
  git(root, 'push', 'origin', 'main');

  const checkout = () => {
    const directory = mkdtempSync(join(tmpdir(), 'marketplace-publish-'));
    t.after(() => rmSync(directory, { recursive: true, force: true }));
    git(directory, 'clone', '--branch', 'main', remote, '.');
    git(directory, 'config', 'user.name', 'Marketplace Test');
    git(directory, 'config', 'user.email', 'marketplace-test@example.invalid');
    return directory;
  };
  return { root, remote, checkout };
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
  for (const source of ['../outside', './plugins/other']) {
    saveCatalog(root, { ...data, plugins: [{ ...data.plugins[0], source }] });
    result = run(validate, root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /source/i);
  }
  saveCatalog(root, { ...data, plugins: [{ ...data.plugins[0],
    source: { source: 'github', repo: 'owner/repo' } }] });
  result = run(validate, root);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /external plugins must not have a plugins\/my-tools directory/i);
});

test('validates external plugin sources without local directories', (t) => {
  const root = fixture(t);
  const data = catalog(root);
  data.plugins.push({
    name: 'external-tool',
    description: 'An external plugin.',
    version: '1.0.0',
    source: { source: 'github', repo: 'owner/external-tool', path: 'plugin' },
  });
  saveCatalog(root, data);
  let result = run(validate, root);
  assert.equal(result.status, 0, result.stderr);
  result = run(validate, root, '--source');
  assert.equal(result.status, 0, result.stderr);
});

test('rejects invalid external plugin sources', async (t) => {
  const cases = [
    { source: 'github', path: 'plugin' },
    { source: 'github', repo: 'owner' },
    { source: 'github', repo: 'owner/repo', sha: 'abc123' },
    { source: 'git-subdir', url: 'https://github.com/owner/repo.git' },
    { source: 'npm', package: 'external-tool' },
  ];
  for (const source of cases) {
    await t.test(JSON.stringify(source), (t) => {
      const root = fixture(t);
      const data = catalog(root);
      data.plugins.push({ name: 'external-tool', source });
      saveCatalog(root, data);
      const result = run(validate, root);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /external-tool/);
    });
  }
});

test('rejects an external plugin that also has a local directory', (t) => {
  const root = fixture(t);
  createPlugin(root);
  const data = catalog(root);
  data.plugins[0].source = { source: 'github', repo: 'owner/my-tools' };
  saveCatalog(root, data);
  const result = run(validate, root);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /external plugins must not have a plugins\/my-tools directory/i);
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

test('copies declared skills without modifying or relocating plugin.json', (t) => {
  const root = fixture(t);
  createPlugin(root);
  createDeclaredBundle(root);
  const pluginRoot = join(root, 'plugins', 'frontend-toolkit');
  const manifestPath = join(pluginRoot, '.github', 'plugin.json');
  const manifestBefore = readFileSync(manifestPath, 'utf8');
  const sourceSkill = join(root, 'skills', 'shared-one');
  mkdirSync(join(sourceSkill, 'scripts'));
  writeFileSync(join(sourceSkill, 'scripts', 'helper.bin'), Buffer.from([0, 1, 128, 255]));
  writeFileSync(join(sourceSkill, '.gitattributes'), '*.bin binary\n');
  mkdirSync(join(sourceSkill, '.git'));
  writeFileSync(join(sourceSkill, '.git', 'config'), 'local metadata');
  mkdirSync(join(root, 'skills', 'unselected'));

  const result = run(build, root);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(manifestPath, 'utf8'), manifestBefore);
  assert.equal(existsSync(join(pluginRoot, 'plugin.json')), false);
  assert.deepEqual(readFileSync(join(pluginRoot, 'skills', 'shared-one', 'scripts', 'helper.bin')),
    Buffer.from([0, 1, 128, 255]));
  assert.equal(readFileSync(join(pluginRoot, 'skills', 'shared-one', '.gitattributes'), 'utf8'),
    '*.bin binary\n');
  assert.equal(existsSync(join(pluginRoot, 'skills', 'shared-one', '.git')), false);
  assert.equal(existsSync(join(pluginRoot, 'skills', 'unselected')), false);
  assert.equal(readFileSync(join(sourceSkill, '.git', 'config'), 'utf8'), 'local metadata');
  assert.equal(existsSync(join(root, 'plugins', 'my-tools', 'skills', 'example', 'SKILL.md')), true);
  assert.equal(run(validate, root).status, 0);

  const repeat = run(build, root);
  assert.equal(repeat.status, 0, repeat.stderr);
  assert.equal(readFileSync(manifestPath, 'utf8'), manifestBefore);
});

test('warns and preserves a plugin-only skill while copying declared shared skills', (t) => {
  const root = fixture(t);
  createDeclaredBundle(root);
  rmSync(join(root, 'skills', 'shared-two'), { recursive: true });
  const localSkill = join(root, 'plugins', 'frontend-toolkit', 'skills', 'shared-two');
  mkdirSync(localSkill, { recursive: true });
  writeFileSync(join(localSkill, 'SKILL.md'), '# Plugin-only skill\n');
  writeFileSync(join(localSkill, 'private.bin'), Buffer.from([0, 128, 255]));

  const validation = run(validate, root, '--source');
  assert.equal(validation.status, 0, validation.stderr);
  const result = run(build, root);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /warning.*shared-two.*keeping plugin-local skill/i);
  assert.equal(readFileSync(join(localSkill, 'SKILL.md'), 'utf8'), '# Plugin-only skill\n');
  assert.deepEqual(readFileSync(join(localSkill, 'private.bin')), Buffer.from([0, 128, 255]));
  assert.equal(existsSync(join(root, 'plugins', 'frontend-toolkit', 'skills', 'shared-one', 'SKILL.md')), true);
  assert.equal(existsSync(join(root, 'skills', 'shared-two')), false);

  rmSync(join(localSkill, 'SKILL.md'));
  const invalid = run(build, root);
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /shared-two.*SKILL\.md/);
});

test('supports plugins containing only private skills without a shared skills folder', (t) => {
  const root = fixture(t);
  createDeclaredBundle(root);
  rmSync(join(root, 'skills'), { recursive: true });
  for (const name of ['shared-one', 'shared-two']) {
    const directory = join(root, 'plugins', 'frontend-toolkit', 'skills', name);
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, 'SKILL.md'), `# Private ${name}\n`);
  }
  createPlugin(root);
  const result = run(build, root);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /warning.*shared-one/i);
  assert.match(result.stderr, /warning.*shared-two/i);
  assert.equal(existsSync(join(root, 'skills')), false);
  assert.equal(run(validate, root).status, 0);
});

test('fails a build before changing manifests when a referenced skill is missing', (t) => {
  const root = fixture(t);
  createDeclaredBundle(root);
  rmSync(join(root, 'skills', 'shared-two', 'SKILL.md'));
  const path = join(root, 'plugins', 'frontend-toolkit', '.github', 'plugin.json');
  const before = readFileSync(path, 'utf8');
  const result = run(build, root);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /shared-two.*SKILL\.md/);
  assert.equal(readFileSync(path, 'utf8'), before);
  assert.equal(existsSync(join(root, 'plugins', 'frontend-toolkit', 'skills')), false);
});

test('rejects symlinked supporting assets instead of shipping external files', (t) => {
  const root = fixture(t);
  createDeclaredBundle(root);
  symlinkSync(join(root, 'skills', 'shared-two'),
    join(root, 'skills', 'shared-one', 'external'), 'junction');
  const result = run(build, root);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /symbolic link/i);
});

test('validates declared source skills before plugin-local copies exist', (t) => {
  const root = fixture(t);
  createDeclaredBundle(root);
  let result = run(validate, root, '--source');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(join(root, 'plugins', 'frontend-toolkit', 'skills')), false);
  createPlugin(root);
  result = run(validate, root);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /skills/);
  rmSync(join(root, 'skills', 'shared-two', 'SKILL.md'));
  result = run(validate, root, '--source');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /shared-two.*SKILL\.md/);
});

test('publishes marketplace snapshots without changing main or rewriting branch history', (t) => {
  const { root, remote, checkout } = publishingFixture(t);
  const sourceHead = git(root, 'rev-parse', 'HEAD');
  let result = run(publish, checkout());
  assert.equal(result.status, 0, result.stderr);
  const first = git(remote, 'rev-parse', 'refs/heads/marketplace');
  assert.equal(git(remote, 'rev-parse', 'refs/heads/main'), sourceHead);
  const publishedText = git(remote, 'show', 'marketplace:plugins/frontend-toolkit/.github/plugin.json');
  const publishedManifest = JSON.parse(publishedText);
  assert.deepEqual(publishedManifest.skills, ['./skills/shared-one', './skills/shared-two']);
  assert.equal(publishedText, git(root, 'show', 'HEAD:plugins/frontend-toolkit/.github/plugin.json'));
  assert.doesNotMatch(git(remote, 'ls-tree', '-r', '--name-only', 'marketplace',
    'plugins/frontend-toolkit'), /^plugins\/frontend-toolkit\/plugin\.json$/m);
  assert.match(git(remote, 'show',
    'marketplace:plugins/frontend-toolkit/skills/shared-two/SKILL.md'), /shared-two/);
  assert.match(git(root, 'show', 'HEAD:plugins/frontend-toolkit/.github/plugin.json'),
    /\.\/skills\/shared-one/);
  assert.equal(existsSync(join(root, 'plugins', 'frontend-toolkit', 'skills')), false);

  result = run(publish, checkout());
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /unchanged/i);
  assert.equal(git(remote, 'rev-parse', 'refs/heads/marketplace'), first);

  const sourcePath = join(root, 'plugins', 'frontend-toolkit', '.github', 'plugin.json');
  const manifest = JSON.parse(readFileSync(sourcePath, 'utf8'));
  manifest.skills = ['./skills/shared-one'];
  writeFileSync(sourcePath, JSON.stringify(manifest));
  writeFileSync(join(root, 'skills', 'shared-one', 'SKILL.md'), '# Updated skill\n');
  git(root, 'add', '--all');
  git(root, 'commit', '-m', 'Change selected skills');
  git(root, 'push', 'origin', 'main');
  result = run(publish, checkout());
  assert.equal(result.status, 0, result.stderr);
  assert.equal(git(remote, 'rev-parse', 'marketplace^'), first);
  assert.equal(git(remote, 'show',
    'marketplace:plugins/frontend-toolkit/skills/shared-one/SKILL.md'), '# Updated skill');
  const files = git(remote, 'ls-tree', '-r', '--name-only', 'marketplace',
    'plugins/frontend-toolkit/skills');
  assert.doesNotMatch(files, /shared-two/);
});

test('does not publish stale main checkouts or dirty working trees', (t) => {
  const { root, remote, checkout } = publishingFixture(t);
  const stale = checkout();
  writeFileSync(join(root, 'README.md'), '# New source snapshot\n');
  git(root, 'add', '--all');
  git(root, 'commit', '-m', 'Advance main');
  git(root, 'push', 'origin', 'main');
  let result = run(publish, stale);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /newer main/i);
  assert.equal(git(remote, 'for-each-ref', '--format=%(refname)', 'refs/heads/marketplace'), '');

  const dirty = checkout();
  writeFileSync(join(dirty, 'uncommitted.txt'), 'Do not publish this');
  result = run(publish, dirty);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /clean/i);
  assert.equal(git(remote, 'for-each-ref', '--format=%(refname)', 'refs/heads/marketplace'), '');
});

test('validates plugin-local skill directories', async (t) => {
  const setupLocalBundle = (root) => {
    const manifest = createBundle(root);
    const localSkills = ['shared-one', 'shared-two'];
    const pluginRoot = join(root, 'plugins', 'frontend-toolkit');
    const skillsRoot = join(pluginRoot, 'skills');
    for (const name of localSkills) {
      mkdirSync(join(skillsRoot, name), { recursive: true });
      writeFileSync(join(skillsRoot, name, 'SKILL.md'), `# ${name}\n`);
    }
    manifest.skills = localSkills.map((name) => `./skills/${name}`);
    writeFileSync(join(pluginRoot, '.github', 'plugin.json'), JSON.stringify(manifest));
    return { manifest, pluginRoot, skillsRoot };
  };

  await t.test('accepts local skill directories', (t) => {
    const root = fixture(t);
    setupLocalBundle(root);
    const result = run(validate, root);
    assert.equal(result.status, 0, result.stderr);
  });

  await t.test('rejects paths that escape the plugin directory', (t) => {
    const root = fixture(t);
    const { manifest, pluginRoot } = setupLocalBundle(root);
    manifest.skills = ['../outside'];
    writeFileSync(join(pluginRoot, '.github', 'plugin.json'), JSON.stringify(manifest));
    const result = run(validate, root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /skill/i);
  });

  await t.test('rejects duplicate local skill paths', (t) => {
    const root = fixture(t);
    const { manifest, pluginRoot } = setupLocalBundle(root);
    manifest.skills = ['./skills/shared-one', './skills/shared-one'];
    writeFileSync(join(pluginRoot, '.github', 'plugin.json'), JSON.stringify(manifest));
    const result = run(validate, root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /duplicate/i);
  });

  await t.test('requires each local skill to contain a non-empty SKILL.md', (t) => {
    const root = fixture(t);
    const { pluginRoot } = setupLocalBundle(root);
    rmSync(join(pluginRoot, 'skills', 'shared-two', 'SKILL.md'));
    const result = run(validate, root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /shared-two.*SKILL\.md/);
  });

  await t.test('rejects local skill directories that are symlinks', (t) => {
    const root = fixture(t);
    const { manifest, pluginRoot, skillsRoot } = setupLocalBundle(root);
    const linkPath = join(skillsRoot, 'local-link');
    try {
      symlinkSync(join(skillsRoot, 'shared-one'), linkPath, 'junction');
    } catch (error) {
      t.skip(`Directory symlinks are unavailable: ${error.message}`);
      return;
    }
    manifest.skills = ['./skills/local-link'];
    writeFileSync(join(pluginRoot, '.github', 'plugin.json'), JSON.stringify(manifest));
    const result = run(validate, root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /symbolic link|skill/i);
  });
});

test('builds local bundles while leaving external plugins unfetched', (t) => {
  const root = fixture(t);
  createDeclaredBundle(root);
  const data = catalog(root);
  data.plugins.push({
    name: 'external-tool',
    description: 'An external plugin.',
    version: '1.0.0',
    source: { source: 'github', repo: 'owner/external-tool' },
  });
  saveCatalog(root, data);
  const result = run(build, root);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(join(root, 'plugins', 'external-tool')), false);
  assert.equal(existsSync(join(root, 'plugins', 'frontend-toolkit', 'skills', 'shared-one', 'SKILL.md')), true);
  assert.equal(run(validate, root).status, 0);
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
