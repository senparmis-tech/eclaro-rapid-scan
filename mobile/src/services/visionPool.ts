import type { ExtractResult } from './api';
import { AppSettings, VisionProviderId } from '../types/reservation';

/**
 * Direct-from-phone vision pool: spreads scans across every configured free API key
 * (least-recently-used first) and fails over to the next key on rate limits, bad keys,
 * retired models or timeouts. Prompt and Gemini schema are copied from apps-script/Code.gs.
 */

// Keep in sync with callGeminiVision_ in apps-script/Code.gs.
export const EXTRACTION_PROMPT = [
  'You are reading a photo of a handwritten Eclaro Academy Senior High School Reservation Form (Philippines).',
  'Extract every field accurately into the required JSON schema.',
  'Cross-Checking Rules for Messy Handwriting:',
  '- Cross-check the student name across ALL 4 places on the page: Full Name line, FB Name, Email Address, and Printed Name & Signature at the bottom. Use the clearest spelling to verify messy letters.',
  '- Cross-check student surname against Guardian surname when helpful.',
  '- Return UPPERCASE for all text fields EXCEPT email (return email in lowercase).',
  '- Fix obvious OCR typos in common email domains (e.g., gma1l.com / qmail.com / gmall.com -> gmail.com, yah00.com -> yahoo.com).',
  '- Split Full Name into lastName, firstName, middleName (keep M.I. without period if only initial is written).',
  '- The Full Name is often written FIRST name first (e.g. "LYNDON SANCHEZ"). Decide which word is the family surname by cross-checking FB Name, Email and Guardian Name (the guardian usually shares the surname). Never swap first and last name: "LYNDON SANCHEZ" -> lastName "SANCHEZ", firstName "LYNDON".',
  '- Filipino students often have TWO first names (e.g. "CURTH JAMES MANEJA", "PAUL KENJI L. AJERO", "JOSEPH NOEL PADUA LAVENTE"). Keep both first names in firstName, only the mother\'s maiden name or its initial in middleName, and the family surname in lastName: "JOSEPH NOEL PADUA LAVENTE" -> firstName "JOSEPH NOEL", middleName "PADUA", lastName "LAVENTE".',
  '- email: return "" if the email line holds an address, a name, or any other text that is not an email address (it must contain @ and a domain).',
  '- schoolName: the school name only (e.g. "BAGONG SILANGAN HIGH SCHOOL"); never a grade or section such as "GR. 10".',
  '- lrn: digits only (Philippine DepEd LRN is exactly 12 digits, commonly starting with 136 or 482 in QC). Watch closely for 1 vs 7, 0 vs 6, 5 vs S.',
  '- age: digits only as string (e.g. "16").',
  '- sex: "M" or "F" (or "" if blank).',
  '- studentContact & guardianContact: digits only as string. Philippine mobile numbers have 11 digits starting with 09 (if 10 digits starting with 9, prepend "0").',
  '- consentChecked: true if the RA 10173 consent checkbox is checked/marked, else false.',
  '- If any handwriting is genuinely ambiguous or illegible, add its field key to flaggedFields and explain briefly in flagReasons.',
].join('\n');

const STRING_FIELDS = [
  'lastName',
  'firstName',
  'middleName',
  'lrn',
  'age',
  'sex',
  'fbName',
  'email',
  'studentContact',
  'guardianName',
  'guardianContact',
  'schoolName',
  'gradeSection',
  'adviserName',
] as const;
const ALL_FIELDS = ['consentChecked', ...STRING_FIELDS, 'flaggedFields', 'flagReasons'];

// OpenAI-compatible providers get no response schema, so the schema is spelled out in text.
const JSON_INSTRUCTIONS =
  '\nReturn ONLY one JSON object (no markdown, no commentary) with exactly these keys: ' +
  ALL_FIELDS.join(', ') +
  '. consentChecked is a boolean; flaggedFields and flagReasons are arrays of strings; every other value is a string ("" if blank).';

