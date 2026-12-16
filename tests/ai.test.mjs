// Run with:  node tests/ai.test.mjs
// Pure Node test for the AI request layer (fetch is mocked; no real keys or network calls).
import assert from 'node:assert/strict';
import {
  extractJson, normalizeAnalysis, offlineSynthesis, geminiChat, groqChat, geminiVision,
  synthesize, chatWithFallback, testGeminiKey, testGroqKey, AIError,
} from '../js/ai.js';

const calls = [];
let responder = null;
globalThis.fetch = async (url, init = {}) => {
  calls.push({ url: String(url), method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null, headers: init.headers || {} });
  const r = await responder(String(url), init);
  return {
    ok: r.status >= 200 && r.status < 300,
    status: r.status,
    json: async () => r.body,
  };
};
const geminiOk = (text) => ({ status: 200, body: { candidates: [{ content: { parts: [{ text }] } }] } });
const groqOk = (text) => ({ status: 200, body: { choices: [{ message: { content: text } }] } });

// 1. JSON extraction
assert.deepEqual(extractJson('```json\n{"a": 1}\n```'), { a: 1 });
assert.deepEqual(extractJson('prefix {"name":"머그컵","ok":true} suffix'), { name: '머그컵', ok: true });

// 2. normalizeAnalysis
const raw = {
  name: '  테스트   사물 ', nameEn: 'Test Thing', category: '주방용품', modelType: 'invalid-type',
  confidence: 92, material: '세라믹', structure: '원통형', uses: ['쓰임1', '쓰임1', '쓰임2'],
  color: '#AABBCC', keywords: ['a'],
};
const norm = normalizeAnalysis(raw);
assert.equal(norm.name, '테스트 사물');
assert.equal(norm.modelType, 'unknown');
assert.equal(norm.confidence, 0.92);
assert.deepEqual(norm.uses, ['쓰임1', '쓰임2']);
assert.equal(norm.color, '#aabbcc');
assert.equal(normalizeAnalysis({ name: '머그컵', modelType: 'bogus' }).modelType, 'cup');
assert.equal(normalizeAnalysis({ name: '무선 스피커', modelType: 'bogus' }).modelType, 'speaker');

// 3. offline synthesis showcase
const mug = normalizeAnalysis({ name: '머그컵', category: '주방용품', modelType: 'cup', confidence: 0.98, material: '세라믹', structure: '원통형 손잡이', uses: ['음료'], color: '#e9e4d8' });
const speaker = normalizeAnalysis({ name: '무선 스피커', category: '전자기기', modelType: 'speaker', confidence: 0.97, material: '알루미늄', structure: '듀얼 드라이버', uses: ['음악'], color: '#425b72' });
const offline = offlineSynthesis(mug, speaker);
assert.equal(offline.productName, 'AURA MUG');
assert.equal(offline.source, 'offline');
assert.ok(offline.features.length >= 3);
assert.match(offline.concept, /스피커/);
const generic = offlineSynthesis(
  normalizeAnalysis({ name: '노트북', modelType: 'laptop', category: '전자기기', uses: ['작업'], material: '알루미늄', structure: '접이식 바디' }),
  normalizeAnalysis({ name: '우산', modelType: 'umbrella', category: '생활용품', uses: ['비막이'], material: '나일론', structure: '접이식 우산' })
);
assert.match(generic.productName, /노트북.*우산/);
assert.equal(generic.fromNames.length, 2);

// 4. Gemini chat request shape + model fallback
calls.length = 0;
responder = (url) => {
  if (url.includes('gemini-2.5-flash:') && !url.includes('flash-lite')) return { status: 429, body: { error: { message: 'quota exceeded' } } };
  return geminiOk('Hello from lite');
};
const gReply = await geminiChat({ key: 'TEST_GEMINI_KEY', messages: [{ role: 'user', content: '안녕' }] });
assert.equal(gReply, 'Hello from lite');
assert.equal(calls.length, 2);
assert.ok(calls[0].url.includes('generativelanguage.googleapis.com'));
assert.ok(calls[0].url.includes('key=TEST_GEMINI_KEY'));
assert.equal(calls[0].body.system_instruction.parts[0].text.includes('J.A.R.V.I.S.'), true);
assert.ok(calls[1].url.includes('gemini-2.5-flash-lite'));

