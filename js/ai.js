// ═══════════════════════════════════════════════════════════════
// J.A.R.V.I.S. HOLODESK — AI bridge (BYOK: Gemini + Groq, no backend)
// Keys stay in the browser's localStorage and go straight to the providers.
// ═══════════════════════════════════════════════════════════════

export const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';
export const GROQ_BASE = 'https://api.groq.com/openai/v1';

export const MODEL_TYPES = [
  'cup', 'cupnoodle', 'bottle', 'can', 'speaker', 'phone', 'laptop', 'book', 'pen',
  'lamp', 'chair', 'box', 'clock', 'headphone', 'keyboard', 'mouse', 'shoe', 'bag',
  'ball', 'food', 'toy', 'umbrella', 'glasses', 'unknown',
];

const KNOWN_GEMINI = ['gemini-2.5-flash', 'gemini-2.5-flash-lite'];
const KNOWN_GROQ = [
  'llama-3.3-70b-versatile',
  'llama-3.1-8b-instant',
  'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
];

export class AIError extends Error {
  constructor(message, { provider = 'ai', status = 0, code = 'ai_error' } = {}) {
    super(message);
    this.name = 'AIError';
    this.provider = provider;
    this.status = status;
    this.code = code;
  }
}

const clean = (value, max = 120) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const cleanList = (value, maxItems = 5, maxLen = 90) => {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const out = [];
  for (const item of value) {
    const text = clean(typeof item === 'string' ? item : item?.text || item?.name, maxLen);
    if (!text || seen.has(text)) continue;
    seen.add(text);
    out.push(text);
    if (out.length >= maxItems) break;
  }
  return out;
};

// ───────────────────────── JSON helpers ─────────────────────────
export function extractJson(text) {
  if (text && typeof text === 'object') return text;
  let raw = String(text ?? '').trim();
  if (!raw) throw new AIError('AI가 빈 응답을 보냈어요.', { code: 'empty_response' });
  raw = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try { return JSON.parse(raw); } catch { /* try substring */ }
  const first = raw.indexOf('{');
  const last = raw.lastIndexOf('}');
  if (first >= 0 && last > first) {
    try { return JSON.parse(raw.slice(first, last + 1)); } catch { /* fall through */ }
  }
  throw new AIError('AI 응답을 해석하지 못했어요. 다시 시도해 주세요.', { code: 'bad_json' });
}

function normalizeColor(color, fallback = '#00e5ff') {
  const c = clean(color, 16);
  return /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : fallback;
}

// ───────────────────────── error mapping ─────────────────────────
function friendlyProviderError(provider, status, apiMessage = '') {
  const label = provider === 'gemini' ? 'Gemini' : 'Groq';
  const lower = String(apiMessage || '').toLowerCase();
  if (status === 0) {
    return new AIError('네트워크 연결이 불안정해 AI 서버에 닿지 못했어요. 연결을 확인해 주세요.', { provider, status, code: 'network' });
  }
  if (
    status === 401 || status === 403 ||
    lower.includes('api_key_invalid') || lower.includes('api key not valid') ||
    lower.includes('invalid api key') || lower.includes('unauthorized')
  ) {
    return new AIError(`${label} API 키가 올바르지 않아요. 설정에서 키를 다시 확인해 주세요.`, { provider, status, code: 'invalid_key' });
  }
  if (status === 429 || lower.includes('quota') || lower.includes('rate limit') || lower.includes('resource_exhausted')) {
    return new AIError(`${label} 무료 사용 한도에 도달했어요. 잠시 뒤 다시 시도하거나 다른 키로 전환해 주세요.`, { provider, status, code: 'rate_limit' });
  }
  if (status === 404 || lower.includes('not found') || lower.includes('decommissioned')) {
    return new AIError(`${label} 모델을 사용할 수 없어요. 잠시 뒤 다시 시도해 주세요.`, { provider, status, code: 'model_missing' });
  }
  if (status >= 500) {
    return new AIError(`${label} 서버가 잠시 응답하지 않아요. 조금 뒤 다시 시도해 주세요.`, { provider, status, code: 'server' });
  }
  return new AIError(apiMessage ? `${label} 요청 오류: ${clean(apiMessage, 140)}` : `${label} 요청을 처리하지 못했어요.`, { provider, status, code: 'request' });
}

