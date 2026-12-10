const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const React = require('react');
const esbuild = require('esbuild');

function fixture() {
  let screen = 'dashboard';
  const masterModule = { exports: {} };
  const masterCode = esbuild.transformSync(fs.readFileSync(path.join(__dirname, '../src/screens/TempleMasters.jsx'), 'utf8'), { loader: 'jsx', format: 'cjs' }).code;
  vm.runInNewContext(masterCode, { React, module: masterModule, exports: masterModule.exports, Intl,
    require: (name) => name === 'react' ? React : {},
  });
  const components = { dashboard: function Dashboard() {}, transactions: function Transactions() {} };
  const mod = { exports: {} };
  const code = esbuild.transformSync(fs.readFileSync(path.join(__dirname, '../src/screens/TempleWorkspace.jsx'), 'utf8'), { loader: 'jsx', format: 'cjs' }).code;
  vm.runInNewContext(code, { React, module: mod, exports: mod.exports,
    require(name) {
      if (name === 'react') return { useState: () => [screen, (value) => { screen = value; }] };
      if (name === './TempleMasters') return masterModule.exports;
      return { __esModule: true, default: name === './TempleDashboard' ? components.dashboard : components.transactions };
    },
  });
  return { render: (role) => mod.exports.default({ user: { id: 1, role } }), components };
}
const nodes = (tree) => !tree || typeof tree !== 'object' ? [] : [tree, ...React.Children.toArray(tree.props?.children).flatMap(nodes)];
const tabs = (tree) => nodes(tree).filter((node) => node.type === 'button');

test('manager navigation includes operational screens and Contributors only', () => {
  const f = fixture();
  let tree = f.render('manager');
  assert.deepEqual(tabs(tree).map((tab) => tab.props.children), ['Dashboard', 'Contributions', 'Expenses', 'Account Book', 'Contributors']);
  tabs(tree).find((tab) => tab.props.children === 'Contributors').props.onClick();
  tree = f.render('manager');
  assert(nodes(tree).some((node) => node.props?.kind === 'contributors'));
  tabs(tree).find((tab) => tab.props.children === 'Expenses').props.onClick();
  assert(nodes(f.render('manager')).some((node) => node.type === f.components.transactions));
});

test('admin retains all master tabs; losing admin role unmounts a restricted screen', () => {
  const f = fixture();
  const tree = f.render('admin');
  assert.deepEqual(tabs(tree).map((tab) => tab.props.children), ['Dashboard', 'Contributions', 'Expenses', 'Account Book', 'Expense Types', 'Expense Categories', 'Contributors', 'Employees']);
  tabs(tree).find((tab) => tab.props.children === 'Employees').props.onClick();
  assert(nodes(f.render('admin')).some((node) => node.props?.kind === 'employees'));
  const managerTree = f.render('manager');
  assert(!nodes(managerTree).some((node) => node.props?.kind === 'employees'));
  assert(nodes(managerTree).some((node) => node.type === f.components.dashboard));
});
