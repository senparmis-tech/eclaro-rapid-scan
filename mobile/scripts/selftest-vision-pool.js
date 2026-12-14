// Self-check for src/services/visionPool.ts with a fake fetch. Run: node scripts/selftest-vision-pool.js
const ts = require('typescript');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');
const src = fs.readFileSync(path.join(__dirname, '../src/services/visionPool.ts'), 'utf8');
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const m = new Module('visionPool');
m._compile(js, 'visionPool.js');
const P = m.exports;
const good = JSON.stringify({ lastName: 'DELA CRUZ', firstName: 'JUAN', age: 16, consentChecked: 'false', flaggedFields: [], flagReasons: [] });
let calls = [];
global.fetch = async (url, init) => {
  calls.push(url);
  const body = (status, obj) => ({ ok: status < 300, status, text: async () => JSON.stringify(obj), json: async () => obj });
  if (url.includes('generativelanguage')) return body(429, { error: { message: 'quota' } });
  if (url.includes('groq')) return body(200, { choices: [{ message: { content: '```json\n' + good + '\n```' } }] });
  if (url.includes('mistral')) return body(401, {});
  throw new Error('unexpected ' + url);
};
(async () => {
  // parser
  const p = P.parseModelJson('Sure!\n```json\n' + good + '\n```');
  assert.strictEqual(p.age, '16'); assert.strictEqual(p.consentChecked, false); assert.strictEqual(p.middleName, '');
  assert.throws(() => P.parseModelJson('no json here'));

  const settings = { geminiApiKey: 'AIzaA, AIzaB', visionProviders: { groq: { enabled: true, keys: 'gsk1', model: '', baseUrl: '' }, mistral: { enabled: false, keys: 'm1', model: '', baseUrl: '' } } };
  assert.strictEqual(P.buildPool(settings).length, 3, 'disabled mistral excluded, 2 gemini + 1 groq');
  assert.strictEqual(P.poolConcurrency(settings), 3);

  // failover: gemini 429 -> next key -> groq succeeds
  const r = await P.extractWithPool(settings, 'b64');
  assert.strictEqual(r.providerUsed, 'Groq'); assert.strictEqual(r.extracted.lastName, 'DELA CRUZ');
  assert.strictEqual(P.countHealthyKeys(settings), 1, 'both gemini keys cooling');
  assert.strictEqual(P.poolConcurrency(settings), 2);

  // next scan goes straight to the healthy key
  calls = [];
  await P.extractWithPool(settings, 'b64');
  assert.ok(calls.every((u) => u.includes('groq')), 'cooling keys skipped');

  // all fail -> per-provider summary
  const bad = { geminiApiKey: '', visionProviders: { mistral: { enabled: true, keys: 'm1', model: '', baseUrl: '' } } };
  await assert.rejects(P.extractWithPool(bad, 'b64'), /Mistral: 401 invalid key/);

  // custom without model/baseUrl is ignored
  assert.strictEqual(P.buildPool({ geminiApiKey: '', visionProviders: { custom: { enabled: true, keys: 'x', model: '', baseUrl: '' } } }).length, 0);
  console.log('SELFTEST_OK');
})().catch((e) => { console.error(e); process.exit(1); });