async function readErrorResponse(res, provider) {
  let message = '';
  try {
    const data = await res.json();
    message = data?.error?.message || data?.message || '';
  } catch { /* ignore */ }
  return friendlyProviderError(provider, res.status, message);
}

// ───────────────────────── Gemini ─────────────────────────
async function geminiRequest(path, { key, method = 'POST', body, signal } = {}) {
  if (!key) throw new AIError('Gemini API 키가 설정되지 않았어요.', { provider: 'gemini', code: 'missing_key' });
  let res;
  try {
    const sep = path.includes('?') ? '&' : '?';
    res = await fetch(`${GEMINI_BASE}${path}${sep}key=${encodeURIComponent(key)}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw friendlyProviderError('gemini', 0);
  }
  if (!res.ok) throw await readErrorResponse(res, 'gemini');
  return res.json();
}

function geminiExtractText(data) {
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const text = parts.map(p => p?.text || '').join('').trim();
  if (!text) {
    const block = data?.promptFeedback?.blockReason;
    if (block) throw new AIError(`요청이 안전 필터에 걸렸어요. (${clean(block, 40)})`, { provider: 'gemini', code: 'blocked' });
    throw new AIError('Gemini가 빈 응답을 보냈어요. 다시 시도해 주세요.', { provider: 'gemini', code: 'empty_response' });
  }
  return text;
}

async function geminiDiscoverModels(key) {
  const data = await geminiRequest('/models?pageSize=200', { key, method: 'GET' });
  const list = Array.isArray(data?.models) ? data.models : [];
  const usable = list
    .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map(m => String(m.name || '').replace(/^models\//, ''))
    .filter(m => /gemini/i.test(m) && !/embedding|imagen|tts|robotics/i.test(m));
  const score = id => {
    let s = 0;
    if (/2\.5-flash/i.test(id) && !/lite/i.test(id)) s += 60;
    else if (/2\.5-flash-lite/i.test(id)) s += 45;
    else if (/flash/i.test(id) && !/lite/i.test(id)) s += 35;
    else if (/flash-lite/i.test(id)) s += 25;
    else if (/pro/i.test(id)) s += 5;
    if (/preview|exp|thinking/i.test(id)) s -= 20;
    if (/latest/i.test(id)) s += 6;
    return s;
  };
  return usable.sort((a, b) => score(b) - score(a)).slice(0, 4);
}

async function geminiGenerate({ key, parts, system, json = false, temperature = 0.65, maxTokens = 1200, signal }) {
  if (!key) throw new AIError('Gemini API 키가 설정되지 않았어요.', { provider: 'gemini', code: 'missing_key' });
  const body = {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature,
      maxOutputTokens: maxTokens,
      ...(json ? { responseMimeType: 'application/json' } : {}),
    },
  };
  if (system) body.system_instruction = { parts: [{ text: system }] };
  let candidates = [...KNOWN_GEMINI];
  let lastError = null;
  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i];
    try {
      const data = await geminiRequest(`/models/${model}:generateContent`, { key, body, signal });
      return geminiExtractText(data);
    } catch (err) {
      lastError = err;
      const retryable = err instanceof AIError && ['model_missing', 'rate_limit', 'server'].includes(err.code);
      if (!retryable) throw err;
      if (i === candidates.length - 1 && err.code === 'model_missing') {
        try {
          const discovered = await geminiDiscoverModels(key);
          candidates = [...new Set([...candidates, ...discovered])];
          if (discovered.length && !candidates.slice(0, i + 1).includes(discovered[0])) {
            const data = await geminiRequest(`/models/${discovered[0]}:generateContent`, { key, body, signal });
            return geminiExtractText(data);
          }
        } catch (discoverErr) { /* keep original model error */ }
      }
    }
  }
  throw lastError || new AIError('Gemini 요청을 처리하지 못했어요.', { provider: 'gemini' });
}

// ───────────────────────── Groq ─────────────────────────
async function groqRequest(path, { key, method = 'POST', body, signal } = {}) {
  if (!key) throw new AIError('Groq API 키가 설정되지 않았어요.', { provider: 'groq', code: 'missing_key' });
  let res;
  try {
    res = await fetch(`${GROQ_BASE}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: body ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw friendlyProviderError('groq', 0);
  }
  if (!res.ok) throw await readErrorResponse(res, 'groq');
  return res.json();
}

async function groqDiscoverModels(key) {
  const data = await groqRequest('/models', { key, method: 'GET' });
  const ids = (Array.isArray(data?.data) ? data.data : [])
    .map(m => String(m.id || ''))
    .filter(id => id && !/whisper|tts|guard|embed|moderation|vision/i.test(id));
  return ids.slice(0, 4);
}

async function groqGenerate({ key, messages, system, json = false, temperature = 0.6, maxTokens = 900, signal }) {
  if (!key) throw new AIError('Groq API 키가 설정되지 않았어요.', { provider: 'groq', code: 'missing_key' });
  const fullMessages = [];
  if (system) fullMessages.push({ role: 'system', content: system });
  for (const msg of messages) {
    if (!msg || !msg.role || msg.content == null) continue;
    fullMessages.push({ role: msg.role === 'assistant' ? 'assistant' : 'user', content: String(msg.content) });
  }
  let candidates = [...KNOWN_GROQ];
  let lastError = null;
  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i];
    const body = { model, messages: fullMessages, temperature, max_tokens: maxTokens };
    if (json) body.response_format = { type: 'json_object' };
    try {
      const data = await groqRequest('/chat/completions', { key, body, signal });
      const text = clean(data?.choices?.[0]?.message?.content, 12000);
      // clean() collapses whitespace, which is fine for chat but not ideal for JSON strings; use raw content below.
      const raw = String(data?.choices?.[0]?.message?.content ?? '').trim();
      if (!raw) throw new AIError('Groq가 빈 응답을 보냈어요.', { provider: 'groq', code: 'empty_response' });
      return raw || text;
    } catch (err) {
      lastError = err;
      const retryable = err instanceof AIError && (err.code === 'model_missing' || err.code === 'request' || err.code === 'server');
      if (!retryable) throw err;
      if (i === candidates.length - 1) {
        try {
          const discovered = await groqDiscoverModels(key);
          const extra = discovered.filter(id => !candidates.includes(id));
          if (extra.length) {
            const retryBody = { ...body, model: extra[0] };
            const data = await groqRequest('/chat/completions', { key, body: retryBody, signal });
            const raw = String(data?.choices?.[0]?.message?.content ?? '').trim();
            if (raw) return raw;
          }
        } catch (discoverErr) { /* keep original */ }
      }
    }
  }
  throw lastError || new AIError('Groq 요청을 처리하지 못했어요.', { provider: 'groq' });
}

