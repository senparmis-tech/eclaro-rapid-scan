// Self-check for src/services/visionPool.ts with a fake fetch. Run: node scripts/selftest-vision-pool.js
const ts = require('typescript');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');
function loadTs(rel) {
  const src = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const m = new Module(rel);
  // expo-application is native-only; stub it so reservation.ts loads in Node
  m.require = (id) => (id === 'expo-application' ? { applicationId: 'com.eclaroacademy.rapidscan.test' } : require(id));
  m._compile(js, rel);
  return m.exports;
}
const P = loadTs('src/services/visionPool.ts');
const R = loadTs('src/types/reservation.ts');

// ---- School picker follows the live sheet tabs ----
assert.deepStrictEqual(
  R.schoolsFromSheetTabs(['_DASHBOARD', 'BATASAN HIGH SCHOOL', 'BSHS 10', 'GR. 10', 'BAGONG SILANGAN HIGH SCHOOL', '_HISTORY', 'Commonwealth High School']),
  ['BATASAN HIGH SCHOOL', 'BAGONG SILANGAN HIGH SCHOOL', 'COMMONWEALTH HIGH SCHOOL'],
  'internal/grade tabs dropped, alias folded, no duplicates'
);
assert.deepStrictEqual(R.schoolsFromSheetTabs(undefined), []);
assert.deepStrictEqual(R.schoolsFromSheetTabs(['_ENCODERS']), [], 'no school tabs -> empty, so the app keeps its list');

// ---- Queue tab "x mins ago" ----
{
  const now = Date.parse('2026-12-14T10:00:00Z');
  const at = (ms) => new Date(now - ms).toISOString();
  assert.strictEqual(R.timeAgo(at(20e3), now), 'just now');
  assert.strictEqual(R.timeAgo(at(60e3), now), '1 min ago');
  assert.strictEqual(R.timeAgo(at(3 * 60e3), now), '3 mins ago');
  assert.strictEqual(R.timeAgo(at(2 * 3600e3), now), '2 hrs ago');
  assert.strictEqual(R.timeAgo(at(26 * 3600e3), now), '1 day ago');
  assert.strictEqual(R.timeAgo(undefined, now), '');
  assert.strictEqual(R.timeAgo(at(-5e3), now), 'just now');
}

// ---- data-quality cleanup (reservation.ts) ----
assert.strictEqual(R.normalizeSchoolName('BSHS 10'), 'BAGONG SILANGAN HIGH SCHOOL');
assert.strictEqual(R.normalizeSchoolName('bagong silangan nhs'), 'BAGONG SILANGAN HIGH SCHOOL');
assert.strictEqual(R.normalizeSchoolName('Batasan Hills'), 'BATASAN HIGH SCHOOL');
assert.strictEqual(R.normalizeSchoolName('BHS'), 'BATASAN HIGH SCHOOL');
assert.strictEqual(R.normalizeSchoolName('culiat hs'), 'CULIAT HIGH SCHOOL');
for (const junk of ['GR. 10', 'GRADE 10', 'G10', '10']) assert.strictEqual(R.normalizeSchoolName(junk), '', junk);
assert.strictEqual(R.normalizeSchoolName('SAN BARTOLOME HS'), 'SAN BARTOLOME HS', 'unknown schools kept');
const blank = { consentChecked: true, lastName: '', firstName: '', middleName: '', lrn: '', age: '', sex: '', fbName: '', email: '', studentContact: '', guardianName: '', guardianContact: '', schoolName: '', gradeSection: '', adviserName: '' };
const n = R.normalizeReservation({ ...blank, email: 'road 6, up na compound', schoolName: 'GR. 10', gradeSection: '10-luna', adviserName: 'MAAM FAUSTO' });
assert.strictEqual(n.email, ''); assert.strictEqual(n.schoolName, ''); assert.strictEqual(n.gradeSection, '10 - LUNA'); assert.strictEqual(n.adviserName, 'FAUSTO');
assert.strictEqual(R.normalizeReservation({ ...blank, email: "i'm" }).email, '');
assert.strictEqual(R.normalizeReservation({ ...blank, email: 'Juan.Cruz @Gmail.com' }).email, 'juan.cruz@gmail.com');
assert.strictEqual(R.normalizeReservation({ ...blank, gradeSection: '10- DE JESUS' }).gradeSection, '10 - DE JESUS');
for (const [raw, want] of [["MA'AM REYES", 'REYES'], ['SIR CRUZ', 'CRUZ'], ['MS. DIAZ', 'DIAZ'], ['MRS.LOPEZ', 'LOPEZ'], ['MR. TAN', 'TAN'], ['SIRAJ ALI', 'SIRAJ ALI'], ['MSANTOS', 'MSANTOS']])
  assert.strictEqual(R.normalizeReservation({ ...blank, adviserName: raw }).adviserName, want, raw);
