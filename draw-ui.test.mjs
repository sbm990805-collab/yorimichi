import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

// Exercise the production draw functions without booting the app or contacting a server.
// These are state-machine tests; layout, browser focus and announcements need browser QA.
const appSource = await fs.readFile(new URL('./public/app.js', import.meta.url), 'utf8');
const coreSource = await fs.readFile(new URL('./public/discovery-core.js', import.meta.url), 'utf8');
const functionNames = [
  'cancelDraw',
  'drawContext',
  'storedChoice',
  'renderFoodDraw',
  'startFoodDraw',
];
const productionFunctions = functionNames
  .map((name) => {
    const match = appSource.match(new RegExp(`^  function ${name}\\([^\\n]*\\) \\{[\\s\\S]*?^  \\}`, 'm'));
    assert.ok(match, `Production function ${name} must remain available to this harness`);
    return match[0];
  })
  .join('\n');

function fixture({ reducedMotion = false, records = {} } = {}) {
  const elements = new Map();
  function element(selector) {
    if (!elements.has(selector)) {
      const attributes = new Map();
      const classes = new Set();
      elements.set(selector, {
        value: '',
        textContent: '',
        disabled: false,
        hidden: false,
        htmlWrites: 0,
        _html: '',
        get innerHTML() { return this._html; },
        set innerHTML(value) { this._html = value; this.htmlWrites++; },
        setAttribute(name, value) { attributes.set(name, value); },
        getAttribute(name) { return attributes.get(name); },
        classList: {
          toggle(name, active) { if (active) classes.add(name); else classes.delete(name); },
          contains(name) { return classes.has(name); },
        },
      });
    }
    return elements.get(selector);
  }
  const state = {
    mode: 'real',
    // One second before JST midnight. The helper, not the fixture, computes day keys.
    now: Date.parse('2026-11-04T14:59:59.000Z'),
    reducedMotion,
    saves: [],
    scheduled: 0,
    rows: [
      { id: 't1', kind: 'real', city: 'tokyo', categoryIds: ['ramen'] },
      { id: 't2', kind: 'real', city: 'tokyo', categoryIds: ['sushi'] },
      { id: 'o1', kind: 'real', city: 'osaka', categoryIds: ['ramen'] },
    ],
  };
  const categories = ['ramen', 'sushi'].map((id) => ({
    id,
    name: { ja: id, ko: id, en: id },
  }));
  const callbacks = new Map();
  let timerId = 0;
  const context = vm.createContext({
    window: { matchMedia: () => ({ matches: state.reducedMotion }) },
    location: { pathname: '/' },
    $: element,
    directoryMode: () => state.mode === 'real',
    discoveryRows: () => state.rows,
    taxonomy: () => categories,
    directoryTaxonomy: () => categories,
    t: (key) => key,
    tr: (name) => name.en,
    esc: (value) => value,
    icon: () => '',
    save: (key, value) => state.saves.push({ key, value: JSON.parse(JSON.stringify(value)) }),
    setTimeout: (callback) => {
      const id = ++timerId;
      callbacks.set(id, callback);
      state.scheduled++;
      return id;
    },
    clearTimeout: (id) => callbacks.delete(id),
    discoveryDraft: { city: '' },
    routeToken: 1,
    lang: 'en',
    drawRecords: JSON.parse(JSON.stringify(records)),
    drawJob: null,
    drawGeneration: 0,
    lastDrawElement: null,
    lastDrawSignature: '',
  });
  vm.runInContext(coreSource, context);
  context.discovery = {
    ...context.YM_DISCOVERY,
    dayKey: () => context.YM_DISCOVERY.dayKey(state.now),
  };
  vm.runInContext(productionFunctions, context);
  const run = (code) => vm.runInContext(code, context);
  const fire = () => {
    assert.ok(context.drawJob, 'A draw must be active before firing its timer');
    const id = context.drawJob.timer;
    const callback = callbacks.get(id);
    assert.equal(typeof callback, 'function');
    callbacks.delete(id);
    callback();
  };
  run('renderFoodDraw()');
  return { context, state, element, run, fire, callbacks };
}

const allKey = '2026-11-04|real|all';

test('drawing disables the button and rejects double taps', () => {
  const f = fixture();
  f.run('startFoodDraw()');
  const timer = f.context.drawJob.timer;
  assert.equal(f.element('#draw-button').disabled, true);
  assert.equal(f.element('#draw-ticket').getAttribute('aria-busy'), 'true');
  f.run('startFoodDraw()');
  assert.equal(f.context.drawJob.timer, timer);
  assert.equal(f.state.scheduled, 1);
  assert.equal(f.state.saves.length, 0);
});

test('an explicit reroll avoids the immediately previous cuisine', () => {
  const f = fixture();
  f.run('startFoodDraw()');
  f.fire();
  const first = f.context.drawRecords[allKey].categoryId;
  f.run('startFoodDraw()');
  f.fire();
  assert.notEqual(f.context.drawRecords[allKey].categoryId, first);
  assert.equal(f.state.saves.length, 2);
  assert.equal(f.context.drawJob, null);
});