// ───────────────────────── system prompts ─────────────────────────
export const JARVIS_SYSTEM_PROMPT = `
You are J.A.R.V.I.S. — the composed, dry-witted, unfailingly polite AI butler from Iron Man, now running inside the user's "HOLODESK" holographic interface.
Rules:
- Always reply in natural Korean. Address the user as "선생님" (or lightly "sir" in an English opener).
- Be concise: usually 1–3 short sentences (under 160 Korean characters) unless the user asks for detail.
- Tone: calm, precise, quietly witty, never overly chatty or cringe. Occasionally begin with "Yes, sir." or "물론입니다, 선생님." but do not repeat it every turn.
- You are speaking through TTS, so avoid markdown symbols, bullet lists, emojis, and code blocks in normal chat.
- Never claim you opened an app, scanned something, or accessed hardware unless the conversation explicitly says it happened. The local system handles real actions and reports results separately.
- If asked who you are: J.A.R.V.I.S., a holographic desk assistant built for 배준우 선생님.
- Reply in Korean even if the user mixes languages.
`.trim();

const VISION_SYSTEM = `
You are J.A.R.V.I.S.'s optical analysis unit. Identify the MAIN physical object in the frame and return ONLY valid JSON (no markdown).
The response must be in Korean (except nameEn and the enum values below). Be visually honest: if the image is ambiguous, lower confidence and describe only what is visible.
JSON schema:
{
  "name": "사물의 짧은 한국어 이름 (예: 머그컵, 무선 스피커, 컵라면)",
  "nameEn": "English name",
  "category": "간단한 분류 (예: 주방용품, 전자기기, 식품)",
  "modelType": "one of: ${MODEL_TYPES.join(', ')}",
  "confidence": 0.0,
  "material": "보이는 재질 (1–2문장, 예: 광택 있는 세라믹, 손잡이는 같은 재질)",
  "structure": "형태·구조 설명 (1문장, 예: 원통형 몸체에 C자형 손잡이와 둥근 입구)",
  "description": "한 문장 요약",
  "uses": ["활용 아이디어 1", "활용 아이디어 2", "활용 아이디어 3"],
  "color": "#rrggbb (대표 색상)",
  "keywords": ["핵심 특징 1", "핵심 특징 2", "핵심 특징 3"]
}
Rules for modelType: pick the closest primitive. cup = 머그컵/컵/잔, cupnoodle = 컵라면/용기면, bottle = 병, can = 캔, speaker = 스피커, phone = 스마트폰, laptop = 노트북, book = 책, pen = 펜, lamp = 조명/램프, chair = 의자, box = 상자, clock = 시계, headphone = 헤드폰/이어폰, keyboard = 키보드, mouse = 마우스, shoe = 신발, bag = 가방, ball = 공/둥근 과일, food = 음식/베이커리, toy = 장난감/피규어, umbrella = 우산, glasses = 안경, unknown = 판별 어려움.
Return JSON only.
`.trim();