const GEMINI_SCHEMA = {
  type: 'OBJECT',
  properties: {
    consentChecked: { type: 'BOOLEAN' },
    ...Object.fromEntries(STRING_FIELDS.map((f) => [f, { type: 'STRING' }])),
    flaggedFields: { type: 'ARRAY', items: { type: 'STRING' } },
    flagReasons: { type: 'ARRAY', items: { type: 'STRING' } },
  },
  required: ALL_FIELDS,
};

export interface ProviderInfo {
  label: string;
  keyUrl: string;
  hint: string;
  baseUrl: string;
  /** Tried in order; the next one is used when a model returns 404. */
  models: string[];
}

export const PROVIDERS: Record<VisionProviderId, ProviderInfo> = {
  gemini: {
    label: 'Gemini',
    keyUrl: 'https://aistudio.google.com/apikey',
    hint: 'Sign in with Gmail, tap "Create API key", copy the AIza... key.',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    models: ['gemini-flash-latest'],
  },
  groq: {
    label: 'Groq',
    keyUrl: 'https://console.groq.com/keys',
    hint: 'Sign up free, open API Keys, tap "Create API Key", copy the gsk_... key.',
    baseUrl: 'https://api.groq.com/openai/v1',
    // Falls back to listing Groq's live models if these return 404.
    models: ['qwen/qwen3.8-27b', 'meta-models/muse-spark-open'],
  },
  mistral: {
    label: 'Mistral',
    keyUrl: 'https://console.mistral.ai/api-keys',
    hint: 'Sign up, activate the free "Experiment" plan under Billing on console.mistral.ai, then create an API key.',
    baseUrl: 'https://api.mistral.ai/v1',
    models: ['mistral-small-latest', 'pixtral-12b-2409'],
  },
  openrouter: {
    label: 'OpenRouter',
    keyUrl: 'https://openrouter.ai/keys',
    hint: 'Sign up free and create a key (sk-or-...). Free vision models are picked automatically.',
    baseUrl: 'https://openrouter.ai/api/v1',
    models: [], // discovered at runtime: free models change often
  },
  nvidia: {
    label: 'NVIDIA NIM',
    keyUrl: 'https://build.nvidia.com/',
    hint: 'Sign in, open any model, tap "Get API Key", copy the nvapi-... key.',
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    models: ['meta/llama-3.2-90b-vision-instruct'],
  },
  custom: {
    label: 'Custom',
    keyUrl: 'https://github.com/mnfst/awesome-free-llm-apis',
    hint: 'Any OpenAI-compatible vision API: paste its Base URL (ending in /v1), key(s) and a vision model ID.',
    baseUrl: '',
    models: [],
  },
};

export const PROVIDER_ORDER = Object.keys(PROVIDERS) as VisionProviderId[];

const REQUEST_TIMEOUT_MS = 40_000; // real image extraction
const TEST_TIMEOUT_MS = 20_000; // Test All Keys
const SHORT_COOLDOWN_MS = 60_000; // rate limit, overloaded, timeout
const LONG_COOLDOWN_MS = 5 * 60_000; // bad key, quota gone, model retired
const MAX_WAIT_FOR_COOLDOWN_MS = 60_000;

export interface PoolKey {
  id: string;
  provider: VisionProviderId;
  key: string;
  model: string;
  baseUrl: string;
}

class PoolHttpError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

export function splitKeys(raw: string | undefined): string[] {
  return Array.from(new Set((raw || '').split(/[\s,]+/).filter(Boolean)));
}

export function buildPool(settings: AppSettings): PoolKey[] {
  const pool: PoolKey[] = [];
  for (const provider of PROVIDER_ORDER) {
    const cfg = settings.visionProviders?.[provider];
    if (cfg?.enabled === false) continue;
    // Gemini keys stay in geminiApiKey so the key from older versions keeps working.
    const keys = splitKeys(provider === 'gemini' ? settings.geminiApiKey : cfg?.keys);
    const baseUrl = (provider === 'custom' ? cfg?.baseUrl || '' : PROVIDERS[provider].baseUrl)
      .trim()
      .replace(/\/+$/, '');
    if (!baseUrl || (provider === 'custom' && !cfg?.model?.trim())) continue;
    for (const key of keys) {
      pool.push({ id: `${provider}:${key}`, provider, key, model: (cfg?.model || '').trim(), baseUrl });
    }
  }
  return pool;
}

