const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const React = require('react');
const esbuild = require('esbuild');

function fixture(apps, remembered) {
  const states = [];
  let cursor = 0;
  const effects = [];
  const requests = [];
  const tokens = [];
  const storage = new Map(remembered ? [['active_app_1', remembered]] : []);
  const source = fs.readFileSync(path.join(__dirname, '../src/App.jsx'), 'utf8') + '\nexport { AppHeader, BroApp };';
  const code = esbuild.transformSync(source, { loader: 'jsx', format: 'cjs' }).code;
  const mod = { exports: {} };
  vm.runInNewContext(code, {
    React, module: mod, exports: mod.exports, AbortController, setTimeout,
    sessionStorage: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    require(name) {
      if (name === 'react') return {
        useState(initial) {
          const index = cursor++;
          if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial;
          return [states[index], (value) => { states[index] = typeof value === 'function' ? value(states[index]) : value; }];
        },
        useEffect(fn) { effects.push(fn); },
      };
      if (name === './api') return {
        setToken: (value) => tokens.push(value),
        api: async (route) => { requests.push(route); return { user: { id: 1, name: 'Test User', role: 'staff', apps } }; },
      };
      return { default: function Screen() {} , __esModule: true };
    },
  });
  return { ...mod.exports, requests, tokens, storage,
    render() { cursor = 0; effects.length = 0; return mod.exports.default(); },
    async signIn() { effects[0](); await new Promise((resolve) => setImmediate(resolve)); },
  };
}
function nodes(tree) {
  if (!tree || typeof tree !== 'object') return [];
  return [tree, ...React.Children.toArray(tree.props?.children).flatMap(nodes)];
}

test('dual-access admin switches applications without a second login', async () => {
  const f = fixture([{ id: 'bro', role: 'admin' }, { id: 'tms', role: 'admin' }]);
  f.render(); await f.signIn();
  let tree = f.render();
  assert.equal(tree.type, f.BroApp);
  assert.equal(tree.props.user.role, 'admin');
  const header = f.AppHeader(tree.props);
  const select = nodes(header).find((node) => node.type === 'select');
  assert.equal(nodes(select).filter((node) => node.type === 'option').length, 2);
  select.props.onChange({ target: { value: 'tms' } });
  tree = f.render();
  const tmsHeader = nodes(tree).find((node) => node.type === f.AppHeader);
  assert.equal(tmsHeader.props.activeApp, 'tms');
  assert.equal(f.storage.get('active_app_1'), 'tms');
  tmsHeader.props.onSwitch('bro');
  assert.equal(f.render().type, f.BroApp);
  assert.deepEqual(f.requests, ['/users/me']);
});

test('TMS-only manager sees no switcher and never mounts BRO', async () => {
  const f = fixture([{ id: 'tms', role: 'manager' }], 'bro');
  f.render(); await f.signIn();
  const tree = f.render();
  assert(!nodes(tree).some((node) => node.type === f.BroApp));
  const headerProps = nodes(tree).find((node) => node.type === f.AppHeader).props;
  assert.equal(headerProps.user.role, 'manager');
  assert.equal(headerProps.activeApp, 'tms');
  assert(!nodes(f.AppHeader(headerProps)).some((node) => node.type === 'select'));
  headerProps.onSwitch('bro');
  assert(!nodes(f.render()).some((node) => node.type === f.BroApp));
  assert.deepEqual(f.requests, ['/users/me']);
});

test('BRO-only access preserves BRO screens; role is taken from BRO membership', async () => {
  const f = fixture([{ id: 'bro', role: 'admin' }], 'tms');
  f.render(); await f.signIn();
  const tree = f.render();
  assert.equal(tree.type, f.BroApp);
  assert.equal(tree.props.user.role, 'admin');
  assert(!nodes(f.AppHeader(tree.props)).some((node) => node.type === 'select'));
});

test('remembered selection is restored only for an authorized app', async () => {
  const f = fixture([{ id: 'bro', role: 'staff' }, { id: 'tms', role: 'admin' }], 'tms');
  f.render(); await f.signIn();
  const header = nodes(f.render()).find((node) => node.type === f.AppHeader);
  assert.equal(header.props.activeApp, 'tms');
  assert.equal(header.props.user.role, 'admin');
  header.props.onLogout();
  assert.deepEqual(f.tokens, [null]);
  assert(!nodes(f.render()).some((node) => node.type === f.AppHeader));
});