const w = R.fieldWarnings({ lrn: '908889123456', email: 'road 6', studentContact: '0917123456', guardianContact: '19171234567' });
assert.match(w.lrn, /start with 1-4/); assert.ok(w.email); assert.strictEqual(w.studentContact, 'Check phone (10/11 digits)'); assert.match(w.guardianContact, /11\/11 digits, should start with 09/);
assert.match(R.fieldWarnings({ lrn: '13612345', email: '', studentContact: '', guardianContact: '' }).lrn, /8\/12/);
assert.deepStrictEqual(R.fieldWarnings({ lrn: '136123456789', email: 'a@b.co', studentContact: '09171234567', guardianContact: '' }), {}, 'clean form has no warnings');
const good = JSON.stringify({ lastName: 'DELA CRUZ', firstName: 'JUAN', age: 16, consentChecked: 'false', flaggedFields: [], flagReasons: [] });
let calls = [];
let geminiMode = '429';
global.fetch = async (url, init = {}) => {
  const req = init.body ? JSON.parse(init.body) : {};
  calls.push({ url, req });
  const body = (status, obj) => ({ ok: status < 300, status, text: async () => JSON.stringify(obj), json: async () => obj });
  if (url.includes('generativelanguage')) {
    if (geminiMode === '429') return body(429, { error: { message: 'quota' } });
    // Model that refuses thinkingBudget 0: must be retried without thinkingConfig
    if (req.generationConfig && req.generationConfig.thinkingConfig)
      return body(400, { error: { message: 'Budget 0 is invalid. This model only works in thinking mode.' } });
    return body(200, { candidates: [{ content: { parts: [{ text: good }] } }] });
  }
  if (url.endsWith('groq.com/openai/v1/models')) return body(200, { data: [{ id: 'whisper-large-v3' }, { id: 'qwen/qwen3.9-vl-32b' }] });
  if (url.includes('groq')) {
    if (req.model !== 'qwen/qwen3.9-vl-32b') return body(404, { error: { message: 'model not found' } });
    return body(200, { choices: [{ message: { content: '<think>maybe {"x":1}?</think>\n```json\n' + good + '\n```' } }] });
  }
  if (url.includes('mistral')) return body(402, {});
  throw new Error('unexpected ' + url);
};
(async () => {
  // parser
  const p = P.parseModelJson('Sure!\n```json\n' + good + '\n```');
  assert.strictEqual(p.age, '16'); assert.strictEqual(p.consentChecked, false); assert.strictEqual(p.middleName, '');
  assert.throws(() => P.parseModelJson('no json here'));
  assert.strictEqual(P.parseModelJson('<think>{"lastName":"WRONG"}</think>' + good).lastName, 'DELA CRUZ', '<think> stripped');

  const settings = { geminiApiKey: 'AIzaA, AIzaB', visionProviders: { groq: { enabled: true, keys: 'gsk1', model: '', baseUrl: '' }, mistral: { enabled: false, keys: 'm1', model: '', baseUrl: '' } } };
  assert.strictEqual(P.buildPool(settings).length, 3, 'disabled mistral excluded, 2 gemini + 1 groq');
  assert.strictEqual(P.poolConcurrency(settings), 3);

  // failover: gemini 429 -> groq; groq hardcoded models 404 -> live model list -> success
  const r = await P.extractWithPool(settings, 'b64');
  assert.strictEqual(r.providerUsed, 'Groq'); assert.strictEqual(r.model, 'qwen/qwen3.9-vl-32b'); assert.strictEqual(r.extracted.lastName, 'DELA CRUZ');
  assert.strictEqual(P.countHealthyKeys(settings), 1, 'both gemini keys cooling');
  assert.strictEqual(P.poolConcurrency(settings), 2);

  // next scan goes straight to the healthy key
  calls = [];
  await P.extractWithPool(settings, 'b64');
  assert.ok(calls.every((c) => c.url.includes('groq')), 'cooling keys skipped');

  // all fail -> per-provider summary with the Mistral tip
  const bad = { geminiApiKey: '', visionProviders: { mistral: { enabled: true, keys: 'm1', model: '', baseUrl: '' } } };
  await assert.rejects(P.extractWithPool(bad, 'b64'), /Mistral: 402 out of credits: Mistral API needs a pay-as-you-go plan/);

  // Gemini: thinkingBudget 0 sent first, retried without it when refused
  geminiMode = 'thinking-only';
  calls = [];
  const g = await P.extractWithPool({ geminiApiKey: 'AIzaC', visionProviders: {} }, 'b64');
  assert.strictEqual(g.providerUsed, 'Gemini');
  const gem = calls.filter((c) => c.url.includes('generativelanguage'));
  assert.deepStrictEqual(gem[0].req.generationConfig.thinkingConfig, { thinkingBudget: 0 });
  assert.strictEqual(gem[1].req.generationConfig.thinkingConfig, undefined);

  // Test All Keys reports the working model
  const t = await P.testAllKeys({ geminiApiKey: 'AIzaD', visionProviders: { groq: { enabled: true, keys: 'gsk2', model: '', baseUrl: '' } } });
  assert.ok(t.every((x) => x.ok), JSON.stringify(t));
  assert.strictEqual(t.find((x) => x.label === 'Groq').model, 'qwen/qwen3.9-vl-32b');
  assert.strictEqual(t.find((x) => x.label === 'Gemini').model, 'gemini-flash-latest');

  // custom without model/baseUrl is ignored
  assert.strictEqual(P.buildPool({ geminiApiKey: '', visionProviders: { custom: { enabled: true, keys: 'x', model: '', baseUrl: '' } } }).length, 0);
  console.log('SELFTEST_OK');
})().catch((e) => { console.error(e); process.exit(1); });
