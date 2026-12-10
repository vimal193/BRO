const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const React = require('react');
const esbuild = require('esbuild');

function fixture(handler) {
  const states = [];
  let index = 0;
  const effects = [];
  const requests = [];
  const source = fs.readFileSync(path.join(__dirname, '../src/screens/TempleMasters.jsx'), 'utf8') + '\nexport { MasterForm };';
  const code = esbuild.transformSync(source, { loader: 'jsx', format: 'cjs' }).code;
  const mod = { exports: {} };
  vm.runInNewContext(code, { React, module: mod, exports: mod.exports, AbortController, Intl,
    require(name) {
      if (name === 'react') return {
        useState(initial) { const slot = index++; if (!(slot in states)) states[slot] = typeof initial === 'function' ? initial() : initial;
          return [states[slot], (value) => { states[slot] = typeof value === 'function' ? value(states[slot]) : value; }]; },
        useEffect(fn) { effects.push(fn); },
        useRef(initial) { const slot = index++; if (!(slot in states)) states[slot] = { current: initial }; return states[slot]; },
      };
      return { api: async (...args) => { requests.push(args); return handler(...args); } };
    },
  });
  return { ...mod.exports, requests, effects,
    render(Component, props) { index = 0; effects.length = 0; return Component(props); },
  };
}
const nodes = (tree) => !tree || typeof tree !== 'object' ? [] : [tree, ...React.Children.toArray(tree.props?.children).flatMap(nodes)];
const find = (tree, predicate) => nodes(tree).find(predicate);
const tick = () => new Promise((resolve) => setImmediate(resolve));

test('master list supports loading, search, status filters, edit and add', async () => {
  const f = fixture(async () => ({ records: [
    { id: 1, name: 'Flower', display_order: 1, is_active: true },
    { id: 2, name: 'Oil', display_order: 2, is_active: false },
  ] }));
  const props = { kind: 'expense-types' };
  let tree = f.render(f.default, props);
  assert.equal(find(tree, (node) => node.type === 'button' && node.props.className === 'primary').props.disabled, true);
  f.effects[0](); await tick(); tree = f.render(f.default, props);
  assert.equal(nodes(tree).filter((node) => node.type === 'tbody')[0].props.children.length, 1);
  find(tree, (node) => node.props?.id === 'temple-master-status').props.onChange({ target: { value: 'all' } });
  tree = f.render(f.default, props);
  assert.equal(find(tree, (node) => node.type === 'tbody').props.children.length, 2);
  find(tree, (node) => node.props?.id === 'temple-master-search').props.onChange({ target: { value: 'oil' } });
  tree = f.render(f.default, props);
  assert.equal(find(tree, (node) => node.type === 'tbody').props.children.length, 1);
  find(tree, (node) => node.props?.['aria-label'] === 'Edit Oil').props.onClick();
  tree = f.render(f.default, props);
  assert.equal(tree.type, f.MasterForm);
  assert.equal(tree.props.record.id, 2);
  tree.props.onCancel(); tree = f.render(f.default, props);
  find(tree, (node) => node.type === 'button' && node.props.className === 'primary').props.onClick();
  tree = f.render(f.default, props);
  assert.equal(tree.props.record, null);
  assert(f.requests[0][0].startsWith('/tms/masters/'));
});

for (const kind of ['expense-types', 'expense-categories', 'contributors', 'employees']) {
  test(`${kind}: form saves typed values and active status through the TMS API`, async () => {
    let saved;
    const f = fixture(async (route, options) => ({ record: { ...options.body, id: 10 } }));
    const props = { kind, record: null, onSaved: (value) => { saved = value; }, onCancel() {} };
    let tree = f.render(f.MasterForm, props);
    const change = (key, value) => {
      find(tree, (node) => node.props?.name === key).props.onChange({ target: { value } });
      tree = f.render(f.MasterForm, props);
    };
    change('name', '  New Record  ');
    if (kind === 'contributors') { change('monthly_commitment', '500.25'); change('commitment_start_month', '2026-12'); }
    if (kind === 'employees') change('monthly_salary', '12500.50');
    find(tree, (node) => node.props?.type === 'checkbox').props.onChange({ target: { checked: false } });
    tree = f.render(f.MasterForm, props);
    await find(tree, (node) => node.type === 'form').props.onSubmit({ preventDefault() {} });
    assert.equal(f.requests[0][0], '/tms/masters/' + kind);
    assert.equal(f.requests[0][1].method, 'POST');
    assert.equal(saved.name, 'New Record');
    assert.equal(saved.is_active, false);
    if (kind === 'contributors') { assert.equal(saved.monthly_commitment, 500.25); assert.equal(saved.commitment_start_month, '2026-12-01'); assert.equal(saved.phone, null); }
    if (kind === 'employees') assert.equal(saved.monthly_salary, 12500.5);
  });
}

test('edit uses PUT, retains data after save failure, and supports cancel', async () => {
  let canceled = false;
  const f = fixture(async () => { throw new Error('Name already exists'); });
  const props = { kind: 'expense-types', record: { id: 9, name: 'Flower', display_order: 2, is_active: true }, onSaved() { throw new Error('Unexpected save'); }, onCancel() { canceled = true; } };
  let tree = f.render(f.MasterForm, props);
  await find(tree, (node) => node.type === 'form').props.onSubmit({ preventDefault() {} });
  tree = f.render(f.MasterForm, props);
  assert.equal(f.requests[0][0], '/tms/masters/expense-types/9');
  assert.equal(f.requests[0][1].method, 'PUT');
  assert.equal(find(tree, (node) => node.props?.role === 'alert').props.children, 'Name already exists');
  assert.equal(find(tree, (node) => node.props?.name === 'name').props.value, 'Flower');
  find(tree, (node) => node.type === 'button' && node.props.type === 'button').props.onClick();
  assert(canceled);
});

test('list errors provide a retry action', async () => {
  const f = fixture(async () => { throw new Error('Unavailable'); });
  const props = { kind: 'employees' };
  f.render(f.default, props); f.effects[0](); await tick();
  const tree = f.render(f.default, props);
  assert(find(tree, (node) => node.props?.role === 'alert'));
  const retry = find(tree, (node) => node.type === 'button' && node.props.children === 'Retry');
  assert(retry);
  retry.props.onClick();
});