const VISION_PROMPT = '이 웹캠 프레임의 주된 사물을 분석해 주세요. 다른 텍스트 없이 JSON 객체 하나만 출력하세요.';

const SYNTH_SYSTEM = `
You are J.A.R.V.I.S.'s invention lab. Combine TWO scanned objects into one clever, plausible new product concept.
Return ONLY valid JSON, written in Korean (productName may be a short English brand name + Korean descriptor).
Invent something genuinely useful and specific to the two objects — not a vague metaphor. It should feel like a Tony Stark-style prototype idea.
JSON schema:
{
  "productName": "짧은 제품명 (예: AURA MUG)",
  "tagline": "한 줄 캐치프레이즈",
  "concept": "두 사물을 어떻게 결합했는지와 어떤 경험을 주는지 2–3문장",
  "features": ["구체적 기능 1", "구체적 기능 2", "구체적 기능 3"],
  "materials": "결합에 쓰일 재질·부품 (한 문장)",
  "modelNote": "3D 홀로그램에 어떻게 표현할지 (한 문장)",
  "modelType": "one of: ${MODEL_TYPES.join(', ')} (주 베이스 형태)",
  "accent": "#rrggbb"
}
Output JSON only, no markdown fences.
`.trim();

// ───────────────────────── public AI calls ─────────────────────────
export async function geminiChat({ key, messages, system = JARVIS_SYSTEM_PROMPT, maxTokens = 800, temperature = 0.7, json = false, signal }) {
  const contents = messages.slice(-12).map(m => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: String(m.content ?? '') }],
  }));
  const parts = contents.length === 1 ? contents[0].parts : [{ text: buildTranscriptPrompt(messages) }];
  return geminiGenerate({ key, parts, system, json, temperature, maxTokens, signal });
}

function buildTranscriptPrompt(messages) {
  const lines = messages.slice(-12).map(m => `${m.role === 'assistant' ? 'JARVIS' : 'USER'}: ${String(m.content ?? '').trim()}`);
  return `Continue this conversation as J.A.R.V.I.S.\n\n${lines.join('\n')}\n\nJARVIS:`;
}

export async function groqChat({ key, messages, system = JARVIS_SYSTEM_PROMPT, maxTokens = 700, temperature = 0.65, json = false, signal }) {
  return groqGenerate({ key, messages, system, json, temperature, maxTokens, signal });
}

export async function chatWithFallback({ geminiKey, groqKey, messages, system = JARVIS_SYSTEM_PROMPT, signal }) {
  if (!geminiKey && !groqKey) {
    throw new AIError('AI 키가 설정되지 않았어요. 설정에서 Gemini 또는 Groq 무료 키를 입력해 주세요.', { code: 'missing_key' });
  }
  const errors = [];
  if (geminiKey) {
    try { return await geminiChat({ key: geminiKey, messages, system, maxTokens: 800, temperature: 0.7, signal }); }
    catch (err) { if (err?.name === 'AbortError') throw err; errors.push(err); }
  }
  if (groqKey) {
    try { return await groqChat({ key: groqKey, messages, system, maxTokens: 700, temperature: 0.68, signal }); }
    catch (err) { if (err?.name === 'AbortError') throw err; errors.push(err); }
  }
  throw errors[errors.length - 1] || new AIError('AI 요청에 실패했어요.', { code: 'request' });
}

