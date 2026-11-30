import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const config = JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url)));
const capability = JSON.parse(readFileSync(new URL('../src-tauri/capabilities/main.json', import.meta.url)));
assert.equal(config.build.frontendDist, '../../web/dist-desktop');
assert.equal(config.bundle.active, true);
assert.deepEqual(config.bundle.targets, ['nsis']);
assert.equal(config.identifier, 'com.schoolhub.desktop');
assert.equal(config.app.windows[0].devtools, false);
assert.deepEqual(capability.permissions, ["allow-desktop-request", "allow-desktop-select-school", "allow-desktop-remember-session", "allow-desktop-resume-session", "allow-desktop-forget-session", "allow-desktop-register-device", "allow-desktop-check-update", "allow-desktop-install-update"]);
assert(!config.app.security.csp.includes('unsafe-eval'));
const directives = new Map(config.app.security.csp.split(';').map(directive => {
  const [name, ...sources] = directive.trim().split(/\s+/);
  return [name, sources];
}));
assert.deepEqual(directives.get('default-src'), ["'self'"]);
assert.deepEqual(directives.get('script-src'), ["'self'"]);
assert.deepEqual(directives.get('connect-src'), ["'self'", 'ipc:', 'http://ipc.localhost']);
for (const [name, sources] of directives) {
  const approvedRemoteImages = name === 'img-src' ? ['https:'] : [];
  const approvedIpc = name === 'connect-src' ? ['http://ipc.localhost'] : [];
  assert(sources.every(source => !/^https?:/.test(source)
    || approvedRemoteImages.includes(source) || approvedIpc.includes(source)), `Unexpected remote source in ${name}`);
}
console.log('Desktop configuration checks passed');

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)));
const cargo = readFileSync(new URL('../src-tauri/Cargo.toml', import.meta.url), 'utf8');
assert.equal(config.version, pkg.version);
assert.equal(cargo.match(/^version = "([^"]+)"/m)?.[1], pkg.version);
