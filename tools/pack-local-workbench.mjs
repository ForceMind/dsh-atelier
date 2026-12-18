// node tools/pack-local-workbench.mjs "E:\Atelier packages"
// Build only in a disposable directory. Never run package lifecycle scripts.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {constants, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync,
  readFileSync, rmSync, writeFileSync} from 'node:fs';
import {isAbsolute, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const name = '@local/dsh-atelier';
const output = process.argv[2];
assert(process.argv.length === 3 && isAbsolute(output) &&
  (process.platform !== 'win32' || /^(?:[a-z]:[\\/]|[\\/]{2}[^\\/]+[\\/][^\\/]+)/i.test(output)),
  'Usage: node tools/pack-local-workbench.mjs <absolute-output-directory>');

function source(file) {
  const path = join(root, file);
  assert(lstatSync(path).isFile(), `Expected regular file: ${file}`);
  return readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
}
const pkg = JSON.parse(source('package.json'));
const {version, description, author, license, type, engines, dependencies, dsh} = pkg;
assert.equal(pkg.name, 'dsh-atelier-plugin');
assert.equal(type, 'module');
assert.match(version, /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[a-zA-Z][a-zA-Z0-9-]*(?:\.(?:0|[1-9]\d*|[a-zA-Z][a-zA-Z0-9-]*))*)?$/);
assert(engines.dsh && dsh.client.platform === 'web');
assert.equal(dsh.bundle.patch, './cordis.patch.yml');
assert.deepEqual(pkg.exports, {'.':'./host.js', './client':'./client.js', './package.json':'./package.json',
  './locale/*.json':'./locale/*.json', './icon':'./icon.svg'});
assert.deepEqual(Object.keys(dependencies).sort(), ['@deepseek-ai/schemastery', 'zod']);
const target = resolve(output, `local-dsh-atelier-${version}.tgz`);
assert(!existsSync(target), `Refusing to overwrite ${target}`);

const runtime = ['host.js', 'client.js', 'model-manager.mjs', 'reply-draft-context.mjs',
  'reply-style.mjs', 'reply-draft.mjs', 'reply-prediction.mjs', 'reply-feedback.mjs', 'ui-format.mjs',
  'price-book.mjs', 'price-catalog.mjs', 'cache-diagnostics.mjs', 'core.mjs'];
const buildInputs = ['build-client.mjs', 'client-source.js', 'activity.mjs', 'ui-format.mjs',
  'metric-details.mjs', 'session-recency.mjs', 'model-settings-ui.mjs', 'price-editor.mjs',
  'reasoning-appearance.mjs', 'integration-hub.mjs', 'reply-draft-ui.mjs'];
const files = [...runtime, 'cordis.patch.yml', 'icon.svg', 'locale/en.json', 'locale/zh.json', 'LICENSE'];
const manifest = {name, version, private:true, description, author, license, type, engines,
  exports:pkg.exports, files, dependencies, dsh};

function localize(text) {
  assert(text.includes(`'${pkg.name}'`), 'Missing public package identity');
  const local = text.replaceAll(`'${pkg.name}'`, `'${name}'`);
  assert(!local.includes(pkg.name), 'Unconverted package identity');
  return local;
}
function checkBuild(file, text) {
  const builds = [...text.matchAll(/\bbuild\s*:\s*['"]([^'"]+)['"]/g)];
  assert(builds.length && builds.every(m => m[1] === `atelier-${version}`), `Version mismatch: ${file}`);
  if (file === 'host.js') assert(text.includes(`entry.id==='${name}'`));
  else assert(text.includes(`window.__ModuleLoader__.load({\n  id: '${name}'`));
}

