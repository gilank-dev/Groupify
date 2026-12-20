const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(new URL('../src/app.js', `file://${__filename}`), 'utf8');

function loadApp() {
  const store = new Map();
  class Element {
    constructor() { this.children = []; this._text = ''; }
    set textContent(value) { this._text = String(value); this.children = []; }
    get textContent() { return this.children.length ? this.children.map((child) => child.textContent).join('') : this._text; }
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = [...nodes]; }
    get innerHTML() {
      return this._text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
    }
  }
  const context = {
    console,
    Date,
    Math,
    JSON,
    Number,
    String,
    Array,
    Uint32Array,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    localStorage: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, value),
      removeItem: (key) => store.delete(key),
    },
    document: {
      readyState: 'loading',
      addEventListener() {},
      createElement: () => new Element(),
      querySelector: () => null,
      querySelectorAll: () => [],
    },
    window: {
      crypto: {
        getRandomValues: (values) => {
          values[0] = Math.floor(Math.random() * 0xffffffff);
          return values;
        },
      },
      addEventListener() {},
    },
  };
  vm.createContext(context);
  vm.runInContext(`${source}\nglobalThis.__test = { distributeGroups, calculateStats, escapeHtml, escapeCsvCell, renderHistory, elements, storage, config };`, context);
  return { api: context.__test, store };
}

test('group distribution preserves members and stays balanced across hundreds of inputs', () => {
  const { api } = loadApp();
  let cases = 0;
  for (let size = 0; size < 120; size++) {
    for (const requested of [1, 2, 3, 4, 7, 16]) {
      for (const mode of ['balanced', 'random']) {
        const names = Array.from({ length: size }, (_, i) => `person-${size}-${i}`);
        const groups = api.distributeGroups(names, requested, mode);
        const flattened = groups.flat();
        assert.equal(flattened.length, names.length);
        assert.deepEqual([...flattened].sort(), [...names].sort());
        assert.ok(groups.length <= requested);
        if (size > 0) {
          assert.equal(groups.length, Math.min(size, requested));
          assert.ok(groups.every((group) => group.length > 0));
          const sizes = groups.map((group) => group.length);
          assert.ok(Math.max(...sizes) - Math.min(...sizes) <= (mode === 'balanced' ? 1 : size));
        }
        cases++;
      }
    }
  }
  assert.equal(cases, 1440);
});

test('statistics remain internally consistent over 300 generated partitions', () => {
  const { api } = loadApp();
  for (let sample = 0; sample < 300; sample++) {
    const groupCount = sample % 17;
    const groups = Array.from({ length: groupCount }, (_, i) =>
      Array.from({ length: (sample * (i + 3)) % 13 }, (_, j) => `${i}:${j}`));
    const stats = api.calculateStats(groups);
    assert.equal(stats.totalGroups, groups.length);
    assert.equal(stats.totalMembers, groups.reduce((sum, group) => sum + group.length, 0));
    if (groupCount) {
      assert.equal(stats.distribution, stats.maxMembers - stats.minMembers);
      assert.ok(stats.avgMembers >= stats.minMembers && stats.avgMembers <= stats.maxMembers);
    } else {
      assert.equal(stats.totalMembers, 0);
      assert.equal(stats.avgMembers, 0);
    }
  }
});

test('CSV cells quote delimiters, escape quotes, and neutralize formula prefixes', () => {
  const { api } = loadApp();
  const cases = [
    ['simple', '"simple"'],
    ['a,b', '"a,b"'],
    ['line\nbreak', '"line\nbreak"'],
    ['say "hi"', '"say ""hi"""'],
    ['=1+1', '"\'=1+1"'],
    ['  +SUM(A1:A2)', '"\'  +SUM(A1:A2)"'],
    ['-cmd', '"\'-cmd"'],
    ['@name', '"\'@name"'],
  ];
  for (const [input, expected] of cases) assert.equal(api.escapeCsvCell(input), expected);
  for (const prefix of ['=', '+', '-', '@']) {
    for (let spaces = 0; spaces < 32; spaces++) {
      const input = `${' '.repeat(spaces)}${prefix}formula`;
      assert.ok(api.escapeCsvCell(input).startsWith("\"'"));
    }
  }
});

test('history treats saved values as text and rejects an invalid storage shape', () => {
  const { api, store } = loadApp();
  const children = [];
  api.elements.historyContent = { replaceChildren: (...nodes) => children.splice(0, children.length, ...nodes) };
  store.set(api.config.HISTORY_KEY, JSON.stringify([{
    timestamp: 'invalid',
    groupCount: '<img src=x onerror=alert(1)>',
    names: '<script>alert(1)</script>',
  }]));
  api.renderHistory();
  assert.equal(children.length, 1);
  assert.equal(children[0].children[0].children[1].textContent, '0 Kelompok');
  assert.equal(children[0].children[1].textContent, '<script>alert(1)</script>');
  assert.equal(children[0].children[0].children[0].textContent, 'Tanggal tidak tersedia');

  store.set(api.config.HISTORY_KEY, JSON.stringify({ nope: true }));
  api.renderHistory();
  assert.equal(children.length, 1);
  assert.equal(children[0].textContent, 'Belum ada riwayat');
});

test('HTML escaping covers common markup and script payloads', () => {
  const { api } = loadApp();
  const payloads = [
    '<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '"quoted"', "'single'", '&',
    '<svg onload=alert(1)>', '</textarea><script>1</script>', 'plain text',
  ];
  for (const value of payloads) {
    const escaped = api.escapeHtml(value);
    assert.ok(!escaped.includes('<'));
    assert.ok(!escaped.includes('>'));
    assert.ok(!escaped.includes('"'));
    assert.ok(!escaped.includes("'"));
  }
});
