import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
function loadHistory(raw) {
  const elements = new Map();
  function element() {
    return { textContent: '', children: [], replaceChildren() { this.children = []; }, append(...children) { this.children.push(...children); }, addEventListener() {},
      set innerHTML(_) { throw new Error('Unsafe HTML rendering'); } };
  }
  const context = vm.createContext({
    document: {
      getElementById(id) { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); },
      createElement: element, querySelector: element,
    },
    localStorage: { getItem: () => raw },
    fetch: () => Promise.resolve({ json: async () => ({ demo: true }) }),
  });
  vm.runInContext(source, context);
  return elements;
}

test('history displays model/user HTML as inert text', () => {
  const attack = '<img src=x onerror=alert(1)>';
  const elements = loadHistory(JSON.stringify([{ t: attack, g: 'goal', r: attack }]));
  const card = elements.get('hlist').children[0];
  assert.equal(card.children[0].textContent, attack + ' • goal');
  assert.equal(card.children[1].textContent, attack);
});

test('corrupt history and wrong shapes do not crash startup', () => {
  for (const raw of ['{bad', '{}', 'null', '[null, {"t":5}]']) {
    assert.equal(loadHistory(raw).get('cnt').textContent, 0);
  }
});