const cooldownUntil = new Map<string, number>();
const lastUsed = new Map<string, number>();

export function countHealthyKeys(settings: AppSettings): number {
  const now = Date.now();
  return buildPool(settings).filter((k) => (cooldownUntil.get(k.id) ?? 0) <= now).length;
}

/** Parallel scans: one per healthy key, at least 2, at most 5. */
export function poolConcurrency(settings: AppSettings): number {
  return Math.min(Math.max(2, countHealthyKeys(settings)), 5);
}

async function fetchWithTimeout(url: string, init: RequestInit, ms = REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (controller.signal.aborted) throw new PoolHttpError(0, `timed out after ${ms / 1000}s`);
    throw new PoolHttpError(0, err instanceof Error ? err.message : 'network error');
  } finally {
    clearTimeout(timer);
  }
}

function shortError(status: number, body: string): string {
  if (status === 429) return '429 rate limit';
  if (status === 401 || status === 403) return `${status} invalid key`;
  if (status === 402) return '402 out of credits';
  if (status === 404) return '404 model not found';
  if (status === 503) return '503 overloaded';
  let detail = body;
  try {
    const parsed = JSON.parse(body);
    detail = parsed?.error?.message || parsed?.message || body;
  } catch {
    // body was not JSON
  }
  return `${status} ${String(detail).slice(0, 80)}`;
}

async function postJson(
  url: string,
  body: unknown,
  headers: Record<string, string> = {},
  timeoutMs = REQUEST_TIMEOUT_MS
) {
  const res = await fetchWithTimeout(
    url,
    { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) },
    timeoutMs
  );
  const text = await res.text();
  if (!res.ok) throw new PoolHttpError(res.status, shortError(res.status, text));
  return JSON.parse(text);
}

function isModelMissing(err: unknown): boolean {
  return (
    err instanceof PoolHttpError &&
    (err.status === 404 || (err.status === 400 && /decommission|does not exist/i.test(err.message)))
  );
}

/** Adds a fix-it tip to errors the user can solve on the provider's website. */
function describeError(k: PoolKey, err: unknown): string {
  const msg = err instanceof Error ? err.message : 'failed';
  if (k.provider === 'mistral' && err instanceof PoolHttpError && err.status === 402) {
    return `${msg}: activate the free "Experiment" plan under Billing on console.mistral.ai`;
  }
  return msg;
}

type Extracted = NonNullable<ExtractResult['extracted']>;