// 5. invalid key maps to friendly error and does not retry
calls.length = 0;
responder = () => ({ status: 400, body: { error: { message: 'API key not valid. API_KEY_INVALID' } } });
await assert.rejects(
  () => geminiChat({ key: 'BAD', messages: [{ role: 'user', content: 'hi' }] }),
  (err) => err instanceof AIError && err.code === 'invalid_key' && /올바르지/.test(err.message),
);
assert.equal(calls.length, 1);

// 6. Vision request uses inline_data + json mode, parses result
calls.length = 0;
responder = () => geminiOk(JSON.stringify({ name: '머그컵', nameEn: 'Mug', category: '주방용품', modelType: 'cup', confidence: 0.9, material: '세라믹', structure: '원통형', uses: ['음료'] }));
const vision = await geminiVision({ key: 'TEST', base64: 'AAAA', mime: 'image/jpeg' });
assert.equal(vision.name, '머그컵');
assert.equal(vision.modelType, 'cup');
const vBody = calls[0].body;
assert.equal(vBody.contents[0].parts[0].inline_data.mime_type, 'image/jpeg');
assert.equal(vBody.contents[0].parts[0].inline_data.data, 'AAAA');
assert.equal(vBody.generationConfig.responseMimeType, 'application/json');

// 7. Groq request shape
calls.length = 0;
responder = () => groqOk('Groq reply');
const qReply = await groqChat({ key: 'gsk_TEST', messages: [{ role: 'user', content: 'hi' }] });
assert.equal(qReply, 'Groq reply');
assert.ok(calls[0].url.includes('api.groq.com/openai/v1/chat/completions'));
assert.equal(calls[0].headers.Authorization, 'Bearer gsk_TEST');
assert.equal(calls[0].body.messages[0].role, 'system');

// 8. chatWithFallback: Gemini fails 400 invalid -> Groq succeeds
calls.length = 0;
responder = (url) => url.includes('googleapis') ? { status: 400, body: { error: { message: 'API_KEY_INVALID' } } } : groqOk('Fallback works');
const fb = await chatWithFallback({ geminiKey: 'BAD', groqKey: 'gsk_OK', messages: [{ role: 'user', content: 'hi' }] });
assert.equal(fb, 'Fallback works');
assert.equal(calls.length, 2);

// 9. no keys
await assert.rejects(() => chatWithFallback({ geminiKey: '', groqKey: '', messages: [] }), (e) => e.code === 'missing_key');

// 10. synthesize no keys -> offline, with two objects
calls.length = 0;
const syn = await synthesize({ geminiKey: '', groqKey: '', first: mug, second: speaker });
assert.equal(syn.source, 'offline');
assert.equal(syn.productName, 'AURA MUG');
assert.equal(calls.length, 0);

// 11. synthesize with AI returns normalized JSON
calls.length = 0;
responder = () => geminiOk('```json\n{"productName":"SOLAR CUP","tagline":"빛을 담는 컵","concept":"개념 설명","features":["f1","f2"],"materials":"유리","modelNote":"모델 메모","modelType":"cup","accent":"#aabbcc"}\n```');
const synAI = await synthesize({ geminiKey: 'GOOD', groqKey: '', first: mug, second: speaker });
assert.equal(synAI.productName, 'SOLAR CUP');
assert.equal(synAI.source, 'gemini');
assert.equal(synAI.accent, '#aabbcc');

// 12. key tests
responder = (url) => url.includes('googleapis') ? { status: 200, body: { models: [{ supportedGenerationMethods: ['generateContent'] }, { supportedGenerationMethods: ['embedContent'] }] } } : { status: 200, body: { data: [{ id: 'm1' }, { id: 'm2' }] } };
assert.equal((await testGeminiKey('k')).ok, true);
assert.equal((await testGroqKey('g')).ok, true);
responder = () => ({ status: 401, body: { error: { message: 'Invalid API Key' } } });
const bad = await testGroqKey('bad');
assert.equal(bad.ok, false);
assert.match(bad.message, /올바르지/);

console.log('ALL AI TESTS PASSED');
