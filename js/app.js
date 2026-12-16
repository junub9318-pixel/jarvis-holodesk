// ═══════════════════════════════════════════════════════════════
// J.A.R.V.I.S. HOLODESK — application controller
// ═══════════════════════════════════════════════════════════════
import { HoloViewer } from './hologram.js';
import { HandTracker } from './handtracker.js';
import { BridgeClient, BRIDGE_TARGETS } from './bridge.js';
import { TtsController, VoiceListener, speechErrorMessage } from './speech.js';
import {
  chatWithFallback, geminiVision, synthesize, testGeminiKey, testGroqKey,
  offlineSynthesis, normalizeSynthesis, AIError,
} from './ai.js';

const $ = (id) => document.getElementById(id);
const STORAGE_KEY = 'jarvis.holodesk.settings.v1';
const MAX_SPARK_POINTS = 26;

// ───────────────────────── state ─────────────────────────
const state = {
  settings: { geminiKey: '', groqKey: '', voice: true },
  camera: 'standby', // standby | loading | live | error
  stream: null,
  tracker: null,
  holo: null,
  bridge: null,
  bridgeOnline: false,
  currentAnalysis: null,
  currentSynthesis: null,
  scanHistory: [],
  demoIndex: 0,
  busy: false,
  chatBusy: false,
  listening: false,
  pinch: { present: false, pinching: false, mode: null, target: null, startX: 0, startY: 0, lastX: 0, lastY: 0, offX: 0, offY: 0, hover: null },
  offsets: new Map(),
  cpuHistory: new Array(MAX_SPARK_POINTS).fill(0),
  chatHistory: [],
  tts: null,
  voice: null,
};

const els = {};
let toastTimer = 0;
let lastUserInterim = '';

const DEMO_SAMPLES = [
  {
    name: '머그컵', nameEn: 'Ceramic Mug', category: '주방용품', modelType: 'cup', confidence: 0.98,
    material: '광택 있는 아이보리 세라믹, 손잡이까지 같은 세라믹 소재',
    structure: '원통형 몸체에 둥근 입구, 오른쪽에 C자형 손잡이가 달린 형태',
    description: '따뜻한 음료를 담아 마시는 데 쓰는 평범한 세라믹 머그컵입니다.',
    uses: ['커피·차·우유 등 음료 담기', '책상 위 펜꽂이로 재활용', '작은 화분의 겉컵으로 활용'],
    color: '#e9e4d8', keywords: ['세라믹', '원통형', 'C자 손잡이'], source: 'demo',
  },
  {
    name: '무선 스피커', nameEn: 'Wireless Speaker', category: '전자기기', modelType: 'speaker', confidence: 0.97,
    material: '패브릭 메시 그릴, 무광 알루미늄 바디, 하단 실리콘 패드',
    structure: '모서리가 둥근 직사각형 바디 전면에 원형 드라이버 2개가 나란히 배치된 형태',
    description: '블루투스로 연결해 책상 위에서 음악을 재생하는 소형 무선 스피커입니다.',
    uses: ['책상 위 음악 감상', '스마트폰 무선 스피커폰', '팟캐스트·오디오북 듣기'],
    color: '#425b72', keywords: ['듀얼 드라이버', '패브릭 그릴', '블루투스'], source: 'demo',
  },
];

// ───────────────────────── small helpers ─────────────────────────
function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}
function clamp(n, min, max) { return Math.max(min, Math.min(max, n)); }
function pad2(n) { return String(n).padStart(2, '0'); }
function round1(n) { return Math.round(n * 10) / 10; }

// Korean subject particle helper: josa('머그컵', '을/를') -> '머그컵을'
function hasBatchim(word) {
  const chars = Array.from(String(word || '').replace(/[\s.,!?~'"()\[\]{}]+$/g, ''));
  const last = chars[chars.length - 1];
  if (!last) return false;
  const code = last.charCodeAt(0);
  if (code >= 0xAC00 && code <= 0xD7A3) return (code - 0xAC00) % 28 !== 0;
  if (/[a-z0-9]/i.test(last)) return !/[aeiou]$/i.test(last);
  return false;
}
function josa(word, pair) {
  const [withBatchim, withoutBatchim] = String(pair).split('/');
  return `${word}${hasBatchim(word) ? withBatchim : withoutBatchim}`;
}

function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (saved && typeof saved === 'object') {
      state.settings.geminiKey = typeof saved.geminiKey === 'string' ? saved.geminiKey.trim() : '';
      state.settings.groqKey = typeof saved.groqKey === 'string' ? saved.groqKey.trim() : '';
      state.settings.voice = saved.voice !== false;
    }
  } catch { /* localStorage may be unavailable; stay in-memory */ }
}

function persistSettings() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state.settings)); return true; }
  catch { return false; }
}

function showToast(message, kind = '', ms = 3600) {
  if (!els.toast) return;
  window.clearTimeout(toastTimer);
  els.toast.textContent = message;
  els.toast.className = `toast show${kind ? ' ' + kind : ''}`;
  toastTimer = window.setTimeout(() => { els.toast.className = 'toast'; }, ms);
}

function setTicker(text) {
  if (els.tickerText && text) els.tickerText.textContent = text;
}

// ───────────────────────── clock ─────────────────────────
let timeFormatter, dateTimeFormatter;
function initClock() {
  try {
    timeFormatter = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
    dateTimeFormatter = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' });
  } catch { /* fallback below */ }
  tickClock();
  window.setInterval(tickClock, 1000);
}

function kstParts(now = new Date()) {
  if (!timeFormatter) return null;
  const time = timeFormatter.formatToParts(now).reduce((acc, p) => { acc[p.type] = p.value; return acc; }, {});
  const date = dateTimeFormatter.formatToParts(now).reduce((acc, p) => { acc[p.type] = p.value; return acc; }, {});
  return { time, date };
}