/** Strips ``` fences and surrounding chatter, then coerces values to the types the app expects. */
export function parseModelJson(text: string): Extracted {
  const cleaned = text
    .replace(/<think>[\s\S]*?<\/think>/gi, '') // reasoning models (e.g. Qwen3) may think out loud first
    .replace(/```(?:json)?/gi, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('AI did not return JSON.');
  const raw = JSON.parse(cleaned.slice(start, end + 1));
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('AI did not return a JSON object.');
  const out: Record<string, unknown> = {};
  for (const f of STRING_FIELDS) out[f] = raw[f] == null ? '' : String(raw[f]);
  out.consentChecked =
    typeof raw.consentChecked === 'string' ? raw.consentChecked.toLowerCase() === 'true' : raw.consentChecked ?? true;
  out.flaggedFields = Array.isArray(raw.flaggedFields) ? raw.flaggedFields.map(String) : [];
  out.flagReasons = Array.isArray(raw.flagReasons) ? raw.flagReasons.map(String) : [];
  return out as unknown as Extracted;
}

// ---------- Gemini ----------

const geminiModels = { flash: 'gemini-flash-latest', pro: 'gemini-pro-latest' };

type GeminiBody = { contents: unknown; generationConfig: Record<string, unknown> };

// Thinking slows OCR a lot; turn it off, but retry with it on for models that require it (e.g. Pro).
const NO_THINKING = { thinkingConfig: { thinkingBudget: 0 } };

async function geminiPostOnce(url: string, body: GeminiBody, timeoutMs: number) {
  try {
    return await postJson(url, body, {}, timeoutMs);
  } catch (err) {
    if (!(err instanceof PoolHttpError && err.status === 400 && /thinking/i.test(err.message))) throw err;
    const { thinkingConfig: _drop, ...generationConfig } = body.generationConfig;
    return postJson(url, { ...body, generationConfig }, {}, timeoutMs);
  }
}

async function geminiPost(key: string, model: string, body: GeminiBody, timeoutMs = REQUEST_TIMEOUT_MS) {
  const path = `models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
  const urls = [`${PROVIDERS.gemini.baseUrl}/${path}`];
  // AQ. keys may be Vertex AI Express keys: same fallback as Code.gs, plus on timeout.
  if (key.startsWith('AQ.')) urls.push(`https://aiplatform.googleapis.com/v1/publishers/google/${path}`);
  let lastErr: unknown;
  for (const url of urls) {
    try {
      return await geminiPostOnce(url, body, timeoutMs);
    } catch (err) {
      lastErr = err;
      if (!(err instanceof PoolHttpError && [0, 400, 401, 403].includes(err.status))) throw err;
    }
  }
  throw lastErr;
}

async function geminiExtractOnce(key: string, model: string, base64: string) {
  const data = await geminiPost(key, model, {
    contents: [
      {
        role: 'user',
        parts: [{ text: EXTRACTION_PROMPT }, { inlineData: { mimeType: 'image/jpeg', data: base64 } }],
      },
    ],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json',
      responseSchema: GEMINI_SCHEMA,
      ...NO_THINKING,
    },
  });
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Gemini returned an empty response.');
  return parseModelJson(text);
}