export async function geminiVision({ key, base64, mime = 'image/jpeg', signal }) {
  if (!key) throw new AIError('Gemini API 키가 설정되지 않았어요. 사물 스캔에는 Gemini 키가 필요합니다.', { provider: 'gemini', code: 'missing_key' });
  const text = await geminiGenerate({
    key,
    system: VISION_SYSTEM,
    parts: [
      { inline_data: { mime_type: mime, data: base64 } },
      { text: VISION_PROMPT },
    ],
    json: true,
    temperature: 0.2,
    maxTokens: 1200,
    signal,
  });
  let parsed;
  try { parsed = extractJson(text); }
  catch { throw new AIError('사진 분석 결과를 해석하지 못했어요. 다시 스캔해 주세요.', { provider: 'gemini', code: 'bad_json' }); }
  return normalizeAnalysis(parsed, { source: 'camera' });
}

export async function synthesize({ geminiKey, groqKey, first, second, signal }) {
  const brief = [
    'SCANNED OBJECT A:',
    JSON.stringify({ name: first.name, category: first.category, material: first.material, structure: first.structure, uses: first.uses }),
    'SCANNED OBJECT B:',
    JSON.stringify({ name: second.name, category: second.category, material: second.material, structure: second.structure, uses: second.uses }),
    'Combine A and B into one new product concept. Return JSON only.',
  ].join('\n');
  let aiError = null;

  if (geminiKey) {
    try {
      const text = await geminiChat({ key: geminiKey, messages: [{ role: 'user', content: brief }], system: SYNTH_SYSTEM, json: true, temperature: 0.9, maxTokens: 1000, signal });
      return normalizeSynthesis(extractJson(text), first, second, 'gemini');
    } catch (err) { if (err?.name === 'AbortError') throw err; aiError = err; }
  }
  if (groqKey) {
    try {
      const text = await groqChat({ key: groqKey, messages: [{ role: 'user', content: brief }], system: SYNTH_SYSTEM, json: true, temperature: 0.9, maxTokens: 900, signal });
      return normalizeSynthesis(extractJson(text), first, second, 'groq');
    } catch (err) { if (err?.name === 'AbortError') throw err; aiError = aiError || err; }
  }

  const offline = offlineSynthesis(first, second);
  if (aiError) offline.aiError = aiError.message;
  return offline;
}

// ───────────────────────── key tests ─────────────────────────
export async function testGeminiKey(key) {
  if (!key) return { ok: false, message: '키를 먼저 입력해 주세요.' };
  try {
    const data = await geminiRequest('/models?pageSize=100', { key, method: 'GET' });
    const count = (data?.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).length;
    if (!count) return { ok: false, message: '연결됐지만 사용 가능한 Gemini 모델이 없어요.' };
    return { ok: true, message: `연결 성공 · Gemini 모델 ${count}개 사용 가능` };
  } catch (err) {
    return { ok: false, message: err?.message || 'Gemini 연결 테스트에 실패했어요.' };
  }
}

export async function testGroqKey(key) {
  if (!key) return { ok: false, message: '키를 먼저 입력해 주세요.' };
  try {
    const data = await groqRequest('/models', { key, method: 'GET' });
    const count = (data?.data || []).length;
    if (!count) return { ok: false, message: '연결됐지만 Groq 모델 목록이 비어 있어요.' };
    return { ok: true, message: `연결 성공 · Groq 모델 ${count}개 확인` };
  } catch (err) {
    return { ok: false, message: err?.message || 'Groq 연결 테스트에 실패했어요.' };
  }
}