function tickClock() {
  const now = new Date();
  const kp = kstParts(now);
  if (kp) {
    const time = `${kp.time.hour}:${kp.time.minute}:${kp.time.second}`;
    if (els.clockTime) els.clockTime.textContent = time;
    if (els.clockDate) els.clockDate.textContent = `${kp.date.year}.${kp.date.month}.${kp.date.day} ${String(kp.date.weekday || '').toUpperCase()}`;
    if (els.tickerClock) els.tickerClock.textContent = `${time} KST`;
  } else {
    const time = `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;
    if (els.clockTime) els.clockTime.textContent = time;
    if (els.clockDate) els.clockDate.textContent = `${now.getFullYear()}.${pad2(now.getMonth() + 1)}.${pad2(now.getDate())}`;
    if (els.tickerClock) els.tickerClock.textContent = `${time} LOCAL`;
  }
}

// ───────────────────────── transcript ─────────────────────────
function addMessage(role, text, { typing = false, speak = false } = {}) {
  const wrap = els.transcript;
  if (!wrap) return null;
  const row = document.createElement('div');
  row.className = `msg ${role}${typing ? ' typing' : ''}`;
  const speaker = document.createElement('span');
  speaker.className = 'speaker';
  speaker.textContent = role === 'jarvis' ? 'J.A.R.V.I.S.' : role === 'user' ? 'USER' : 'SYS';
  const content = document.createElement('span');
  content.className = 'text';
  content.textContent = text;
  row.append(speaker, content);
  wrap.appendChild(row);
  while (wrap.children.length > 36) wrap.removeChild(wrap.firstElementChild);
  wrap.scrollTop = wrap.scrollHeight;
  if (speak && text) speakText(text);
  return { row, content };
}

function jarvisSay(text, { speak = true, typing = false } = {}) {
  const message = String(text || '').trim();
  if (!message) return null;
  const node = addMessage('jarvis', message, { typing });
  if (speak && !typing) speakText(message);
  return node;
}

function speakText(text) {
  if (!state.settings.voice || !state.tts) {
    updateWave(false);
    return;
  }
  const started = state.tts.speak(text);
  if (!started) updateWave(false);
}

function updateWave(active) {
  if (els.voiceBars) els.voiceBars.classList.toggle('active', !!active);
  if (els.speakIndicator) {
    els.speakIndicator.classList.toggle('speaking', !!active && state.tts?.speaking);
    els.speakIndicator.textContent = !state.settings.voice ? 'TTS OFF' : state.tts?.speaking ? 'SPEAKING…' : state.listening ? 'LISTENING…' : 'TTS READY';
  }
}

// ───────────────────────── settings UI ─────────────────────────
function updateKeyStatus() {
  const gem = !!state.settings.geminiKey;
  const groq = !!state.settings.groqKey;
  if (els.keyStatusGemini) {
    els.keyStatusGemini.classList.toggle('configured', gem);
    els.keyStatusGemini.title = gem ? 'Gemini API 키 저장됨' : 'Gemini API 키 설정 필요';
  }
  if (els.keyStatusGroq) {
    els.keyStatusGroq.classList.toggle('configured', groq);
    els.keyStatusGroq.title = groq ? 'Groq API 키 저장됨' : 'Groq API 키 설정 필요';
  }
  if (els.ttsBtn) {
    els.ttsBtn.setAttribute('aria-pressed', String(!!state.settings.voice));
    els.ttsBtn.textContent = `VOICE OUT: ${state.settings.voice ? 'ON' : 'OFF'}`;
  }
  if (els.speakIndicator) els.speakIndicator.textContent = !state.settings.voice ? 'TTS OFF' : state.tts?.speaking ? 'SPEAKING…' : 'TTS READY';
}

function setTestResult(which, text, kind = '') {
  const el = which === 'gemini' ? els.testResultGemini : els.testResultGroq;
  if (!el) return;
  el.textContent = text;
  el.className = `test-result${kind ? ' ' + kind : ''}`;
}

function openSettings(focus = null) {
  if (!els.settingsModal) return;
  els.geminiKeyInput.value = state.settings.geminiKey;
  els.groqKeyInput.value = state.settings.groqKey;
  els.voiceToggle.checked = !!state.settings.voice;
  els.geminiKeyInput.type = 'password';
  els.groqKeyInput.type = 'password';
  els.toggleGemini.textContent = 'SHOW';
  els.toggleGroq.textContent = 'SHOW';
  setTestResult('gemini', state.settings.geminiKey ? '저장된 키가 있습니다. TEST로 연결을 확인할 수 있습니다.' : '키를 입력하면 연결을 테스트할 수 있습니다.');
  setTestResult('groq', state.settings.groqKey ? '저장된 키가 있습니다. TEST로 연결을 확인할 수 있습니다.' : '키를 입력하면 연결을 테스트할 수 있습니다.');
  els.clearKeysBtn.textContent = '키 삭제';
  els.clearKeysBtn.dataset.armed = 'false';
  els.settingsModal.hidden = false;
  window.setTimeout(() => {
    if (focus === 'gemini') els.geminiKeyInput.focus();
    else if (focus === 'groq') els.groqKeyInput.focus();
    else els.geminiKeyInput.focus();
  }, 30);
}

function closeSettings() {
  if (els.settingsModal) els.settingsModal.hidden = true;
}

function saveSettingsFromModal() {
  const gem = els.geminiKeyInput.value.trim();
  const groq = els.groqKeyInput.value.trim();
  const voice = !!els.voiceToggle.checked;
  state.settings.geminiKey = gem;
  state.settings.groqKey = groq;
  state.settings.voice = voice;
  const stored = persistSettings();
  state.tts?.setEnabled(voice);
  updateKeyStatus();
  closeSettings();
  updateWave(false);
  if (stored) {
    showToast('설정이 저장되었습니다. 키는 이 브라우저에만 보관됩니다.');
    addMessage('system', `API 설정 저장됨 · Gemini ${gem ? 'ON' : 'OFF'} · Groq ${groq ? 'ON' : 'OFF'} · 음성 출력 ${voice ? 'ON' : 'OFF'}`);
  } else {
    showToast('브라우저 저장소에 접근할 수 없어 이번 세션에만 적용됩니다.', 'warn');
    addMessage('system', '브라우저 저장소에 접근할 수 없어 설정이 이번 세션에만 유지됩니다.');
  }
}

async function runKeyTest(which) {
  const isGemini = which === 'gemini';
  const input = isGemini ? els.geminiKeyInput : els.groqKeyInput;
  const btn = isGemini ? els.testGeminiBtn : els.testGroqBtn;
  const key = input.value.trim();
  if (!key) { setTestResult(which, '키를 먼저 입력해 주세요.', 'err'); input.focus(); return; }
  const old = btn.textContent;
  btn.disabled = true; btn.textContent = '…';
  setTestResult(which, '연결을 확인하는 중…', 'busy');
  try {
    const result = isGemini ? await testGeminiKey(key) : await testGroqKey(key);
    if (result.ok) {
      const saved = (isGemini ? state.settings.geminiKey : state.settings.groqKey) === key;
      setTestResult(which, `${result.message}${saved ? '' : ' · 저장을 눌러 적용하세요.'}`, 'ok');
    } else {
      setTestResult(which, result.message, 'err');
    }
  } catch (err) {
    setTestResult(which, err?.message || '연결 테스트에 실패했어요.', 'err');
  } finally {
    btn.disabled = false; btn.textContent = old;
  }
}

function toggleKeyVisibility(which) {
  const input = which === 'gemini' ? els.geminiKeyInput : els.groqKeyInput;
  const btn = which === 'gemini' ? els.toggleGemini : els.toggleGroq;
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  btn.textContent = show ? 'HIDE' : 'SHOW';
}

function handleClearKeys() {
  const btn = els.clearKeysBtn;
  if (btn.dataset.armed !== 'true') {
    btn.dataset.armed = 'true';
    btn.textContent = '한 번 더 누르면 삭제';
    window.setTimeout(() => {
      if (els.clearKeysBtn.dataset.armed === 'true') {
        els.clearKeysBtn.dataset.armed = 'false';
        els.clearKeysBtn.textContent = '키 삭제';
      }
    }, 4000);
    return;
  }
  els.geminiKeyInput.value = '';
  els.groqKeyInput.value = '';
  state.settings.geminiKey = '';
  state.settings.groqKey = '';
  persistSettings();
  updateKeyStatus();
  btn.dataset.armed = 'false';
  btn.textContent = '키 삭제';
  setTestResult('gemini', '저장된 키를 삭제했습니다.');
  setTestResult('groq', '저장된 키를 삭제했습니다.');
  showToast('저장된 API 키를 삭제했습니다.');
}

function initSettings() {
  els.settingsBtn.addEventListener('click', () => openSettings());
  document.querySelectorAll('[data-open-settings]').forEach(btn => {
    btn.addEventListener('click', () => openSettings(btn.dataset.openSettings));
  });
  els.settingsClose.addEventListener('click', closeSettings);
  if (els.settingsCancelBtn) els.settingsCancelBtn.addEventListener('click', closeSettings);
  els.settingsModal.addEventListener('mousedown', (e) => { if (e.target === els.settingsModal) closeSettings(); });
  els.saveSettingsBtn.addEventListener('click', saveSettingsFromModal);
  els.toggleGemini.addEventListener('click', () => toggleKeyVisibility('gemini'));
  els.toggleGroq.addEventListener('click', () => toggleKeyVisibility('groq'));
  els.testGeminiBtn.addEventListener('click', () => runKeyTest('gemini'));
  els.testGroqBtn.addEventListener('click', () => runKeyTest('groq'));
  els.clearKeysBtn.addEventListener('click', handleClearKeys);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !els.settingsModal.hidden) closeSettings();
  });
}

// ───────────────────────── system vitals ─────────────────────────
function setBar(el, value) {
  if (!el) return;
  el.style.width = `${clamp(Number(value) || 0, 0, 100)}%`;
}
function setBarClass(el, base, value) {
  if (!el) return;
  el.className = `bar-fill ${base}`.trim();
  if (value >= 90) el.classList.add('high');
  else if (value >= 75) el.classList.add('warn');
}

function resetVitals() {
  ['cpuValue', 'ramValue', 'diskValue', 'batteryValue'].forEach(id => {
    if (els[id]) els[id].innerHTML = '--<small>%</small>';
  });
  ['cpuBar', 'ramBar', 'diskBar', 'batteryBar'].forEach(id => setBar(els[id], 0));
  if (els.ramDetail) els.ramDetail.textContent = 'WAITING FOR BRIDGE';
  if (els.diskDetail) els.diskDetail.textContent = 'WAITING FOR BRIDGE';
  if (els.batteryDetail) els.batteryDetail.textContent = 'NO TELEMETRY';
  if (els.hostName) els.hostName.textContent = 'HOST ----';
  if (els.vitalsMode) els.vitalsMode.textContent = 'LOCAL // --';
  state.cpuHistory = new Array(MAX_SPARK_POINTS).fill(0);
  drawSpark();
}

function drawSpark() {
  if (!els.cpuSparkLine || !els.cpuSparkFill) return;
  const values = state.cpuHistory;
  const n = values.length;
  const pts = values.map((v, i) => {
    const x = (i / (n - 1)) * 220;
    const y = 32 - clamp(v, 0, 100) * 0.27;
    return [x, y];
  });
  const line = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  els.cpuSparkLine.setAttribute('d', line);
  els.cpuSparkFill.setAttribute('d', `${line} L220 34 L0 34 Z`);
}

function handleBridgeStats(stats) {
  if (!stats || typeof stats !== 'object') return;
  const cpu = clamp(Number(stats.cpu_percent) || 0, 0, 100);
  const ram = clamp(Number(stats.ram_percent) || 0, 0, 100);
  const disk = clamp(Number(stats.disk_percent) || 0, 0, 100);
  if (els.cpuValue) els.cpuValue.innerHTML = `${Math.round(cpu)}<small>%</small>`;
  setBar(els.cpuBar, cpu); setBarClass(els.cpuBar, '', cpu);
  if (els.ramValue) els.ramValue.innerHTML = `${Math.round(ram)}<small>%</small>`;
  setBar(els.ramBar, ram); setBarClass(els.ramBar, '', ram);
  if (els.diskValue) els.diskValue.innerHTML = `${Math.round(disk)}<small>%</small>`;
  setBar(els.diskBar, disk); setBarClass(els.diskBar, '', disk);
  if (els.ramDetail) {
    const used = Number(stats.ram_used_gb), total = Number(stats.ram_total_gb);
    els.ramDetail.textContent = Number.isFinite(used) && Number.isFinite(total) ? `${round1(used)} / ${round1(total)} GB 사용 중` : 'MEMORY TELEMETRY LIVE';
  }
  if (els.diskDetail) {
    const used = Number(stats.disk_used_gb), total = Number(stats.disk_total_gb);
    els.diskDetail.textContent = Number.isFinite(used) && Number.isFinite(total) ? `${Math.round(used)} / ${Math.round(total)} GB 사용 중` : 'DISK TELEMETRY LIVE';
  }
  const batteryPresent = stats.battery_present !== false && stats.battery_percent !== null && stats.battery_percent !== undefined;
  if (batteryPresent) {
    const bat = clamp(Number(stats.battery_percent) || 0, 0, 100);
    if (els.batteryValue) els.batteryValue.innerHTML = `${Math.round(bat)}<small>%</small>`;
    setBar(els.batteryBar, bat);
    els.batteryBar.className = 'bar-fill';
    if (bat <= 20) els.batteryBar.classList.add('low'); else if (bat <= 40) els.batteryBar.classList.add('warn');
    if (els.batteryDetail) els.batteryDetail.textContent = stats.battery_plugged ? '충전 중 · AC 전원 연결됨' : '배터리 사용 중';
  } else {
    if (els.batteryValue) els.batteryValue.innerHTML = '--<small>%</small>';
    setBar(els.batteryBar, 0);
    if (els.batteryDetail) els.batteryDetail.textContent = '배터리 없음 · AC 전원';
  }
  if (els.hostName) els.hostName.textContent = `HOST ${String(stats.hostname || 'PC').toUpperCase().slice(0, 18)}`;
  if (els.vitalsMode) els.vitalsMode.textContent = `LOCAL // ${stats.platform ? String(stats.platform).toUpperCase().slice(0, 10) : 'LIVE'}`;
  state.cpuHistory.push(cpu);
  if (state.cpuHistory.length > MAX_SPARK_POINTS) state.cpuHistory.shift();
  drawSpark();
}

function handleBridgeStatus({ online, stats }) {
  state.bridgeOnline = !!online;
  els.bridgeRow?.classList.toggle('online', state.bridgeOnline);
  els.bridgeHeaderStatus?.classList.toggle('online', state.bridgeOnline);
  if (els.bridgeHeaderText) els.bridgeHeaderText.textContent = state.bridgeOnline ? 'LOCAL BRIDGE LINKED' : 'WEB ONLY MODE';
  if (els.bridgeStatusText) els.bridgeStatusText.textContent = state.bridgeOnline ? 'LOCAL BRIDGE ONLINE' : 'LOCAL BRIDGE OFFLINE';
  if (els.bridgeSubText) els.bridgeSubText.textContent = state.bridgeOnline
    ? `${stats?.hostname || 'PC'} · 127.0.0.1:8765`
    : 'WEB ONLY MODE · 브리지를 기다리는 중';
  if (els.bridgeConnectBtn) els.bridgeConnectBtn.textContent = state.bridgeOnline ? 'LIVE' : 'RETRY';
  if (state.bridgeOnline) {
    if (stats) handleBridgeStats(stats);
    if (els.batteryValue) els.batteryValue.classList.add('live');
  } else {
    resetVitals();
  }
}

function initBridge() {
  state.bridge = new BridgeClient({ onStatus: handleBridgeStatus, onStats: handleBridgeStats });
  resetVitals();
  state.bridge.start();
  els.bridgeConnectBtn?.addEventListener('click', async () => {
    els.bridgeConnectBtn.disabled = true;
    els.bridgeConnectBtn.textContent = '…';
    const online = await state.bridge.check({ force: true });
    els.bridgeConnectBtn.disabled = false;
    if (online) showToast(`로컬 브리지에 연결되었습니다 · ${state.bridge.lastStats?.hostname || 'PC'}`);
    else showToast('브리지를 찾지 못했습니다. 노트북에서 pc_agent/start_jarvis.bat 또는 JarvisHoloDesk-Bridge.exe를 실행해 주세요.', 'warn', 5000);
  });
}

// ───────────────────────── analysis rendering ─────────────────────────
function badgeForSource(source) {
  if (source === 'demo') return { cls: 'demo', text: 'DEMO SCAN' };
  if (source === 'offline') return { cls: '', text: 'LOCAL SYNTHESIS' };
  if (source === 'gemini' || source === 'groq') return { cls: 'hybrid', text: 'AI SYNTHESIS' };
  return { cls: '', text: 'OPTICAL LIVE' };
}

function renderAnalysis(analysis) {
  if (!els.analysisContent) return;
  const source = badgeForSource(analysis.source);
  const conf = Math.round(clamp(analysis.confidence || 0, 0, 1) * 100);
  const uses = (analysis.uses || []).map((u, i) => `<li><span class="idx">${pad2(i + 1)}</span><span>${esc(u)}</span></li>`).join('');
  const color = /^#[0-9a-f]{6}$/i.test(analysis.color || '') ? analysis.color : '#00e5ff';
  els.analysisContent.innerHTML = `
    <div class="analysis-meta-row">
      <span class="analysis-mode-badge ${source.cls}"><span>●</span>${esc(source.text)}</span>
      <span class="analysis-conf">CONFIDENCE <b>${conf}%</b></span>
    </div>
    <div class="conf-track"><div class="conf-fill" style="width:${conf}%"></div></div>
    <div class="analysis-name-row">
      <h3 class="analysis-name">${esc(analysis.name)}</h3>
      <span class="swatch" title="대표 색상 ${esc(color)}" style="--swatch:${color};--swatch-glow:${color}"></span>
    </div>
    <div class="analysis-en">${esc(analysis.nameEn || analysis.category || 'UNIDENTIFIED OBJECT')}</div>
    <div class="analysis-section">
      <div class="section-label">MATERIAL / STRUCTURE</div>
      <p>${esc(analysis.material)}</p>
      <p class="analysis-desc" style="margin-top:4px">${esc(analysis.structure)}</p>
    </div>
    <div class="analysis-section">
      <div class="section-label">UTILITY IDEAS</div>
      <ul class="uses-list">${uses}</ul>
    </div>
    ${analysis.description ? `<div class="analysis-section"><div class="section-label">SUMMARY</div><p class="analysis-desc">${esc(analysis.description)}</p></div>` : ''}
  `;
  els.analysisContent.hidden = false;
  els.analysisEmpty.hidden = true;
  els.analysisStatus.textContent = 'COMPLETE';
}

function renderSynthesis(synthesis, first, second) {
  if (!els.analysisContent) return;
  const source = badgeForSource(synthesis.source);
  const features = (synthesis.features || []).map(f => `<li>${esc(f)}</li>`).join('');
  const color = /^#[0-9a-f]{6}$/i.test(synthesis.accent || '') ? synthesis.accent : '#8fd8ff';
  els.analysisContent.innerHTML = `
    <div class="analysis-meta-row">
      <span class="analysis-mode-badge ${source.cls}"><span>●</span>${esc(source.text)}</span>
      <span class="analysis-conf">CONCEPT <b>01</b></span>
    </div>
    <div class="formula-chips">
      <span class="chip">${esc(first.name)}</span><span class="times">×</span><span class="chip">${esc(second.name)}</span>
    </div>
    <div class="analysis-name-row">
      <h3 class="analysis-name">${esc(synthesis.productName)}</h3>
      <span class="swatch" title="콘셉트 컬러" style="--swatch:${color};--swatch-glow:${color}"></span>
    </div>
    <div class="analysis-en">SYNTHESIS // NEW PRODUCT CONCEPT</div>
    <div class="tagline">${esc(synthesis.tagline)}</div>
    <div class="analysis-section">
      <div class="section-label">CONCEPT</div>
      <p>${esc(synthesis.concept)}</p>
    </div>
    <div class="analysis-section">
      <div class="section-label">KEY FEATURES</div>
      <ul class="feature-list">${features}</ul>
    </div>
    <div class="analysis-section">
      <div class="section-label">MATERIALS</div>
      <p class="analysis-desc">${esc(synthesis.materials)}</p>
    </div>
    <div class="analysis-section">
      <div class="section-label">HOLOGRAM NOTE</div>
      <p class="analysis-desc">${esc(synthesis.modelNote)}</p>
    </div>
  `;
  els.analysisContent.hidden = false;
  els.analysisEmpty.hidden = true;
  els.analysisStatus.textContent = 'SYNTHESIS';
}

function updateMemorySlots() {
  const map = [
    { el: els.memorySlotA, data: state.scanHistory.length >= 2 ? state.scanHistory[state.scanHistory.length - 2] : (state.scanHistory.length === 1 ? state.scanHistory[0] : null) },
    { el: els.memorySlotB, data: state.scanHistory.length >= 2 ? state.scanHistory[state.scanHistory.length - 1] : null },
  ];
  map.forEach(({ el, data }, idx) => {
    if (!el) return;
    if (!data) {
      el.className = 'memory-slot empty';
      el.innerHTML = `<span class="slot-key">${idx === 0 ? 'A' : 'B'}</span><div><strong>—</strong><small>EMPTY SLOT</small></div>`;
      return;
    }
    el.className = 'memory-slot filled';
    const src = data.source === 'demo' ? 'DEMO SCAN' : 'OPTICAL SCAN';
    el.innerHTML = `<span class="slot-key">${idx === 0 ? 'A' : 'B'}</span><div><strong>${esc(data.name)}</strong><small>${src} · ${Math.round((data.confidence || 0) * 100)}%</small></div>`;
  });
}

function setScanningUI(on, label = 'SCANNING OBJECT') {
  els.stage?.classList.toggle('scanning', !!on);
  if (els.scanStatusText) els.scanStatusText.textContent = label;
  state.holo?.setScanning(!!on);
  if (els.analysisStatus) {
    if (on) els.analysisStatus.textContent = 'ANALYZING';
    else if (state.currentSynthesis) els.analysisStatus.textContent = 'SYNTHESIS';
    else if (state.currentAnalysis) els.analysisStatus.textContent = 'COMPLETE';
    else els.analysisStatus.textContent = 'STANDBY';
  }
}

function handleModelChange(info) {
  els.holoPanel?.classList.add('has-model');
  if (els.modelLabel) {
    els.modelLabel.textContent = info.mode === 'hybrid' ? `${info.label} · HYBRID` : `${info.label} · ${String(info.type || 'OBJECT').toUpperCase()}`;
  }
  if (els.holoHint) els.holoHint.textContent = 'DRAG / PINCH TO ROTATE';
}

function applyScan(analysis, { announce = true } = {}) {
  const copy = { ...analysis, source: analysis.source || 'camera' };
  copy.id = copy.id || `scan-${Date.now()}`;
  copy.scannedAt = copy.scannedAt || new Date().toISOString();

  state.scanHistory.push(copy);
  if (state.scanHistory.length > 2) state.scanHistory.shift();
  state.currentAnalysis = copy;
  state.currentSynthesis = null;

  try { state.holo?.setModel(copy); } catch (err) { console.warn('[JARVIS] hologram update skipped:', err?.message || err); }
  renderAnalysis(copy);
  updateMemorySlots();
  setScanningUI(false);
  setTicker(`${copy.name} 스캔 완료 · ${copy.material} · “이제 합쳐보자”로 두 사물을 결합할 수 있습니다`);

  if (announce) {
    const hint = state.scanHistory.length >= 2 ? ' 이제 "이제 합쳐보자"라고 말하면 두 사물을 합친 콘셉트를 제안합니다.' : '';
    const sourceText = copy.source === 'demo' ? '샘플 장면에서' : '광학 피드에서';
    const text = `Yes, sir. ${sourceText} ${josa(copy.name, '을/를')} 식별했습니다. ${copy.structure} 3D 홀로그램을 띄웠습니다.${hint}`;
    jarvisSay(text);
  }
}

function setBusy(on) {
  state.busy = !!on;
}

// ───────────────────────── scanning ─────────────────────────
function captureVideoFrame() {
  const video = els.cameraVideo;
  if (!video || video.readyState < 2 || !video.videoWidth) throw new AIError('카메라 영상이 아직 준비되지 않았어요. 잠시 뒤 다시 시도해 주세요.');
  const maxW = 960;
  const scale = Math.min(1, maxW / video.videoWidth);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(video.videoWidth * scale));
  c.height = Math.max(1, Math.round(video.videoHeight * scale));
  const ctx = c.getContext('2d');
  ctx.drawImage(video, 0, 0, c.width, c.height);
  const dataUrl = c.toDataURL('image/jpeg', 0.86);
  return { base64: dataUrl.split(',')[1], mime: 'image/jpeg' };
}