async function discoverGeminiModel(key: string, tier: 'flash' | 'pro'): Promise<string> {
  try {
    const res = await fetchWithTimeout(`${PROVIDERS.gemini.baseUrl}/models?key=${encodeURIComponent(key)}`, {});
    if (!res.ok) return '';
    const data = await res.json();
    const names: string[] = (data?.models ?? [])
      .filter((m: { name?: string; supportedGenerationMethods?: string[] }) => {
        const n = String(m.name || '').toLowerCase();
        return (
          (m.supportedGenerationMethods ?? []).includes('generateContent') &&
          n.includes('gemini') &&
          n.includes(tier) &&
          !/embedding|tts|image/.test(n)
        );
      })
      .map((m: { name: string }) => m.name.replace(/^models\//, ''));
    return names.sort().reverse()[0] || '';
  } catch {
    return '';
  }
}

/** Runs `run` with the model; on 404 finds the newest live model of that tier and tries once more. */
async function geminiWithDiscovery<T>(
  key: string,
  tier: 'flash' | 'pro',
  model: string,
  run: (model: string) => Promise<T>
) {
  try {
    return { data: await run(model), model };
  } catch (err) {
    if (!isModelMissing(err)) throw err;
    const found = await discoverGeminiModel(key, tier);
    if (!found || found === model) throw err;
    geminiModels[tier] = found;
    return { data: await run(found), model: found };
  }
}

// Same rule as shouldEscalateToPro_ in Code.gs.
function shouldEscalateToPro(ex: Extracted): boolean {
  const flagged = ex.flaggedFields ?? [];
  const lrnDigits = (ex.lrn || '').replace(/\D/g, '');
  return (
    ['lrn', 'lastName', 'firstName'].some((f) => flagged.includes(f)) ||
    flagged.length >= 2 ||
    (lrnDigits.length > 0 && lrnDigits.length !== 12)
  );
}

async function extractGemini(k: PoolKey, base64: string) {
  const read = (model: string) => geminiExtractOnce(k.key, model, base64);
  let result = await geminiWithDiscovery(k.key, 'flash', k.model || geminiModels.flash, read);
  if (shouldEscalateToPro(result.data)) {
    try {
      result = await geminiWithDiscovery(k.key, 'pro', geminiModels.pro, read);
    } catch {
      // Keep the Flash reading, like Code.gs does.
    }
  }
  return result;
}

// ---------- OpenAI-compatible (Groq, Mistral, OpenRouter, NVIDIA, Custom) ----------

// shortcut: fetched once per app session; restart the app if OpenRouter rotates its free models mid-day.
let openRouterFreeModels: string[] | null = null;

async function discoverOpenRouterFree(): Promise<string[]> {
  if (openRouterFreeModels) return openRouterFreeModels;
  const res = await fetchWithTimeout(`${PROVIDERS.openrouter.baseUrl}/models`, {}, 15_000);
  if (!res.ok) throw new PoolHttpError(res.status, 'could not list free models');
  const data = await res.json();
  openRouterFreeModels = (data?.data ?? [])
    .filter(
      (m: { id?: string; architecture?: { input_modalities?: string[] } }) =>
        String(m.id).endsWith(':free') && (m.architecture?.input_modalities ?? []).includes('image')
    )
    .map((m: { id: string }) => m.id)
    .slice(0, 3);
  return openRouterFreeModels ?? [];
}

// shortcut: fetched once per app session; restart the app if Groq changes its models mid-day.
let groqVisionModels: string[] | null = null;

async function discoverGroqVision(k: PoolKey): Promise<string[]> {
  if (groqVisionModels) return groqVisionModels;
  const res = await fetchWithTimeout(`${k.baseUrl}/models`, { headers: { Authorization: `Bearer ${k.key}` } }, 15_000);
  if (!res.ok) throw new PoolHttpError(res.status, shortError(res.status, await res.text()));
  const data = await res.json();
  groqVisionModels = (data?.data ?? [])
    .map((m: { id?: string }) => String(m.id || ''))
    .filter((id: string) => /qwen3\.8|vision|vl|scout|maverick|muse-spark/i.test(id));
  return groqVisionModels ?? [];
}

/** Tries each candidate model, moving on only when a model is missing; Groq then lists its live models. */
async function withModelFallback<T>(k: PoolKey, run: (model: string) => Promise<T>) {
  const tried = new Set<string>();
  let lastErr: unknown = new PoolHttpError(404, 'no vision model available');
  const attempt = async (models: string[]) => {
    for (const model of models) {
      if (tried.has(model)) continue;
      tried.add(model);
      try {
        return { data: await run(model), model };
      } catch (err) {
        lastErr = err;
        if (!isModelMissing(err)) throw err;
      }
    }
    return null;
  };
  const result =
    (await attempt(await modelCandidates(k))) ??
    (k.provider === 'groq' && !k.model ? await attempt(await discoverGroqVision(k)) : null);
  if (result) return result;
  throw lastErr;
}

async function modelCandidates(k: PoolKey): Promise<string[]> {
  if (k.model) return [k.model];
  if (k.provider === 'openrouter') return discoverOpenRouterFree();
  return PROVIDERS[k.provider].models;
}

async function openAiChat(
  k: PoolKey,
  model: string,
  content: unknown,
  maxTokens?: number,
  timeoutMs = REQUEST_TIMEOUT_MS
) {
  const headers: Record<string, string> = { Authorization: `Bearer ${k.key}` };
  if (k.provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://github.com/senparmis-tech/eclaro-rapid-scan';
    headers['X-Title'] = 'Eclaro Rapid Scan';
  }
  const data = await postJson(
    `${k.baseUrl}/chat/completions`,
    { model, temperature: 0.1, messages: [{ role: 'user', content }], ...(maxTokens ? { max_tokens: maxTokens } : {}) },
    headers,
    timeoutMs
  );
  const c = data?.choices?.[0]?.message?.content;
  return typeof c === 'string' ? c : Array.isArray(c) ? c.map((p: { text?: string }) => p.text || '').join('') : '';
}

async function extractOpenAi(k: PoolKey, base64: string) {
  const content = [
    { type: 'text', text: EXTRACTION_PROMPT + JSON_INSTRUCTIONS },
    { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${base64}` } },
  ];
  return withModelFallback(k, async (model) => {
    const text = await openAiChat(k, model, content);
    if (!text) throw new Error('empty response');
    return parseModelJson(text);
  });
}

// ---------- Dispatcher ----------

function cooldownFor(err: unknown): number {
  if (!(err instanceof PoolHttpError)) return 0; // bad JSON etc.: just try the next key
  if (err.status === 0 || err.status === 429 || err.status >= 500) return SHORT_COOLDOWN_MS;
  if ([401, 402, 403, 404].includes(err.status)) return LONG_COOLDOWN_MS;
  return 0;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface PoolExtractResult {
  extracted: Extracted;
  providerUsed: string;
  model: string;
  durationMs: number;
}

/** Tries each key at most once, least-recently-used first; waits up to 60s for a cooling key rather than failing. */
export async function extractWithPool(settings: AppSettings, base64: string): Promise<PoolExtractResult> {
  const pool = buildPool(settings);
  const started = Date.now();
  const tried = new Set<string>();
  const errors: string[] = [];

  while (tried.size < pool.length) {
    const now = Date.now();
    const next = pool
      .filter((k) => !tried.has(k.id))
      .map((k) => ({ k, readyAt: Math.max(cooldownUntil.get(k.id) ?? 0, now), used: lastUsed.get(k.id) ?? 0 }))
      .sort((a, b) => a.readyAt - b.readyAt || a.used - b.used)[0];
    const label = PROVIDERS[next.k.provider].label;
    if (next.readyAt - now > MAX_WAIT_FOR_COOLDOWN_MS) {
      errors.push(`${label}: cooling down`);
      break;
    }
    if (next.readyAt > now) await sleep(next.readyAt - now);

    tried.add(next.k.id);
    lastUsed.set(next.k.id, Date.now());
    try {
      const { data, model } =
        next.k.provider === 'gemini' ? await extractGemini(next.k, base64) : await extractOpenAi(next.k, base64);
      return { extracted: data, providerUsed: label, model, durationMs: Date.now() - started };
    } catch (err) {
      const wait = cooldownFor(err);
      if (wait) cooldownUntil.set(next.k.id, Date.now() + wait);
      errors.push(`${label}: ${describeError(next.k, err)}`);
    }
  }
  throw new Error(errors.join(' | ') || 'No AI vision keys configured.');
}

// ---------- Settings "Test All Keys" ----------

export interface KeyTestResult {
  label: string;
  keyHint: string;
  ok: boolean;
  ms: number;
  model?: string;
  error?: string;
}

export async function testAllKeys(settings: AppSettings): Promise<KeyTestResult[]> {
  return Promise.all(
    buildPool(settings).map(async (k) => {
      const label = PROVIDERS[k.provider].label;
      const keyHint = `…${k.key.slice(-4)}`;
      const t0 = Date.now();
      try {
        const { model } =
          k.provider === 'gemini'
            ? await geminiWithDiscovery(k.key, 'flash', k.model || geminiModels.flash, (m) =>
                geminiPost(
                  k.key,
                  m,
                  {
                    contents: [{ role: 'user', parts: [{ text: 'Reply OK' }] }],
                    generationConfig: { maxOutputTokens: 16, ...NO_THINKING },
                  },
                  TEST_TIMEOUT_MS
                )
              )
            : await withModelFallback(k, (m) => openAiChat(k, m, 'Reply OK', 5, TEST_TIMEOUT_MS));
        cooldownUntil.delete(k.id); // a key that passes the test is usable again right away
        return { label, keyHint, ok: true, ms: Date.now() - t0, model };
      } catch (err) {
        return { label, keyHint, ok: false, ms: Date.now() - t0, error: describeError(k, err) };
      }
    })
  );
}
