import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const app = new URL('../app/', import.meta.url);

test('todo arquivo do app está na lista do modo sem internet', () => {
  const [, lista] = /const ARQUIVOS = \[([^\]]+)\]/.exec(readFileSync(new URL('sw.js', app), 'utf8'));
  const guardados = [...lista.matchAll(/'([^']+)'/g)].map(m => m[1]).filter(a => a !== './').sort();
  const existentes = readdirSync(app, { recursive: true, withFileTypes: true }).filter(f => f.isFile())
    .map(f => `${f.parentPath}/${f.name}`.replace(/\/+/g, '/').split('/app/').at(-1))
    .filter(a => !['index.html', 'sw.js'].includes(a)).sort();
  assert.deepEqual(guardados, existentes);
});
