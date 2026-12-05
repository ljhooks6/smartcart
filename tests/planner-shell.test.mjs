import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const loaded = new Map();
const css = new Proxy({}, { get: (_target, name) => name === '__esModule' ? undefined : name });
function load(relative) {
  if (relative.endsWith('.css')) return css;
  const file = path.resolve(relative);
  if (loaded.has(file)) return loaded.get(file).exports;
  const script = { exports: {} };
  loaded.set(file, script);
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  new Function('require', 'module', 'exports', outputText)(id => {
    if (id === 'next/image') return () => null;
    if (!id.startsWith('.') && !id.startsWith('@/')) return require(id);
    const base = id.startsWith('@/') ? path.resolve(id.slice(2)) : path.resolve(path.dirname(file), id);
    return load(base.endsWith('.css') ? base : existsSync(base + '.tsx') ? base + '.tsx' : base + '.ts');
  }, script, script.exports);
  return script.exports;
}

const { plannerHref, readPlannerView, plannerPrimaryViews, plannerMoreViews } = load('lib/planner-view.ts');
const { PlannerPanel, PlannerShell } = load('components/planner/planner-shell.tsx');
const { TodaySummary } = load('components/planner/today-summary.tsx');
const { SmartCartWeekDashboard } = load('components/smart-cart-week-dashboard.tsx');
const noop = () => {};

test('planner URLs round-trip all eight existing task destinations and fall back to Week safely', () => {
  for (const view of [...plannerPrimaryViews, ...plannerMoreViews]) {
    const href = plannerHref(view, '?fixture=1&view=week');
    assert.equal(href.split('?')[0], '/planner');
    assert.equal(readPlannerView(href.split('?')[1]), view);
    assert.match(href, /fixture=1/);
  }
  for (const search of ['', '?view=', '?view=ideas', '?view=__proto__', '?view=constructor', '?view=https://example.invalid', '?view=/admin/beta']) {
    assert.equal(readPlannerView(search), 'week');
  }
});

test('both planned navigation layouts use real links and expose the current location and skip target', () => {
  const markup = renderToStaticMarkup(React.createElement(PlannerShell,
    { view: 'pantry', onNavigate: noop, onAccount: noop, status: React.createElement('p', { role: 'status' }, 'Saved') },
    React.createElement(PlannerPanel, { view: 'pantry', active: true }, 'Shared pantry'),
    React.createElement(PlannerPanel, { view: 'plan', active: false }, 'Hidden planning form')));
  assert.match(markup, /href="#planner-main"[^>]*>Skip to planner content/);
  assert.match(markup, /<main id="planner-main"[^>]+tabindex="-1"/);
  assert.match(markup, /href="\/planner\?view=pantry" aria-current="page"/);
  assert.match(markup, /aria-expanded="false" aria-controls="[^"]+" data-active="true"/);
  assert.match(markup, /<section hidden="" aria-label="Plan"/);
  assert.match(markup, /<p role="status">Saved<\/p>/);
  assert.match(markup, /aria-haspopup="dialog"/);
  assert.doesNotMatch(markup, /\/admin\/|view=ideas|checkout/);
});

test('Today handles empty, pending and blocked owner states without inventing a recipe', () => {
  const props = { onNavigate: noop, meals: [], hasSelectedMeals: false, groceryCount: 0, collectedCount: 0,
    pantryCheckCount: 0, vaultCount: 0, hasOptions: false, isPlanning: false, onViewProgress: noop };
  const render = overrides => renderToStaticMarkup(React.createElement(TodaySummary, { ...props, ...overrides }));
  assert.match(render(), /No meals scheduled yet/);
  assert.match(render(), /Plan your week/);
  assert.match(render({ isPlanning: true }), /View planning progress/);
  assert.match(render({ isPlanning: true, onReviewRecovery: noop }), /Review current kitchen preferences/);
  assert.doesNotMatch(render({ isPlanning: true, onReviewRecovery: noop }), /View planning progress/);
});

test('Today distinguishes chosen unscheduled meals and unknown pantry amounts from shopping completion', () => {
  const markup = renderToStaticMarkup(React.createElement(TodaySummary, {
    onNavigate: noop, meals: [], hasSelectedMeals: true, groceryCount: 3, collectedCount: 3,
    pantryCheckCount: 1, vaultCount: 2, hasOptions: true, isPlanning: false, onViewProgress: noop,
  }));
  assert.match(markup, /Get ready to shop/);
  assert.match(markup, /3 of 3 items collected/);
  assert.match(markup, /1 pantry item needs a quantity check/);
  assert.match(markup, /No meals scheduled yet/);
  assert.match(markup, /2 recipes/);
});

test('Week shows seven days and keeps undated and historical meal kinds separate', () => {
  const markup = renderToStaticMarkup(React.createElement(SmartCartWeekDashboard, {
    dinners: [{ day: 'Breakfast 1', name: 'Saved oats', scheduledDay: 'Monday' }, { day: 'Day 2', name: 'Flexible dinner' }],
    desserts: [{ day: 'Sweet Treat 1', name: 'Pear crumble', scheduledDay: 'Sunday' }],
    cookedCount: 0, groceryCount: 0, collectedCount: 0, pantryCount: 0, estimatedCost: 'Estimate unavailable',
    budget: '$80', overBudget: false, hasIngredients: true, hasOptions: true, vaultCount: 0, onNavigate: noop,
  }));
  for (const day of ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']) {
    assert.match(markup, new RegExp(`>${day}<`));
  }
  assert.match(markup, /Monday<\/h3>.*Saved oats.*Breakfast/);
  assert.match(markup, /Sunday<\/h3>.*Pear crumble.*Sweet Treat/);
  assert.match(markup, /Unscheduled meals<\/h3>.*Flexible dinner/);
});