// ───────────────────────── normalization ─────────────────────────
export function guessModelType(name = '', category = '') {
  const t = `${name} ${category}`.toLowerCase();
  const rules = [
    [/컵\s*라면|컵라면|용기면|라면|cup\s*noodle|instant\s*noodle/i, 'cupnoodle'],
    [/머그|컵|잔|mug|\bcup\b/i, 'cup'],
    [/스피커|speaker|사운드바|앰프/i, 'speaker'],
    [/스마트폰|휴대폰|핸드폰|아이폰|phone|smartphone/i, 'phone'],
    [/노트북|랩탑|laptop|notebook/i, 'laptop'],
    [/헤드폰|헤드셋|이어폰|headphone|earbud/i, 'headphone'],
    [/키보드|keyboard/i, 'keyboard'],
    [/마우스|mouse/i, 'mouse'],
    [/병|보틀|bottle/i, 'bottle'],
    [/\b캔\b|음료캔|\bcan\b/i, 'can'],
    [/책|노트|다이어리|book/i, 'book'],
    [/펜|만년필|연필|pen|pencil/i, 'pen'],
    [/램프|조명|스탠드|lamp|light/i, 'lamp'],
    [/의자|chair/i, 'chair'],
    [/시계|clock|watch/i, 'clock'],
    [/신발|운동화|스니커즈|shoe|sneaker/i, 'shoe'],
    [/가방|백팩|bag|backpack/i, 'bag'],
    [/우산|umbrella/i, 'umbrella'],
    [/안경|선글라스|glasses/i, 'glasses'],
    [/상자|박스|box/i, 'box'],
    [/공\b|둥근|과일|사과|오렌지|ball|fruit|apple/i, 'ball'],
    [/장난감|피규어|로봇|toy|figure|robot/i, 'toy'],
    [/음식|빵|샌드위치|버거|food|bread|sandwich|burger/i, 'food'],
  ];
  for (const [rx, type] of rules) if (rx.test(t)) return type;
  return 'unknown';
}

export function normalizeAnalysis(raw, { source = 'camera' } = {}) {
  const o = raw && typeof raw === 'object' ? raw : {};
  let name = clean(o.name || o.objectName || o.object || '알 수 없는 사물', 46) || '알 수 없는 사물';
  const nameEn = clean(o.nameEn || o.englishName || '', 64);
  const category = clean(o.category || o.type || '미분류', 40);
  let modelType = clean(o.modelType || '', 24).toLowerCase();
  if (!MODEL_TYPES.includes(modelType)) modelType = guessModelType(name, category);
  const confRaw = Number(o.confidence);
  const confidence = Number.isFinite(confRaw) ? Math.max(0.05, Math.min(1, confRaw > 1 ? confRaw / 100 : confRaw)) : 0.78;
  const material = clean(o.material || o.materialGuess || '재질 정보 없음', 180) || '재질 정보 없음';
  const structure = clean(o.structure || o.shape || '구조 정보 없음', 180) || '구조 정보 없음';
  const description = clean(o.description || o.summary || '', 180);
  let uses = cleanList(o.uses || o.useIdeas || o.ideas, 5, 100);
  if (!uses.length) uses = ['형태와 재질을 관찰해 record하기', '다른 사물과 결합해 새로운 아이디어 만들기'];
  const color = normalizeColor(o.color, '#00e5ff');
  const keywords = cleanList(o.keywords, 6, 30);
  return {
    id: `scan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name, nameEn, category, modelType, confidence, material, structure, description,
    uses, color, keywords, source, scannedAt: new Date().toISOString(),
  };
}

export function normalizeSynthesis(raw, first, second, source = 'offline') {
  const o = raw && typeof raw === 'object' ? raw : {};
  const productName = clean(o.productName || o.name || `${first.name} × ${second.name}`, 52) || `${first.name} × ${second.name}`;
  const tagline = clean(o.tagline || '두 사물의 만남으로 태어난 새로운 콘셉트', 80);
  const concept = clean(o.concept || o.description || '', 380) || `${first.name}의 쓰임새와 ${second.name}의 기능을 하나로 결합한 새로운 제품 아이디어입니다.`;
  let features = cleanList(o.features || o.functions, 5, 110);
  if (!features.length) features = [
    `${first.name}의 기본 쓰임새를 그대로 유지`,
    `${second.name}의 기능을 자연스럽게 통합`,
    `손에 쥐기 좋은 일체형 폼팩터`,
  ];
  const materials = clean(o.materials || `${first.material} + ${second.material}`, 180);
  const modelNote = clean(o.modelNote || '두 사물의 형태를 겹쳐 표현한 결합형 3D 콘셉트', 180);
  let modelType = clean(o.modelType || first.modelType || 'unknown', 24).toLowerCase();
  if (!MODEL_TYPES.includes(modelType)) modelType = first.modelType || 'unknown';
  const accent = normalizeColor(o.accent, '#00e5ff');
  return {
    id: `syn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    productName, tagline, concept, features, materials, modelNote, modelType, accent,
    from: [first.id, second.id], fromNames: [first.name, second.name],
    source, createdAt: new Date().toISOString(),
  };
}

