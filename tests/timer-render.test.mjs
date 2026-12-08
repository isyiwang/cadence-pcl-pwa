/**
 * Regression tests for live timer DOM stability (prevents CSS entrance-animation flashing
 * and dropped taps during 200-250ms timer ticks).
 *
 * Run with: node --test tests/timer-render.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { updateFloatingRestTimerDOM, updateIntervalPlayerDOM } from '../js/timer-view.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

// ---------- Minimal Standards-Compatible Fake DOM for Node Tests ----------
function camelToDataAttr(prop) {
  return 'data-' + prop.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
}

function dataAttrToCamel(attr) {
  return attr
    .slice(5)
    .replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
}

class FakeClassList {
  constructor(el) {
    this._el = el;
  }
  _getSet() {
    const raw = (this._el.attrs.get('class') || '').trim();
    return new Set(raw ? raw.split(/\s+/) : []);
  }
  _save(set) {
    this._el.attrs.set('class', [...set].join(' '));
  }
  contains(cls) {
    return this._getSet().has(cls);
  }
  add(...names) {
    const s = this._getSet();
    for (const n of names) if (n) s.add(n);
    this._save(s);
  }
  remove(...names) {
    const s = this._getSet();
    for (const n of names) s.delete(n);
    this._save(s);
  }
  toggle(name, force) {
    const s = this._getSet();
    const shouldAdd = force === undefined ? !s.has(name) : Boolean(force);
    if (shouldAdd) s.add(name);
    else s.delete(name);
    this._save(s);
    return shouldAdd;
  }
}

class FakeElement {
  constructor(tagName) {
    this.tagName = tagName.toUpperCase();
    this.attrs = new Map();
    this.children = [];
    this.style = {};
    this._textContent = '';
    this._innerHTML = '';
    this.innerHTMLWrites = 0;
    this.classList = new FakeClassList(this);
    this.dataset = new Proxy(
      {},
      {
        get: (_, prop) => {
          if (typeof prop !== 'string') return undefined;
          return this.attrs.get(camelToDataAttr(prop));
        },
        set: (_, prop, val) => {
          if (typeof prop === 'string') {
            this.attrs.set(camelToDataAttr(prop), String(val));
          }
          return true;
        },
      }
    );
  }

  get className() {
    return this.attrs.get('class') || '';
  }

  set className(val) {
    this.attrs.set('class', String(val));
  }

  get textContent() {
    if (this.children.length === 0) return this._textContent;
    return this.children.map((c) => c.textContent).join('');
  }

  set textContent(val) {
    this.children = [];
    this._textContent = String(val ?? '');
  }

  get innerHTML() {
    return this._innerHTML;
  }

  set innerHTML(html) {
    this.innerHTMLWrites += 1;
    this._innerHTML = String(html ?? '');
    this._textContent = '';
    this.children = parseHTMLFragment(this._innerHTML);
  }

  matches(selector) {
    const s = selector.trim();
    if (s.startsWith('.')) {
      return this.classList.contains(s.slice(1));
    }
    const attrEq = s.match(/^\[([a-z0-9-]+)="([^"]*)"\]$/i);
    if (attrEq) {
      return this.attrs.get(attrEq[1]) === attrEq[2];
    }
    const attrHas = s.match(/^\[([a-z0-9-]+)\]$/i);
    if (attrHas) {
      return this.attrs.has(attrHas[1]);
    }
    return this.tagName === s.toUpperCase();
  }

  querySelectorAll(selector) {
    const out = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (child.matches(selector)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
}

const VOID_TAGS = new Set(['img', 'input', 'br', 'hr', 'meta', 'link']);

function parseHTMLFragment(html) {
  const root = new FakeElement('fragment');
  const stack = [root];
  const tokenRe = /<\/([a-zA-Z0-9-]+)\s*>|<([a-zA-Z0-9-]+)([^>]*?)(\/?)>|([^<]+)/g;
  let m;
  while ((m = tokenRe.exec(html)) !== null) {
    const [, closeTag, openTag, rawAttrs, selfClose, text] = m;
    if (closeTag) {
      if (stack.length > 1) stack.pop();
    } else if (openTag) {
      const el = new FakeElement(openTag);
      const attrRe = /([a-zA-Z0-9:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g;
      let am;
      while ((am = attrRe.exec(rawAttrs || '')) !== null) {
        const [, name, dq, sq] = am;
        el.attrs.set(name, dq ?? sq ?? '');
      }
      stack[stack.length - 1].children.push(el);
      if (!selfClose && !VOID_TAGS.has(openTag.toLowerCase())) {
        stack.push(el);
      }
    } else if (text) {
      const parent = stack[stack.length - 1];
      if (parent.children.length === 0) {
        parent._textContent += text;
      }
    }
  }
  return root.children;
}

// ---------- Tests ----------

test('Floating Rest Timer mounts once and preserves DOM node identity across 25 ticks (no animation flashing)', () => {
  const root = new FakeElement('div');
  const headerBtn = new FakeElement('button');

  const first = updateFloatingRestTimerDOM(
    root,
    {
      visible: true,
      expanded: false,
      running: true,
      finished: false,
      totalSec: 90,
      remainingSec: 90,
      formatted: '01:30',
      progressPct: 0,
      label: 'Dumbbell Flat Bench Press',
    },
    headerBtn
  );

  assert.equal(first.mounted, true);
  assert.equal(first.reused, false);
  assert.equal(root.innerHTMLWrites, 1, 'root container should only write innerHTML once on initial mount');
  assert.equal(headerBtn.classList.contains('active'), true);

  const cardNode = root.querySelector('.floating-rest');
  const timeNode = cardNode.querySelector('[data-rest-time]');
  const actionsNode = cardNode.querySelector('[data-rest-actions]');
  const dismissBtn = cardNode.querySelector('[data-rest-action="dismiss"]');
  const pauseBtn = cardNode.querySelector('[data-rest-action="pause"]');
  assert.ok(cardNode, 'expected .floating-rest to be mounted');
  assert.ok(dismissBtn, 'expected dismiss button to be mounted');

  // Simulate 25 ticks at 200ms intervals (5 seconds of countdown)
  for (let tick = 1; tick <= 25; tick++) {
    const elapsedSec = tick * 0.2;
    const remSec = Math.ceil(90 - elapsedSec);
    const mm = String(Math.floor(remSec / 60)).padStart(2, '0');
    const ss = String(remSec % 60).padStart(2, '0');
    const pct = (elapsedSec / 90) * 100;

    const res = updateFloatingRestTimerDOM(
      root,
      {
        visible: true,
        expanded: false,
        running: true,
        finished: false,
        totalSec: 90,
        remainingSec: remSec,
        formatted: `${mm}:${ss}`,
        progressPct: pct,
        label: 'Dumbbell Flat Bench Press',
      },
      headerBtn
    );

    assert.equal(res.reused, true, `tick ${tick} must reuse existing .floating-rest DOM node`);
    assert.strictEqual(root.querySelector('.floating-rest'), cardNode, `tick ${tick} replaced .floating-rest (would restart restSlideUp flash!)`);
    assert.strictEqual(cardNode.querySelector('[data-rest-action="dismiss"]'), dismissBtn, `tick ${tick} recreated dismiss button (would drop clicks!)`);
    assert.strictEqual(cardNode.querySelector('[data-rest-action="pause"]'), pauseBtn, `tick ${tick} recreated pause button`);
  }

  assert.equal(root.innerHTMLWrites, 1, 'root innerHTML must never be rewritten during active countdown ticks');
  assert.equal(actionsNode.innerHTMLWrites, 1, 'action buttons must never be rewritten during active countdown ticks');
  assert.equal(timeNode.textContent, '01:25');
  assert.equal(cardNode.querySelector('[data-rest-progress]').style.width, '5.6%');
});

test('Floating Rest Timer handles pause, presets expand, finish, and dismiss without recreating the container', () => {
  const root = new FakeElement('div');
  const headerBtn = new FakeElement('button');

  const base = {
    visible: true,
    expanded: false,
    running: true,
    finished: false,
    totalSec: 90,
    remainingSec: 60,
    formatted: '01:00',
    progressPct: 33.3,
    label: 'Bulgarian Split Squat',
  };

  updateFloatingRestTimerDOM(root, base, headerBtn);
  const cardNode = root.querySelector('.floating-rest');
  const pauseBtn = cardNode.querySelector('[data-rest-action="pause"]');

  // Pause -> updates button label in place without replacing buttons or container
  updateFloatingRestTimerDOM(root, { ...base, running: false }, headerBtn);
  assert.strictEqual(root.querySelector('.floating-rest'), cardNode);
  assert.strictEqual(cardNode.querySelector('[data-rest-action="pause"]'), pauseBtn);
  assert.equal(pauseBtn.textContent, 'Play');

  // Expand presets -> renders presets row without replacing container
  updateFloatingRestTimerDOM(root, { ...base, running: false, expanded: true }, headerBtn);
  assert.strictEqual(root.querySelector('.floating-rest'), cardNode);
  assert.equal(cardNode.querySelectorAll('[data-rest-preset]').length, 4);
  assert.equal(cardNode.querySelector('[data-rest-meta]').textContent, 'Tap to collapse');

  // Finish -> switches to finished class & GO! without replacing container
  updateFloatingRestTimerDOM(
    root,
    { ...base, running: false, finished: true, remainingSec: 0, formatted: '00:00', progressPct: 100 },
    headerBtn
  );
  assert.strictEqual(root.querySelector('.floating-rest'), cardNode);
  assert.equal(cardNode.classList.contains('finished'), true);
  assert.equal(cardNode.querySelector('[data-rest-time]').textContent, 'GO!');
  assert.ok(cardNode.querySelector('[data-rest-action="restart"]'));

  // Dismiss -> cleanly unmounts and deactivates header button
  const dismissed = updateFloatingRestTimerDOM(root, { ...base, visible: false }, headerBtn);
  assert.equal(dismissed.mounted, false);
  assert.equal(root.querySelector('.floating-rest'), null);
  assert.equal(headerBtn.classList.contains('active'), false);
});

test('Guided Cycling Interval Player mounts once and preserves DOM node identity across ticks & block transitions', () => {
  const mount = new FakeElement('div');
  const day = {
    dayKey: 'W1D2',
    type: 'cycling',
    durationMin: 44,
    intervals: [
      { label: 'Warmup Spin', kind: 'warmup', zone: 'Z1-Z2', rpm: '85-95', rpe: '3-4', durationSec: 480, cue: 'Easy spin.' },
      { label: 'Cadence Work 1', kind: 'work', zone: 'Z2-Z3', rpm: '90-95', rpe: '6-7', durationSec: 360, cue: 'Smooth circles.' },
    ],
  };

  const makeState = (blockIndex, blockFormatted, blockPct, overallPct, running = true) => ({
    open: true,
    running,
    finished: false,
    blockIndex,
    intervals: day.intervals,
    currentBlock: day.intervals[blockIndex],
    nextBlock: day.intervals[blockIndex + 1] || null,
    blockFormatted,
    totalRemainingFormatted: '43:00',
    blockPct,
    overallPct,
  });

  const first = updateIntervalPlayerDOM(mount, day, makeState(0, '08:00', 0, 0), true);
  assert.equal(first.open, true);
  assert.equal(first.reused, false);
  assert.equal(mount.innerHTMLWrites, 1);

  const playerNode = mount.querySelector('.interval-player');
  const playBtn = playerNode.querySelector('[data-interval-action="play-pause"]');
  assert.ok(playerNode);
  assert.equal(playBtn.textContent, 'Pause Interval');

  // 25 ticks across both blocks
  for (let i = 1; i <= 25; i++) {
    const blkIdx = i > 15 ? 1 : 0;
    const res = updateIntervalPlayerDOM(
      mount,
      day,
      makeState(blkIdx, `07:${String(60 - i).padStart(2, '0')}`, i * 2, i),
      true
    );
    assert.equal(res.reused, true, `interval tick ${i} must reuse .interval-player node`);
    assert.strictEqual(mount.querySelector('.interval-player'), playerNode);
    assert.strictEqual(playerNode.querySelector('[data-interval-action="play-pause"]'), playBtn);
  }

  assert.equal(mount.innerHTMLWrites, 1, 'mount innerHTML must never be rewritten on cycling interval ticks');
  assert.equal(playerNode.querySelector('[data-interval-block-name]').textContent, 'Cadence Work 1');
  assert.equal(playerNode.querySelector('[data-interval-zone]').className, 'zone-badge work');
  const timelineRows = playerNode.querySelectorAll('[data-interval-jump]');
  assert.equal(timelineRows[0].classList.contains('past'), true);
  assert.equal(timelineRows[1].classList.contains('current'), true);
});

test('Regression guard: js/app.js delegates both ticking timers to js/timer-view.js and sw.js caches timer-view.js', () => {
  const appSrc = fs.readFileSync(path.join(REPO_ROOT, 'js/app.js'), 'utf8');
  const swSrc = fs.readFileSync(path.join(REPO_ROOT, 'sw.js'), 'utf8');

  assert.match(appSrc, /import\s*\{[^}]*updateFloatingRestTimerDOM[^}]*updateIntervalPlayerDOM[^}]*\}\s*from\s*'\.\/timer-view\.js'/);
  assert.doesNotMatch(appSrc, /floatingRestRoot\.innerHTML\s*=/, 'js/app.js must not overwrite floatingRestRoot.innerHTML directly');
  assert.match(swSrc, /'\.\/js\/timer-view\.js'/, 'sw.js CORE_ASSETS must include ./js/timer-view.js for offline PWA support');
});