// Parse static imports and re-exports with Node's parser, without evaluating the plugin.
function checkImports(cwd) {
  const parser = `
    const {SourceTextModule} = require('node:vm');
    const graph = {};
    for (const file of process.argv.slice(1)) {
      const text = require('node:fs').readFileSync(file, 'utf8');
      const mod = new SourceTextModule(text, {identifier:file});
      graph[file] = mod.moduleRequests?.map(r => r.specifier) ?? mod.dependencySpecifiers;
    }
    process.stdout.write(JSON.stringify(graph));`;
  const graph = JSON.parse(execFileSync(process.execPath, ['--experimental-vm-modules',
    '--no-warnings', '--input-type=commonjs', '-e', parser, ...runtime], {cwd, encoding:'utf8'}));
  const seen = new Set();
  function visit(file) {
    if (seen.has(file)) return;
    seen.add(file);
    const text = readFileSync(join(cwd, file), 'utf8');
    assert.doesNotMatch(text, /\bimport\s*\(/, `Unexpected dynamic import in ${file}`);
    if (file === 'client.js') {
      assert.deepEqual(graph[file], []);
      assert.doesNotMatch(text.replaceAll("require('react')", ''), /\brequire\s*\(/);
      return;
    }
    assert.doesNotMatch(text, /\brequire\s*\(/);
    for (const spec of graph[file]) {
      if (spec === 'node:crypto' || Object.hasOwn(dependencies, spec)) continue;
      assert(spec.startsWith('./') && runtime.includes(spec.slice(2)), `Unexpected import ${spec} in ${file}`);
      visit(spec.slice(2));
    }
  }
  visit('host.js');
  visit('client.js');
  assert.deepEqual(seen, new Set(runtime), 'Unused runtime file in allowlist');
}

mkdirSync(output, {recursive:true});
const tmp = mkdtempSync(join(resolve(output), '.atelier-pack-'));
try {
  const stage = join(tmp, 'package');
  mkdirSync(join(stage, 'locale'), {recursive:true});
  const put = (file, text) => writeFileSync(join(stage, file), text, {flag:'wx'});
  for (const file of buildInputs) {
    let text = source(file);
    if (file === 'client-source.js') {
      text = localize(text);
      checkBuild(file, text);
    }
    writeFileSync(join(tmp, file), text, {flag:'wx'});
  }
  execFileSync(process.execPath, ['build-client.mjs'], {cwd:tmp});
  for (const file of runtime) {
    let text = file === 'client.js' ? readFileSync(join(tmp, file), 'utf8') : source(file);
    if (file === 'host.js') text = localize(text);
    if (file === 'host.js' || file === 'client.js') checkBuild(file, text);
    assert(!text.includes(pkg.name), `Stale public identity in ${file}`);
    put(file, text);
  }
  checkImports(stage);
  const patch = localize(source('cordis.patch.yml'));
  assert.equal(patch.trimEnd(), `- insert:\n    - id: dsh-atelier\n      name: '${name}'\n      config: {}`);
  put('cordis.patch.yml', patch);
  assert(lstatSync(join(root, 'locale')).isDirectory());
  for (const file of ['locale/en.json', 'locale/zh.json']) {
    const text = source(file);
    const {meta} = JSON.parse(text);
    assert(meta.title.trim() && meta.description.trim() && !meta.detail, `Invalid or incomplete ${file}`);
    put(file, text);
  }
  const icon = source('icon.svg');
  assert(Buffer.byteLength(icon) <= 256 * 1024);
  assert.match(icon, /^\s*<svg\s[^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"[^>]*>[\s\S]*<path\s[\s\S]*<\/svg>\s*$/);
  put('icon.svg', icon);
  put('LICENSE', source('LICENSE'));
  put('package.json', JSON.stringify(manifest, null, 2) + '\n');

  const entries = ['package.json', ...files].map(file => `package/${file}`);
  const tar = process.platform === 'win32' ? 'tar.exe' : 'tar';
  execFileSync(tar, ['-czf', 'bundle.tgz', ...entries], {cwd:tmp});
  const listing = execFileSync(tar, ['-tzf', 'bundle.tgz'], {cwd:tmp, encoding:'utf8'});
  assert.deepEqual(listing.trimEnd().split(/\r?\n/).sort(), entries.sort());
  const archive = join(tmp, 'bundle.tgz');
  const sha256 = createHash('sha256').update(readFileSync(archive)).digest('hex');
  copyFileSync(archive, target, constants.COPYFILE_EXCL);
  console.log(JSON.stringify({target, name, version, sha256, entries}, null, 2));
} finally {
  rmSync(tmp, {recursive:true, force:true, maxRetries:3});
}