async function scanObject() {
  if (state.busy) { jarvisSay('지금 스캔 작업을 처리 중입니다. 잠시만 기다려 주세요.'); return; }
  if (state.camera !== 'live' || !els.cameraVideo || els.cameraVideo.readyState < 2) {
    jarvisSay('광학 피드가 꺼져 있습니다. 중앙의 "웹캠 연결"을 누르거나 "샘플 스캔"으로 먼저 체험해 보세요.');
    showToast('웹캠을 연결하거나 샘플 스캔을 사용해 주세요.', 'warn');
    return;
  }
  if (!state.settings.geminiKey) {
    jarvisSay('사물 스캔에는 Gemini API 키가 필요합니다. 오른쪽 위의 GEMINI 상태 표시를 눌러 무료 키를 입력해 주세요.');
    showToast('사물 스캔에는 Gemini API 키가 필요합니다.', 'warn');
    openSettings('gemini');
    return;
  }

  setBusy(true);
  setScanningUI(true, 'SCANNING OBJECT');
  setTicker('OPTICAL SCAN IN PROGRESS · 프레임을 Gemini Vision으로 분석하는 중…');
  const started = performance.now();
  try {
    const frame = captureVideoFrame();
    const analysis = await geminiVision({ key: state.settings.geminiKey, base64: frame.base64, mime: frame.mime });
    const elapsed = performance.now() - started;
    if (elapsed < 650) await new Promise(r => window.setTimeout(r, 650 - elapsed));
    applyScan({ ...analysis, id: `scan-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, source: 'camera' });
  } catch (err) {
    setScanningUI(false);
    const message = err?.message || '사물을 분석하지 못했어요. 다시 스캔해 주세요.';
    jarvisSay(message);
    showToast(message, 'error', 4500);
    setTicker('OPTICAL SCAN FAILED · 다시 시도해 주세요');
  } finally {
    setBusy(false);
  }
}

async function runDemoScan() {
  if (state.busy) { jarvisSay('지금 스캔 작업을 처리 중입니다. 잠시만 기다려 주세요.'); return; }
  setBusy(true);
  setScanningUI(true, 'SCANNING SIMULATION');
  setTicker('DEMO SCAN · 샘플 장면을 분석하는 중…');
  const sample = DEMO_SAMPLES[state.demoIndex % DEMO_SAMPLES.length];
  state.demoIndex += 1;
  await new Promise(r => window.setTimeout(r, 1050));
  const analysis = {
    ...sample,
    id: `demo-${Date.now()}-${state.demoIndex}`,
    uses: [...sample.uses], keywords: [...sample.keywords], source: 'demo',
    scannedAt: new Date().toISOString(),
  };
  try {
    applyScan(analysis);
  } finally {
    setScanningUI(false);
    setBusy(false);
  }
}

async function combineObjects() {
  if (state.busy) { jarvisSay('지금 작업을 처리 중입니다. 잠시만 기다려 주세요.'); return; }
  if (state.scanHistory.length < 2) {
    const need = 2 - state.scanHistory.length;
    jarvisSay(`합치려면 서로 다른 사물 두 개를 먼저 스캔해야 합니다. ${need}개 더 필요합니다. 카메라 앞에서 "스캔해"라고 말하거나 "샘플 스캔"을 눌러 주세요.`);
    return;
  }
  const first = state.scanHistory[0];
  const second = state.scanHistory[1];
  setBusy(true);
  setScanningUI(true, 'SYNTHESIZING CONCEPT');
  setTicker(`SYNTHESIS · ${first.name} × ${second.name} 결합 콘셉트를 구상하는 중…`);
  const started = performance.now();
  try {
    const synthesis = await synthesize({ geminiKey: state.settings.geminiKey, groqKey: state.settings.groqKey, first, second });
    const elapsed = performance.now() - started;
    if (elapsed < 700) await new Promise(r => window.setTimeout(r, 700 - elapsed));
    state.currentSynthesis = synthesis;
    state.currentAnalysis = null;
    try { state.holo?.setHybrid(synthesis, first, second); } catch (err) { console.warn('[JARVIS] hybrid hologram skipped:', err?.message || err); }
    renderSynthesis(synthesis, first, second);
    setScanningUI(false);
    setTicker(`SYNTHESIS COMPLETE · ${synthesis.productName} — ${synthesis.tagline}`);

    let speech = `Yes, sir. ${josa(first.name, '와/과')} ${josa(second.name, '을/를')} 결합한 "${synthesis.productName}" 콘셉트를 완성했습니다. ${synthesis.tagline}. 상세 내용은 OBJECT ANALYSIS 패널에서 확인하실 수 있습니다.`;
    if (synthesis.source === 'offline') {
      speech = `Yes, sir. ${josa(first.name, '와/과')} ${josa(second.name, '을/를')} 결합한 "${synthesis.productName}" 콘셉트를 내장 조합 엔진으로 구상했습니다. ${synthesis.tagline}. Gemini 키를 연결하면 더 정교한 AI 제안을 받을 수 있습니다.`;
      if (synthesis.aiError) showToast(`AI 연결 실패로 내장 조합 엔진을 사용했습니다 · ${synthesis.aiError}`, 'warn', 5000);
    }
    jarvisSay(speech);
  } catch (err) {
    setScanningUI(false);
    const message = err?.message || '결합 콘셉트를 만들지 못했어요. 다시 시도해 주세요.';
    jarvisSay(message);
    showToast(message, 'error');
  } finally {
    setBusy(false);
  }
}

// ───────────────────────── camera + hand tracking ─────────────────────────
const FALLBACK_NOTE_DEFAULT = '카메라 영상은 이 브라우저 밖으로 나가지 않습니다.';

function setFallbackNote(text) { if (els.cameraNote) els.cameraNote.textContent = text; }

function updateCameraBadge() {
  if (state.camera === 'live') {
    els.stage.classList.add('camera-live');
    els.cameraLabel.textContent = 'OPTICAL FEED // LIVE';
    els.cameraBadge.textContent = '● LIVE';
    els.cameraBadge.classList.add('live');
  } else {
    els.stage.classList.remove('camera-live');
    els.cameraLabel.textContent = 'OPTICAL FEED // SIM';
    els.cameraBadge.classList.remove('live');
    if (state.camera === 'loading') { els.cameraBadge.textContent = 'CONNECTING'; els.feedHint.textContent = 'REQUESTING'; }
    else if (state.camera === 'error') { els.cameraBadge.textContent = 'OFFLINE'; els.feedHint.textContent = 'STANDBY'; }
    else { els.cameraBadge.textContent = 'NO CAMERA'; els.feedHint.textContent = 'STANDBY'; }
  }
}

function updateTrackingUI(mode, detail) {
  if (mode === 'idle' || mode === 'standby') {
    els.handStatusCode.textContent = 'STANDBY';
    els.handStatus.textContent = '손 추적 대기 중';
    els.trackingState.textContent = 'OFFLINE'; els.trackingState.classList.remove('live');
    els.landmarkCount.textContent = '00';
    els.feedFps.textContent = '--';
    els.depthState.textContent = '--';
    els.gestureOrbit.classList.remove('active', 'pinching');
  } else if (mode === 'loading') {
    els.handStatusCode.textContent = 'LOADING';
    els.handStatus.textContent = '손 추적 모듈 준비 중…';
    els.trackingState.textContent = 'LOADING'; els.trackingState.classList.remove('live');
    els.gestureOrbit.classList.remove('active', 'pinching');
  } else if (mode === 'active') {
    els.handStatusCode.textContent = 'TRACKING';
    els.handStatus.textContent = detail || '손을 카메라에 보여주세요';
    els.trackingState.textContent = 'ACTIVE'; els.trackingState.classList.add('live');
    els.gestureOrbit.classList.add('active'); els.gestureOrbit.classList.remove('pinching');
    els.feedHint.textContent = 'HAND TRACK';
  } else if (mode === 'error') {
    els.handStatusCode.textContent = 'ERROR';
    els.handStatus.textContent = detail || '손 추적을 사용할 수 없습니다';
    els.trackingState.textContent = 'ERROR'; els.trackingState.classList.remove('live');
    els.gestureOrbit.classList.remove('active', 'pinching');
    els.feedHint.textContent = 'MOUSE MODE';
  }
}

async function startCamera({ auto = false } = {}) {
  if (state.camera === 'live' || state.camera === 'loading') return;
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    state.camera = 'error'; updateCameraBadge();
    setFallbackNote('이 브라우저에서는 웹캠을 사용할 수 없습니다. Chrome 또는 Edge에서 HTTPS 주소로 열어 주세요.');
    if (!auto) showToast('이 브라우저에서는 웹캠을 사용할 수 없습니다.', 'warn');
    updateTrackingUI('idle');
    return;
  }
  state.camera = 'loading';
  updateCameraBadge();
  els.cameraConnectBtn.disabled = true;
  els.cameraConnectBtn.innerHTML = '<span class="btn-led"></span> 연결 중…';
  setFallbackNote('카메라 권한 요청 중… 브라우저 상단의 허용을 눌러 주세요.');
  updateTrackingUI('loading');

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
      audio: false,
    });
    state.stream = stream;
    els.cameraVideo.srcObject = stream;
    try { await els.cameraVideo.play(); } catch { /* autoplay muted video usually resolves */ }
    state.camera = 'live';
    updateCameraBadge();
    els.cameraConnectBtn.disabled = false;
    els.cameraConnectBtn.innerHTML = '<span class="btn-led"></span> 웹캠 연결';
    setFallbackNote(FALLBACK_NOTE_DEFAULT);
    const vw = els.cameraVideo.videoWidth || 1280, vh = els.cameraVideo.videoHeight || 720;
    if (els.feedCode) els.feedCode.textContent = `CAM 01 · ${vw}×${vh}`;
    updateTrackingUI('active', '손을 카메라에 보여주세요');
    setupHandTracker(stream);
    addMessage('system', `광학 피드 연결됨 · ${vw}×${vh} · 손 추적 모듈 초기화`);
    setTicker('OPTICAL FEED LIVE · 엄지와 검지를 핀치해 홀로그램 패널과 3D 모델을 조작하세요');
  } catch (err) {
    state.camera = 'error';
    updateCameraBadge();
    updateTrackingUI('idle');
    els.cameraConnectBtn.disabled = false;
    els.cameraConnectBtn.innerHTML = '<span class="btn-led"></span> 웹캠 연결';
    let message;
    if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError' || err?.name === 'SecurityError') {
      message = '카메라 권한이 거부되었습니다. 주소창의 카메라 아이콘에서 허용한 뒤 다시 눌러 주세요.';
    } else if (err?.name === 'NotFoundError' || err?.name === 'DevicesNotFoundError' || err?.name === 'OverconstrainedError') {
      message = '연결된 웹캠을 찾지 못했습니다. 카메라를 연결한 뒤 다시 시도해 주세요.';
    } else if (err?.name === 'NotReadableError' || err?.name === 'TrackStartError') {
      message = '다른 앱이 카메라를 사용 중입니다. 통화·캡처 앱을 닫고 다시 시도해 주세요.';
    } else {
      message = '카메라를 시작하지 못했습니다. 잠시 뒤 다시 시도해 주세요.';
    }
    setFallbackNote(message);
    if (!auto) { showToast(message, 'warn', 4500); addMessage('system', message); }
    state.camera = 'standby';
    updateCameraBadge();
  }
}

function setupHandTracker(stream) {
  if (state.tracker) { try { state.tracker.stop(); } catch { /* ignore */ } }
  const hasVideoTrack = stream.getVideoTracks().length > 0;
  if (!hasVideoTrack) return;
  const tracker = new HandTracker({
    video: els.cameraVideo,
    canvas: els.handCanvas,
    onUpdate: handleHandUpdate,
    onFps: (fps) => {
      if (els.feedFps) els.feedFps.textContent = pad2(clamp(fps, 0, 99));
      if (els.depthState) els.depthState.textContent = fps > 0 ? 'LOCKED' : '--';
    },
    onStatus: (mode, detail) => {
      if (!state.tracker || state.tracker !== tracker) return;
      if (mode === 'active') updateTrackingUI('active', '손을 카메라에 보여주세요');
      else if (mode === 'error') {
        updateTrackingUI('error', '손 추적 오류 · 마우스로 조작하세요');
        showToast('손 추적 중 오류가 발생했습니다. 마우스로 계속 조작할 수 있습니다.', 'warn');
      } else if (mode === 'loading') updateTrackingUI('loading');
      else if (mode === 'idle') updateTrackingUI('idle');
    },
  });
  state.tracker = tracker;
  updateTrackingUI('loading');
  tracker.start().then(() => {
    if (state.tracker === tracker && state.camera === 'live') updateTrackingUI('active', '손을 카메라에 보여주세요');
  }).catch((err) => {
    if (state.tracker !== tracker) return;
    updateTrackingUI('error', '손 추적 모듈을 불러오지 못했습니다 · 마우스로 조작하세요');
    showToast('손 추적 모듈을 불러오지 못했습니다. 카메라 영상은 그대로 사용할 수 있고, 마우스로 조작할 수 있습니다.', 'warn', 5000);
    addMessage('system', 'MediaPipe Hands 로드 실패 · 마우스/패널 드래그 모드로 전환');
  });
}

async function stopCamera({ auto = false } = {}) {
  if (state.tracker) {
    try { await state.tracker.stop(); } catch { /* ignore */ }
    state.tracker = null;
  }
  if (state.stream) {
    state.stream.getTracks().forEach(t => { try { t.stop(); } catch { /* ignore */ } });
    state.stream = null;
  }
  if (els.cameraVideo) els.cameraVideo.srcObject = null;
  state.camera = 'standby';
  els.stage.classList.remove('camera-live');
  if (els.handCanvas) {
    const ctx = els.handCanvas.getContext('2d');
    ctx?.clearRect(0, 0, els.handCanvas.width, els.handCanvas.height);
  }
  updateCameraBadge();
  if (els.cameraConnectBtn) {
    els.cameraConnectBtn.disabled = false;
    els.cameraConnectBtn.innerHTML = '<span class="btn-led"></span> 웹캠 연결';
  }
  setFallbackNote(FALLBACK_NOTE_DEFAULT);
  if (els.feedCode) els.feedCode.textContent = 'CAM 01 · 1280×720';
  els.handCanvas?.getContext('2d')?.clearRect(0, 0, els.handCanvas.width, els.handCanvas.height);
  updateTrackingUI('idle');
  releasePinch();
  if (els.pinchCursor) els.pinchCursor.classList.remove('visible', 'pinching');
  if (!auto) {
    addMessage('system', '광학 피드 연결 해제 · 마우스 모드로 전환');
    setTicker('WEB ONLY MODE · 광학 피드가 꺼졌습니다. 필요할 때 다시 연결하세요');
  }
}

// ───────────────────────── pinch gestures & dragging ─────────────────────────
function panelOffset(panel) {
  if (!state.offsets.has(panel)) state.offsets.set(panel, { x: 0, y: 0 });
  return state.offsets.get(panel);
}
function setPanelOffset(panel, x, y) {
  const off = panelOffset(panel);
  off.x = x; off.y = y;
  panel.style.translate = `${Math.round(x)}px ${Math.round(y)}px`;
  panel.classList.toggle('moved', Math.abs(x) > 0.5 || Math.abs(y) > 0.5);
}
function resetPanelOffset(panel) {
  if (!panel) return;
  state.offsets.set(panel, { x: 0, y: 0 });
  panel.style.translate = '0px 0px';
  panel.classList.remove('moved', 'hover-target', 'dragging-soon');
}
function resetAllLayout() {
  document.querySelectorAll('[data-draggable]').forEach(resetPanelOffset);
  state.holo?.resetView();
  releasePinch();
  showToast('패널 위치와 3D 시점을 초기화했습니다.');
}

function releasePinch() {
  const g = state.pinch;
  if (g.target) {
    g.target.classList.remove('dragging-soon');
  }
  els.holoPanel?.classList.remove('rotating');
  els.holoCanvasWrap?.classList.remove('rotating');
  g.mode = null; g.target = null; g.pinching = false;
  els.pinchIndicator?.classList.remove('hot');
}

function handleHandUpdate(data) {
  const g = state.pinch;
  g.present = !!data.present;
  if (els.pinchCursor) {
    if (data.present && data.x != null) {
      els.pinchCursor.classList.add('visible');
      els.pinchCursor.style.left = `${Math.round(data.x)}px`;
      els.pinchCursor.style.top = `${Math.round(data.y)}px`;
    } else {
      els.pinchCursor.classList.remove('visible');
    }
    els.pinchCursor.classList.toggle('pinching', !!data.pinching);
  }
  if (data.landmarks) els.landmarkCount.textContent = pad2(data.landmarks.length);
  if (els.handStatusCode && state.camera === 'live') els.handStatusCode.textContent = data.present ? (data.pinching ? 'PINCH' : 'TRACKING') : 'SEARCHING';
  if (els.handStatus) {
    if (!state.camera || state.camera !== 'live') els.handStatus.textContent = '손 추적 대기 중';
    else if (!data.present) els.handStatus.textContent = '손을 카메라에 보여주세요';
    else if (data.pinching) els.handStatus.textContent = '핀치 감지 — 조작 중';
    else els.handStatus.textContent = '손 추적 중 — 엄지와 검지를 모아보세요';
  }
  if (els.gestureOrbit) els.gestureOrbit.classList.toggle('pinching', !!data.pinching);
  if (els.pinchIndicator) els.pinchIndicator.textContent = data.present ? `PINCH ${data.pinching ? 'ON' : 'READY'}` : 'PINCH —';

  if (!data.present) {
    if (g.pinching || g.mode) releasePinch();
    highlightHover(null);
    return;
  }

  if (data.pinching && !g.pinching) {
    // pinch down: pick a target under the cursor
    const el = document.elementFromPoint(data.x, data.y);
    const canvasWrap = el?.closest('#holoCanvasWrap');
    const handle = el?.closest('.panel-drag-handle');
    const draggable = el?.closest('[data-draggable]');
    g.pinching = true;
    g.startX = data.x; g.startY = data.y; g.lastX = data.x; g.lastY = data.y;
    if (canvasWrap && state.holo) {
      g.mode = 'rotate'; g.target = null;
      els.holoPanel?.classList.add('rotating');
      if (els.gestureTarget) els.gestureTarget.textContent = 'TARGET 3D VIEW';
    } else if (handle && draggable) {
      g.mode = 'panel'; g.target = draggable;
      const off = panelOffset(draggable);
      g.offX = off.x; g.offY = off.y;
      draggable.classList.add('dragging-soon');
      if (els.gestureTarget) els.gestureTarget.textContent = `TARGET ${draggable.dataset.draggable === 'holo' ? 'HOLO PANEL' : 'ANALYSIS PANEL'}`;
    } else if (draggable) {
      g.mode = 'panel'; g.target = draggable;
      const off = panelOffset(draggable);
      g.offX = off.x; g.offY = off.y;
      draggable.classList.add('dragging-soon');
      if (els.gestureTarget) els.gestureTarget.textContent = `TARGET ${draggable.dataset.draggable === 'holo' ? 'HOLO PANEL' : 'ANALYSIS PANEL'}`;
    } else {
      g.mode = null; g.target = null;
      if (els.gestureTarget) els.gestureTarget.textContent = 'TARGET —';
    }
    els.pinchIndicator?.classList.add('hot');
    highlightHover(null);
  } else if (data.pinching && g.pinching) {
    const dx = data.x - g.lastX;
    const dy = data.y - g.lastY;
    if (g.mode === 'rotate' && state.holo) {
      state.holo.rotateBy(dx, dy, 0.011);
      if (els.holoHint) els.holoHint.textContent = 'ROTATING · PINCH';
      if (els.gestureTarget) els.gestureTarget.textContent = 'TARGET 3D VIEW';
    } else if (g.mode === 'panel' && g.target) {
      setPanelOffset(g.target, g.offX + (data.x - g.startX), g.offY + (data.y - g.startY));
      if (els.gestureTarget) els.gestureTarget.textContent = g.target.dataset.draggable === 'holo' ? 'TARGET HOLO PANEL' : 'TARGET ANALYSIS PANEL';
    }
    g.lastX = data.x; g.lastY = data.y;
  } else {
    highlightHover(data.x, data.y);
  }

  if (data.pinchEnded && !data.pinching) {
    releasePinch();
    if (els.holoHint) els.holoHint.textContent = state.holo?.hasModel ? 'DRAG / PINCH TO ROTATE' : 'DRAG TO ROTATE';
    if (els.gestureTarget) els.gestureTarget.textContent = 'TARGET —';
  }
}

function highlightHover(x, y) {
  const prev = state.pinch.hover;
  if (prev) prev.classList.remove('hover-target');
  state.pinch.hover = null;
  if (x == null || y == null) return;
  const el = document.elementFromPoint(x, y);
  const target = el?.closest('#holoCanvasWrap') ? els.holoPanel : el?.closest('[data-draggable]');
  if (target) {
    target.classList.add('hover-target');
    state.pinch.hover = target;
    if (els.gestureTarget) els.gestureTarget.textContent = target === els.holoPanel ? 'TARGET HOLO PANEL' : 'TARGET ANALYSIS PANEL';
  } else if (els.gestureTarget) {
    els.gestureTarget.textContent = 'TARGET —';
  }
}

function initPanelDragging() {
  document.querySelectorAll('[data-draggable]').forEach(panel => {
    const handle = panel.querySelector('[data-drag-handle]');
    if (!handle) return;
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (e.target.closest('button')) return;
      e.preventDefault();
      const startX = e.clientX, startY = e.clientY;
      const off = panelOffset(panel);
      const ox = off.x, oy = off.y;
      panel.classList.add('dragging-soon');
      handle.setPointerCapture?.(e.pointerId);
      const move = (ev) => {
        if (ev.pointerId !== e.pointerId) return;
        setPanelOffset(panel, ox + (ev.clientX - startX), oy + (ev.clientY - startY));
      };
      const end = (ev) => {
        if (ev && ev.pointerId !== e.pointerId) return;
        panel.classList.remove('dragging-soon');
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', end);
        handle.removeEventListener('pointercancel', end);
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', end);
      handle.addEventListener('pointercancel', end);
    });
    handle.addEventListener('dblclick', (e) => {
      if (e.target.closest('button')) return;
      resetPanelOffset(panel);
    });
  });

  // 3D canvas mouse/touch drag rotate
  const canvas = els.holoCanvas;
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    canvas.setPointerCapture?.(e.pointerId);
    els.holoPanel.classList.add('rotating');
    if (els.holoHint) els.holoHint.textContent = 'ROTATING · DRAG';
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY;
    state.holo?.rotateBy(dx, dy, 0.0085);
  });
  const stopRotate = (e) => {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    drag = null;
    els.holoPanel.classList.remove('rotating');
    if (els.holoHint) els.holoHint.textContent = state.holo?.hasModel ? 'DRAG / PINCH TO ROTATE' : 'DRAG TO ROTATE';
  };
  canvas.addEventListener('pointerup', stopRotate);
  canvas.addEventListener('pointercancel', stopRotate);
  canvas.addEventListener('lostpointercapture', stopRotate);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    state.holo?.zoomBy(e.deltaY * 0.0022);
  }, { passive: false });
  canvas.addEventListener('dblclick', () => state.holo?.resetView());

  els.holoResetBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    state.holo?.resetView();
    showToast('3D 시점을 초기화했습니다.');
  });
  els.layoutResetBtn?.addEventListener('click', resetAllLayout);
}

// ───────────────────────── local conversational fallbacks ─────────────────────────
function localAnswer(text) {
  const t = text.trim();
  if (!t) return 'Yes, sir. 듣고 있습니다.';
  if (/^(안녕|하이|헬로|hello|hi|반가워|좋은\s*(아침|저녁|밤)|굿\s*모닝)/i.test(t)) {
    return '안녕하십니까, 선생님. J.A.R.V.I.S.가 대기 중입니다. 오늘은 무엇을 도와드릴까요?';
  }
  if (/^(고마워|고맙|감사|thank)/i.test(t)) return '언제든지, 선생님. 필요하실 때 불러 주십시오.';
  if (/(몇\s*시|시간.*알려|현재\s*시간|지금\s*시간)/.test(t)) {
    const kp = kstParts(new Date());
    const time = kp ? `${kp.time.hour}시 ${kp.time.minute}분` : new Date().toLocaleTimeString('ko-KR');
    return `지금은 한국 시간으로 ${time}입니다, 선생님.`;
  }
  if (/(무슨\s*요일|오늘\s*날짜|무슨\s*날짜|며칠이야|며칠이지)/.test(t)) {
    const kp = kstParts(new Date());
    if (kp) {
      const week = { Mon: '월요일', Tue: '화요일', Wed: '수요일', Thu: '목요일', Fri: '금요일', Sat: '토요일', Sun: '일요일' }[kp.date.weekday] || '';
      return `오늘은 ${kp.date.year}년 ${Number(kp.date.month)}월 ${Number(kp.date.day)}일 ${week}입니다, 선생님.`;
    }
    return `오늘은 ${new Date().toLocaleDateString('ko-KR')}입니다, 선생님.`;
  }
  if (/(누구(야|세요|십니까|니)|정체|이름이\s*뭐|네\s*이름)/.test(t)) {
    return '저는 J.A.R.V.I.S., 배준우 선생님의 홀로데스크를 운용하는 인공지능 비서입니다.';
  }
  return null;
}

const CAPABILITY_HELP = '이 홀로데스크에서 할 수 있는 일입니다. 첫째, "스캔해"라고 말하거나 샘플 스캔을 누르면 사물을 분석하고 3D 홀로그램을 띄웁니다. 둘째, 사물 두 개를 스캔한 뒤 "이제 합쳐보자"라고 하면 새로운 제품 콘셉트를 제안합니다. 셋째, "블렌더 열어줘", "크롬 열어줘", "유튜브 열어줘", "메모장 열어줘"처럼 말하면 PC 브리지를 통해 실행합니다. 넷째, 웹캠을 켜고 엄지와 검지를 핀치하면 패널을 옮기거나 3D 모델을 회전할 수 있고, 마우스 드래그도 됩니다. 오른쪽 위 GEMINI와 GROQ에서 무료 API 키를 넣으면 자유로운 대화도 가능합니다.';

// ───────────────────────── commands ─────────────────────────
function stripWake(text) {
  return String(text || '').trim().replace(/^(?:(?:hey|ok|okay)\s*,?\s*jarvis|헤이\s*,?\s*자비스|자비스야|자비스)[\s,.:!?~\-]*/i, '').trim();
}

function detectOpenTarget(text) {
  if (!/(열어|열기|실행|켜줘|켜|띄워|시작|open|launch|run)/i.test(text)) return null;
  const candidates = [
    ['youtube', /유튜브|youtube/i],
    ['blender', /블렌더|blender/i],
    ['chrome', /크롬|chrome/i],
    ['notepad', /메모장|notepad/i],
    ['calculator', /계산기|calculator/i],
    ['explorer', /탐색기|파일\s*관리자|explorer/i],
    ['github', /깃허브|github/i],
    ['google', /구글|google/i],
  ];
  let best = null;
  for (const [target, rx] of candidates) {
    const m = rx.exec(text);
    if (m && (!best || m.index < best.index)) best = { target, index: m.index };
  }
  return best ? best.target : null;
}

async function openBridgeTarget(target) {
  const info = BRIDGE_TARGETS[target];
  if (!info) return;
  try {
    const res = await state.bridge.open(target);
    jarvisSay(`Yes, sir. ${res.label} 실행을 시작합니다.`);
    addMessage('system', `PC BRIDGE · open ${target} · ${res.detail}`);
    setTicker(`LOCAL BRIDGE · ${res.label} 실행 요청 완료`);
  } catch (err) {
    const message = err?.message || '로컬 브리지 실행에 실패했습니다.';
    jarvisSay(message);
    showToast(message, 'warn', 4800);
    addMessage('system', 'PC BRIDGE · WEB ONLY MODE · 실행 요청을 보낼 로컬 브리지가 없습니다');
  }
}

async function chatWithAI(text) {
  if (state.chatBusy) {
    jarvisSay('이전 질문에 답변을 준비하고 있습니다. 잠시만 기다려 주세요.');
    return;
  }
  const local = localAnswer(text);
  if (local) {
    jarvisSay(local);
    return;
  }
  if (!state.settings.geminiKey && !state.settings.groqKey) {
    const msg = 'AI 대화 키가 아직 설정되지 않았습니다. 오른쪽 위 GEMINI 또는 GROQ를 눌러 무료 키를 입력하시면 자유로운 대화가 가능합니다. 지금도 "스캔해", "샘플 스캔", "이제 합쳐보자", "블렌더 열어줘" 명령은 사용할 수 있습니다.';
    jarvisSay(msg);
    return;
  }
  state.chatBusy = true;
  state.chatHistory.push({ role: 'user', content: text });
  if (state.chatHistory.length > 16) state.chatHistory = state.chatHistory.slice(-16);
  const typing = addMessage('jarvis', '', { typing: true });
  setTicker('NEURAL LINK · J.A.R.V.I.S.가 응답을 생성하는 중…');
  try {
    const reply = await chatWithFallback({
      geminiKey: state.settings.geminiKey,
      groqKey: state.settings.groqKey,
      messages: state.chatHistory,
    });
    const clean = String(reply || '').replace(/^```[\s\S]*?```$/g, '').replace(/\s+/g, ' ').trim();
    if (typing) { typing.row.classList.remove('typing'); typing.content.textContent = clean || '응답을 생성했지만 내용이 비어 있습니다.'; }
    state.chatHistory.push({ role: 'assistant', content: clean });
    if (state.chatHistory.length > 16) state.chatHistory = state.chatHistory.slice(-16);
    if (clean) speakText(clean);
    els.transcript.scrollTop = els.transcript.scrollHeight;
  } catch (err) {
    const message = err?.message || 'AI 응답을 받지 못했어요. 잠시 뒤 다시 시도해 주세요.';
    if (typing) { typing.row.classList.remove('typing'); typing.content.textContent = message; }
    speakText(message);
    state.chatHistory.pop(); // remove failed user turn
    showToast(message, 'error', 4500);
  } finally {
    state.chatBusy = false;
  }
}

async function handleCommand(rawText) {
  const cleaned = stripWake(rawText);
  if (!cleaned) {
    jarvisSay('Yes, sir. 듣고 있습니다.');
    return;
  }
  addMessage('user', cleaned);
  const lower = cleaned.toLowerCase().replace(/\s+/g, ' ').trim();
  const compact = lower.replace(/[.,!?~]+$/g, '').trim();

  // 1) scan intent
  if (
    compact === '스캔' || compact === 'scan' ||
    /^(?:(?:이제|지금|다시)\s*)?(스캔해|스캔해줘|스캔해\s*주세요|다시\s*스캔|다시\s*스캔해|사물\s*스캔|사물\s*스캔해|사물\s*분석|사물\s*분석해|분석해|분석해줘|이거\s*뭐야|이게\s*뭐야|이거\s*분석해|이거\s*분석해줘|scan\s+(?:this|it|object)|scan\s+now)(\s|$)/i.test(compact)
  ) {
    await scanObject();
    return;
  }

  // 2) synthesis intent
  if (/(합쳐|합치|합성|결합|조합|섞어|combine|merge|synthesi[sz]e)/i.test(compact)) {
    await combineObjects();
    return;
  }

  // 3) help intent
  if (/^(도움말|help|뭐\s*할\s*수|무엇을\s*할\s*수|기능.*알려|사용법|어떻게\s*써|어떻게\s*사용)/i.test(compact)) {
    jarvisSay(CAPABILITY_HELP);
    return;
  }

  // 4) layout reset
  if (/(패널|화면|위치).*(초기화|리셋|정리)|^리셋$|^초기화$/.test(compact)) {
    resetAllLayout();
    jarvisSay('패널 위치와 3D 시점을 초기 상태로 되돌렸습니다.');
    return;
  }

  // 5) camera on/off
  if (/(카메라|웹캠|cam).*(켜|시작|연결)|^(카메라|웹캠)\s*(켜줘|켜|시작해)?$/.test(compact)) {
    jarvisSay('광학 피드를 연결합니다. 브라우저가 카메라 권한을 요청하면 허용해 주세요.');
    await startCamera();
    return;
  }
  if (/(카메라|웹캠|cam).*(꺼|중지|종료|해제)|^(카메라|웹캠)\s*(꺼줘|꺼|꺼|off)$/.test(compact)) {
    await stopCamera();
    jarvisSay('광학 피드 연결을 종료했습니다.');
    return;
  }

  // 6) allow-listed PC actions
  const target = detectOpenTarget(lower);
  if (target) {
    await openBridgeTarget(target);
    return;
  }
  if (/(블렌더|크롬|유튜브|메모장|계산기|파일\s*탐색기|깃허브)/.test(compact) && /(열|실행|켜|띄워)/.test(compact)) {
    jarvisSay('지원하는 실행 명령을 찾지 못했습니다. "블렌더 열어줘", "크롬 열어줘", "유튜브 열어줘", "메모장 열어줘"처럼 말씀해 주세요.');
    return;
  }

  // 7) scan-state quick questions handled locally
  if (/최근.*(스캔|사물)|뭐.*스캔|스캔.*뭐|기억.*사물/.test(compact)) {
    if (!state.scanHistory.length) { jarvisSay('아직 스캔한 사물이 없습니다. 사물을 비추고 "스캔해"라고 말씀해 주세요.'); return; }
    const names = state.scanHistory.map(a => a.name).join(', ');
    jarvisSay(`최근 스캔한 사물은 ${names}입니다.`);
    return;
  }

  // 8) general AI conversation (with local fallbacks)
  await chatWithAI(cleaned);
}

function initCommandInput() {
  els.commandForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = els.commandInput.value.trim();
    if (!text) { els.commandInput.focus(); return; }
    els.commandInput.value = '';
    handleCommand(text);
  });
  document.querySelectorAll('[data-command]').forEach(btn => {
    btn.addEventListener('click', () => handleCommand(btn.dataset.command));
  });
  els.emptyScanBtn?.addEventListener('click', () => handleCommand('스캔해'));
  els.emptyDemoBtn?.addEventListener('click', () => runDemoScan());
  els.demoScanBtn?.addEventListener('click', () => runDemoScan());
  els.cameraConnectBtn?.addEventListener('click', () => startCamera());
  els.cameraDisconnectBtn?.addEventListener('click', () => stopCamera());
  els.ttsBtn?.addEventListener('click', () => {
    state.settings.voice = !state.settings.voice;
    state.tts?.setEnabled(state.settings.voice);
    persistSettings();
    updateKeyStatus();
    if (!state.settings.voice) updateWave(false);
    showToast(state.settings.voice ? '음성 출력을 켰습니다.' : '음성 출력을 껐습니다.');
  });
}

function initVoice() {
  state.tts = new TtsController({
    onState: (st) => {
      if (st === 'speaking') {
        if (els.speakIndicator) { els.speakIndicator.classList.add('speaking'); els.speakIndicator.textContent = 'SPEAKING…'; }
        els.voiceBars?.classList.add('active');
      } else {
        if (els.speakIndicator) { els.speakIndicator.classList.remove('speaking'); els.speakIndicator.textContent = !state.settings.voice ? 'TTS OFF' : state.listening ? 'LISTENING…' : 'TTS READY'; }
        if (!state.listening) els.voiceBars?.classList.remove('active');
      }
    },
    onStart: () => {
      if (state.listening && state.voice) state.voice.suppress(true);
    },
    onEnd: () => {
      if (state.listening && state.voice) state.voice.suppress(false);
      if (!state.listening) els.voiceBars?.classList.remove('active');
    },
  });
  state.tts.setEnabled(state.settings.voice);

  state.voice = new VoiceListener({
    onFinal: (cleaned, hadWake) => {
      const prevInterim = lastUserInterim;
      lastUserInterim = '';
      if (document.activeElement !== els.commandInput && prevInterim && els.commandInput.value === prevInterim) els.commandInput.value = '';
      if (!cleaned) {
        if (hadWake) jarvisSay('Yes, sir. 듣고 있습니다.');
        return;
      }
      handleCommand(cleaned);
    },
    onInterim: (text) => {
      lastUserInterim = text;
      if (document.activeElement !== els.commandInput) els.commandInput.value = text;
    },
    onState: (st) => {
      const on = st === 'listening' || st === 'paused';
      state.listening = st === 'listening' || st === 'paused';
      els.micBtn.classList.toggle('listening', on);
      els.micBtn.setAttribute('aria-pressed', String(state.listening));
      if (els.micBtn) els.micBtn.title = state.listening ? '음성 듣는 중 — 끄려면 클릭' : '음성 듣기 시작/중지';
      if (st === 'listening') {
        els.commandInput.placeholder = '듣는 중… “자비스, 스캔해” 또는 하고 싶은 말을 하세요';
        if (!state.tts.speaking) updateWave(true);
      } else if (st === 'paused') {
        els.commandInput.placeholder = '자비스가 말하는 중…';
      } else {
        els.commandInput.placeholder = '자비스에게 말하세요 — “스캔해”, “이제 합쳐보자”, “블렌더 열어줘”';
        if (els.commandInput.value === lastUserInterim) els.commandInput.value = '';
        lastUserInterim = '';
        els.voiceBars?.classList.remove('active');
        if (els.speakIndicator) els.speakIndicator.textContent = !state.settings.voice ? 'TTS OFF' : 'TTS READY';
      }
    },
    onError: (code) => {
      if (code === 'network') { showToast(speechErrorMessage(code), 'warn'); return; }
      state.listening = false;
      els.micBtn.classList.remove('listening');
      els.micBtn.setAttribute('aria-pressed', 'false');
      els.voiceBars?.classList.remove('active');
      const message = speechErrorMessage(code);
      showToast(message, 'warn', 5000);
      addMessage('system', message);
    },
  });
  if (!state.voice.supported) {
    els.micBtn.title = '이 브라우저는 음성 인식을 지원하지 않습니다. 텍스트 입력을 사용하세요.';
  }
  els.micBtn.addEventListener('click', () => {
    if (state.listening) {
      state.voice.stop();
      return;
    }
    if (!state.voice.supported) {
      const message = speechErrorMessage('unsupported');
      showToast(message, 'warn', 4500);
      addMessage('system', message);
      return;
    }
    // stop Jarvis mid-sentence so the mic starts clean
    if (state.tts.speaking) state.tts.cancel();
    state.voice.start();
  });
}

// ───────────────────────── boot ─────────────────────────
function cacheElements() {
  [
    'toast', 'transcript', 'commandForm', 'commandInput', 'sendBtn', 'micBtn', 'ttsBtn', 'speakIndicator', 'voiceBars',
    'clockTime', 'clockDate', 'tickerClock', 'tickerText', 'onlinePill', 'onlinePillText',
    'bridgeHeaderStatus', 'bridgeHeaderText', 'keyStatusGemini', 'keyStatusGroq', 'settingsBtn', 'layoutResetBtn',
    'cpuValue', 'cpuBar', 'cpuSparkLine', 'cpuSparkFill', 'ramValue', 'ramBar', 'ramDetail',
    'diskValue', 'diskBar', 'diskDetail', 'batteryValue', 'batteryBar', 'batteryDetail',
    'hostName', 'vitalsMode', 'bridgeRow', 'bridgeStatusDot', 'bridgeStatusText', 'bridgeSubText', 'bridgeConnectBtn',
    'handStatus', 'handStatusCode', 'pinchIndicator', 'gestureTarget', 'gestureOrbit', 'trackingState', 'landmarkCount', 'feedFps', 'depthState',
    'stage', 'cameraVideo', 'handCanvas', 'cameraFallback', 'cameraLabel', 'cameraBadge', 'feedHint', 'feedCode', 'cameraNote',
    'cameraConnectBtn', 'cameraDisconnectBtn', 'demoScanBtn', 'scanStatus', 'scanStatusText', 'pinchCursor', 'scanSweep',
    'holoPanel', 'holoCanvas', 'holoCanvasWrap', 'holoEmpty', 'holoResetBtn', 'modelLabel', 'holoHint',
    'analysisPanel', 'analysisEmpty', 'analysisContent', 'analysisStatus', 'emptyScanBtn', 'emptyDemoBtn',
    'memorySlotA', 'memorySlotB', 'settingsModal', 'settingsClose', 'settingsCancelBtn', 'saveSettingsBtn', 'clearKeysBtn',
    'geminiKeyInput', 'groqKeyInput', 'toggleGemini', 'toggleGroq', 'testGeminiBtn', 'testGroqBtn',
    'testResultGemini', 'testResultGroq', 'voiceToggle',
  ].forEach(id => { els[id] = $(id); });
}

function initHolo() {
  try {
    state.holo = new HoloViewer(els.holoCanvas, { onModelChange: handleModelChange });
    updateHoloEmpty();
  } catch (err) {
    console.warn('[JARVIS] WebGL init failed:', err?.message || err);
    state.holo = null;
    if (els.holoEmpty) {
      els.holoEmpty.innerHTML = '<strong>WEBGL UNAVAILABLE</strong><small>이 브라우저에서는 3D 홀로그램을 표시할 수 없습니다</small>';
    }
    addMessage('system', 'WebGL을 사용할 수 없어 3D 뷰어를 시작하지 못했습니다. 나머지 기능은 정상 동작합니다.');
  }
}

function updateHoloEmpty() {
  if (!els.holoEmpty) return;
  els.holoEmpty.innerHTML = '<div class="holo-empty-orbit"><span></span><span></span><span></span></div><strong>NO PROJECTION</strong><small>사물을 스캔하면 3D 와이어프레임이 나타납니다</small>';
}

async function maybeAutoStartCamera() {
  try {
    if (!navigator.permissions || !navigator.mediaDevices) return;
    const status = await navigator.permissions.query({ name: 'camera' });
    if (status.state === 'granted') startCamera({ auto: true });
  } catch { /* permissions API is optional */ }
}

function boot() {
  cacheElements();
  loadSettings();
  initClock();
  initSettings();
  initHolo();
  initBridge();
  initPanelDragging();
  initCommandInput();
  initVoice();
  updateKeyStatus();
  updateCameraBadge();
  updateTrackingUI('idle');
  updateMemorySlots();
  resetVitals();

  addMessage('jarvis', 'Yes, sir. J.A.R.V.I.S. 홀로데스크가 온라인입니다. 사물을 비추고 "스캔해"라고 말하거나, 아래에 명령을 입력해 주세요.');
  addMessage('system', 'SYSTEM READY · WEB ONLY MODE에서도 스캔·홀로그램·음성·대화가 동작합니다 · 키는 우측 상단 GEMINI / GROQ에서 설정');
  setTicker('J.A.R.V.I.S. HOLODESK ONLINE · “스캔해”로 사물을 분석하고 “이제 합쳐보자”로 새 아이디어를 만드세요');

  maybeAutoStartCamera();

  // expose a small read-only debug surface for verification (no secrets)
  window.__jarvis = {
    getState: () => ({
      camera: state.camera, bridgeOnline: state.bridgeOnline, busy: state.busy, scans: state.scanHistory.length,
      current: state.currentAnalysis?.name || null, synthesis: state.currentSynthesis?.productName || null,
      holoModel: !!state.holo?.hasModel, holoType: state.holo?.currentType || null,
      holoRotY: state.holo ? Number(state.holo.targetRotY.toFixed(3)) : 0,
      holoRotX: state.holo ? Number(state.holo.targetRotX.toFixed(3)) : 0,
      panelOffsets: Object.fromEntries([...state.offsets.entries()].map(([el, off]) => [el.dataset.draggable, { x: Math.round(off.x), y: Math.round(off.y) }])),
      settings: { gemini: !!state.settings.geminiKey, groq: !!state.settings.groqKey, voice: !!state.settings.voice },
      tracking: !!state.tracker, listening: state.listening,
    }),
    // diagnostic hook used by the automated gesture test (not linked to real camera input)
    debugHand: (data) => handleHandUpdate(data || {}),
  };
  console.info('[J.A.R.V.I.S.] HOLODESK online — UI ready');
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
else boot();