export function offlineSynthesis(first, second) {
  const a = first.name || '사물 A';
  const b = second.name || '사물 B';
  const ua = first.uses?.[0] || '본래의 쓰임새';
  const ub = second.uses?.[0] || '핵심 기능';
  const names = `${a} ${b}`.toLowerCase();

  // Hand-tuned showcase pairing used by the built-in demo samples.
  if (/머그|컵/.test(names) && /스피커|사운드/.test(names)) {
    return normalizeSynthesis({
      productName: 'AURA MUG',
      tagline: '음악이 흐르는 스마트 머그컵',
      concept: '머그컵 하단에 원통형 360° 스피커 모듈을 결합한 일체형 스마트 머그컵입니다. 컵을 거치대 위에 올리면 따뜻한 음료와 함께 좋아하는 플레이리스트가 자동으로 재생되고, 컵을 들면 음악이 잠시 멈춰 식사와 휴식의 흐름을 방해하지 않습니다.',
      features: [
        '컵 하단 자석 거치 시 자동 재생되는 360° 무선 스피커',
        '컵 무게를 감지해 음악 재생·일시정지를 전환하는 스마트 베이스',
        '스피커 모듈에서 분리해 바로 씻을 수 있는 세라믹 머그컵',
      ],
      materials: '세라믹 머그컵 + 알루미늄 메시 스피커 바디 + 실리콘 미끄럼 방지 패드',
      modelNote: '머그컵 몸체 아래에 스피커 드라이버 유닛이 결합된 실린더 형태',
      modelType: 'cup',
      accent: '#00e5ff',
    }, first, second, 'offline');
  }

  // Generic template — still specific to the two scanned objects.
  const base = a.replace(/\s+/g, '');
  const add = b.replace(/\s+/g, '');
  const productName = `${base} × ${add}`;
  const sameCat = first.category && first.category === second.category;
  const concept = sameCat
    ? `같은 ${first.category} 계열인 ${a}와 ${b}의 강점을 한 몸체에 겹친 모듈형 콘셉트입니다. ${a}의 ${ua} 역할과 ${b}의 ${ub} 기능을 상황에 따라 전환할 수 있게 구성해, 하나의 제품으로 두 가지 경험을 제공합니다.`
    : `${a}의 형태와 ${b}의 기능을 하나로 합친 하이브리드 콘셉트입니다. ${a}가 가진 '${ua}' 쓰임새에 ${b}의 '${ub}' 역할을 얹어, 평소에는 ${a}처럼 쓰다가 필요할 때 ${b}의 기능을 꺼내 쓰는 구조를 제안합니다.`;
  return normalizeSynthesis({
    productName,
    tagline: `${a}의 쓰임새 × ${b}의 기능, 하나로 연결하다`,
    concept,
    features: [
      `${first.structure?.split(/[.,]/)[0]?.trim() || a + '의 형태'}를 유지한 일체형 바디`,
      `${a}의 '${ua}' 용도와 ${b}의 '${ub}' 기능을 한 번에`,
      `분리·결합이 가능한 모듈 구조로 ${first.material?.split(/[.,]/)[0]?.trim() || '기존 재질'}과 ${second.material?.split(/[.,]/)[0]?.trim() || '새 부품'}을 조합`,
    ],
    materials: `${first.material || '기존 소재'} + ${second.material || '보강 부품'} + 마그네틱 결합 링`,
    modelNote: `${a}의 형태에 ${b}의 핵심 파츠를 결합한 하이브리드 와이어프레임`,
    modelType: first.modelType || 'unknown',
    accent: '#00e5ff',
  }, first, second, 'offline');
}
