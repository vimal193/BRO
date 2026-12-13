const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const React = require('react');
const esbuild = require('esbuild');

test('new app versions prompt for an explicit reload and check on focus', async () => {
  const states = []; let cursor = 0; let options; let cleanup; let reloads = 0;
  const listeners = new Map();
  const window = { location: { reload() { reloads += 1; } }, addEventListener: (key, fn) => listeners.set(key, fn), removeEventListener: (key) => listeners.delete(key) };
  const document = { visibilityState: 'visible', addEventListener: (key, fn) => listeners.set(key, fn), removeEventListener: (key) => listeners.delete(key) };
  const mod = { exports: {} };
  const code = esbuild.transformSync(fs.readFileSync(path.join(__dirname, '../src/PwaUpdateNotice.jsx'), 'utf8'), { loader: 'jsx', format: 'cjs' }).code;
  vm.runInNewContext(code, { React, module: mod, exports: mod.exports, window, document,
    require(name) {
      if (name === 'virtual:pwa-register/react') return { useRegisterSW(value) { options = value; } };
      return {
        useState(initial) { const slot = cursor++; if (!(slot in states)) states[slot] = initial;
          return [states[slot], (value) => { states[slot] = value; }]; },
        useRef(initial) { const slot = cursor++; if (!(slot in states)) states[slot] = { current: initial }; return states[slot]; },
        useEffect(fn) { cleanup = fn(); },
      };
    },
  });
  const render = () => { cursor = 0; return mod.exports.default(); };
  assert.equal(render(), null);
  let checks = 0;
  options.onRegisteredSW('/sw.js', { async update() { checks += 1; } });
  assert.equal(checks, 1);
  listeners.get('focus')(); assert.equal(checks, 2);
  document.visibilityState = 'hidden'; listeners.get('visibilitychange')(); assert.equal(checks, 2);
  document.visibilityState = 'visible'; listeners.get('visibilitychange')(); assert.equal(checks, 3);
  options.onNeedReload();
  assert.equal(reloads, 0);
  const tree = render();
  const button = React.Children.toArray(tree.props.children).find((child) => child.type === 'button');
  assert.equal(button.props.children, 'Update App');
  button.props.onClick(); assert.equal(reloads, 1);
  options.onRegisteredSW('/sw.js', { async update() { throw new Error('Offline'); } });
  await new Promise((resolve) => setImmediate(resolve));
  cleanup(); assert.equal(listeners.size, 0);
});

test('HTML and service-worker entry points revalidate rather than caching the app shell', () => {
  const config = JSON.parse(fs.readFileSync(path.join(__dirname, '../vercel.json'), 'utf8'));
  for (const source of ['/', '/index.html', '/sw.js', '/registerSW.js']) {
    assert(config.headers.find((rule) => rule.source === source)?.headers.some((header) => header.key === 'Cache-Control' && header.value === 'no-store'));
  }
});