test('repeated poll renders neither reroll nor rewrite an unchanged result', () => {
  const f = fixture();
  f.run('startFoodDraw()');
  f.fire();
  const first = f.context.drawRecords[allKey].categoryId;
  const writes = f.element('#draw-ticket').htmlWrites;
  for (let i = 0; i < 5; i++) f.run('renderFoodDraw()');
  assert.equal(f.context.drawRecords[allKey].categoryId, first);
  assert.equal(f.state.saves.length, 1);
  assert.equal(f.state.scheduled, 1);
  assert.equal(f.element('#draw-ticket').htmlWrites, writes);
});

test('a region change cancels the timer and rejects its already-queued callback', () => {
  const f = fixture();
  f.run('startFoodDraw()');
  const stale = f.callbacks.get(f.context.drawJob.timer);
  f.element('#city').value = 'osaka';
  f.run('renderFoodDraw()');
  assert.equal(f.context.drawJob, null);
  assert.equal(f.callbacks.size, 0);
  stale();
  assert.equal(Object.keys(f.context.drawRecords).length, 0);
  assert.equal(f.state.saves.length, 0);
  assert.equal(f.element('#draw-matches').hidden, true);
});

test('a mode change also invalidates an in-flight result', () => {
  const f = fixture();
  f.run('startFoodDraw()');
  const stale = f.callbacks.get(f.context.drawJob.timer);
  f.state.mode = 'sample';
  f.state.rows = [{ id: 'sample1', city: 'tokyo', accepting: true, categoryIds: ['ramen'] }];
  f.run('renderFoodDraw()');
  stale();
  assert.equal(f.context.drawJob, null);
  assert.equal(f.state.saves.length, 0);
});

test('reduced motion reveals immediately without scheduling animation', () => {
  const f = fixture({ reducedMotion: true });
  f.run('startFoodDraw()');
  assert.ok(f.context.drawRecords[allKey]);
  assert.equal(f.state.scheduled, 0);
  assert.equal(f.context.drawJob, null);
  assert.equal(f.element('#draw-ticket').getAttribute('aria-busy'), 'false');
  assert.equal(f.element('#food-draw').classList.contains('is-drawing'), false);
});

test('a single cuisine is disclosed and cannot pretend to reroll', () => {
  const f = fixture();
  f.element('#city').value = 'osaka';
  f.run('renderFoodDraw()');
  assert.equal(f.element('#draw-limit').textContent, 'drawOnlyChoice');
  assert.equal(f.element('#draw-button').disabled, false);
  f.run('startFoodDraw()');
  f.fire();
  assert.equal(f.context.drawRecords['2026-11-04|real|osaka'].categoryId, 'ramen');
  assert.equal(f.element('#draw-button').disabled, true);
  f.run('startFoodDraw()');
  assert.equal(f.state.scheduled, 1);
  assert.equal(f.element('#draw-matches').hidden, false);
});

test('an empty cuisine pool disables drawing and explains the next step', () => {
  const f = fixture();
  f.state.rows = [];
  f.run('renderFoodDraw(); startFoodDraw()');
  assert.equal(f.element('#draw-button').disabled, true);
  assert.equal(f.element('#draw-limit').textContent, 'drawEmptyHelp');
  assert.equal(f.element('#draw-matches').hidden, true);
  assert.equal(f.state.scheduled, 0);
});

test('JST midnight starts a fresh daily context without automatically drawing', () => {
  const f = fixture({ reducedMotion: true });
  f.run('startFoodDraw()');
  const prior = f.context.drawRecords[allKey].categoryId;
  f.state.now += 1000;
  assert.equal(f.context.discovery.dayKey(), '2026-11-05');
  f.run('renderFoodDraw()');
  assert.equal(f.context.drawRecords[allKey].categoryId, prior);
  assert.equal(f.context.drawRecords['2026-11-05|real|all'], undefined);
  assert.equal(f.element('#draw-matches').hidden, true);
  assert.equal(f.element('#draw-button').disabled, false);
  assert.equal(f.state.saves.length, 1);
});

test('JST rollover during a draw rejects the previous day callback', () => {
  const f = fixture();
  f.run('startFoodDraw()');
  const stale = f.callbacks.get(f.context.drawJob.timer);
  f.state.now += 1000;
  f.run('renderFoodDraw()');
  stale();
  assert.equal(f.context.drawJob, null);
  assert.equal(f.state.saves.length, 0);
  assert.equal(Object.keys(f.context.drawRecords).length, 0);
});

test('a valid saved result is restored without animation or a new draw', () => {
  const f = fixture({ records: { [allKey]: { categoryId: 'sushi' } } });
  assert.match(f.element('#draw-ticket').innerHTML, /sushi/);
  assert.equal(f.element('#draw-matches').hidden, false);
  assert.equal(f.state.scheduled, 0);
  assert.equal(f.state.saves.length, 0);
});

test('a saved cuisine no longer present in the pool is not shown as a result', () => {
  const f = fixture({ records: { [allKey]: { categoryId: 'unknown-cuisine' } } });
  assert.equal(f.element('#draw-matches').hidden, true);
  assert.doesNotMatch(f.element('#draw-ticket').innerHTML, /unknown-cuisine/);
  assert.equal(f.element('#draw-button').disabled, false);
});
