// ═══════════════════════════════════════════════════════════════
// J.A.R.V.I.S. HOLODESK — speech input (ko-KR) & speech output (TTS)
// ═══════════════════════════════════════════════════════════════

export class TtsController {
  constructor({ onState = () => {}, onStart = () => {}, onEnd = () => {} } = {}) {
    this.onState = onState;
    this.onStart = onStart;
    this.onEnd = onEnd;
    this.enabled = true;
    this.speaking = false;
    this.voices = [];
    this.lastError = null;
    this._safety = 0;
    this.supported = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
    if (this.supported) this._loadVoices();
  }

  _loadVoices() {
    try {
      const grab = () => {
        this.voices = window.speechSynthesis.getVoices() || [];
        if (this.voices.length) this.onState(this.speaking ? 'speaking' : 'ready');
      };
      grab();
      if (typeof window.speechSynthesis.addEventListener === 'function') {
        window.speechSynthesis.addEventListener('voiceschanged', grab);
      } else {
        window.speechSynthesis.onvoiceschanged = grab;
      }
    } catch { /* voices may be unavailable in some browsers */ }
  }

  setEnabled(on) {
    this.enabled = !!on;
    if (!this.enabled) this.cancel();
  }

  _pickVoice() {
    if (!this.voices.length && this.supported) {
      try { this.voices = window.speechSynthesis.getVoices() || []; } catch { /* ignore */ }
    }
    const ko = this.voices.filter(v => /^ko([-_]|$)/i.test(v.lang || ''));
    if (!ko.length) return null;
    const preferred = [
      /Google.*한국/i, /Google.*Korean/i, /Microsoft.*SunHi/i, /Microsoft.*Heami/i,
      /Microsoft.*Yuna/i, /Microsoft.*BongJin/i, /Yuna/i, /Heami/i, /Sora/i,
    ];
    for (const rx of preferred) {
      const hit = ko.find(v => rx.test(v.name || ''));
      if (hit) return hit;
    }
    return ko.find(v => String(v.lang).toLowerCase() === 'ko-kr') || ko[0];
  }

  speak(text) {
    if (!this.supported || !this.enabled) return false;
    const clean = String(text || '')
      .replace(/```[\s\S]*?```/g, ' 코드 블록은 화면에서 확인해 주세요. ')
      .replace(/[*_`#>]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!clean) return false;
    try {
      this.cancel(true);
      const utter = new SpeechSynthesisUtterance(clean.slice(0, 700));
      utter.lang = 'ko-KR';
      const voice = this._pickVoice();
      if (voice) utter.voice = voice;
      utter.rate = 1.0;
      utter.pitch = 0.88;
      utter.volume = 1;
      let finished = false;
      const finish = (failed = false) => {
        if (finished) return;
        finished = true;
        window.clearTimeout(this._safety);
        this.speaking = false;
        this.onState('ready');
        this.onEnd(failed);
      };
      utter.onstart = () => {
        this.speaking = true;
        this.onState('speaking');
        this.onStart();
      };
      utter.onend = () => finish(false);
      utter.onerror = (e) => {
        const code = e?.error || 'tts-error';
        if (code !== 'interrupted' && code !== 'canceled') this.lastError = code;
        finish(code !== 'interrupted' && code !== 'canceled');
      };
      this._finish = finish;
      window.speechSynthesis.speak(utter);
      // safety net in case the browser drops onend (common when tab backgrounded)
      this._safety = window.setTimeout(() => finish(false), Math.min(60000, 3000 + clean.length * 110));
      return true;
    } catch (err) {
      this.lastError = err?.message || 'tts-error';
      this.speaking = false;
      this.onState('ready');
      return false;
    }
  }

  cancel(silent = false) {
    try { if (this.supported) window.speechSynthesis.cancel(); } catch { /* ignore */ }
    window.clearTimeout(this._safety);
    if (this.speaking || !silent) {
      this.speaking = false;
      this.onState('ready');
      if (!silent) this.onEnd(false);
    }
  }
}

const WAKE_PATTERN = /^(?:(?:hey|ok|okay)\s*,?\s*jarvis|헤이\s*,?\s*자비스|자비스야|자비스)[\s,.:!?~\-]*/i;

export class VoiceListener {
  constructor({ onFinal = () => {}, onInterim = () => {}, onState = () => {}, onError = () => {} } = {}) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    this.SR = SR || null;
    this.supported = !!SR;
    this.onFinal = onFinal;
    this.onInterim = onInterim;
    this.onState = onState;
    this.onError = onError;
    this.active = false;
    this.suppressed = false;
    this.recognition = null;
    this._restartTimer = 0;
  }

  start() {
    if (!this.supported) {
      this.onError('unsupported');
      return false;
    }
    if (this.active) return true;
    this.active = true;
    this.suppressed = false;
    this._startRecognition();
    return true;
  }

  _startRecognition() {
    if (!this.active || this.suppressed || !this.SR) return;
    window.clearTimeout(this._restartTimer);
    try {
      const rec = new this.SR();
      rec.lang = 'ko-KR';
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      this.recognition = rec;

      rec.onstart = () => this.onState('listening');
      rec.onresult = (event) => {
        if (this.suppressed) return;
        let interim = '';
        let finalText = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const text = result?.[0]?.transcript || '';
          if (result.isFinal) finalText += text;
          else interim += text;
        }
        if (interim.trim()) this.onInterim(interim.trim());
        const done = finalText.trim();
        if (done) this._handleFinal(done);
      };
      rec.onerror = (event) => {
        const code = event?.error || 'unknown';
        if (code === 'aborted' || code === 'no-speech') return;
        if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'audio-capture') {
          this.active = false;
          this.recognition = null;
          this.onState('error');
          this.onError(code);
          return;
        }
        if (code === 'network') {
          this.onError('network');
          return;
        }
        this.onError(code);
      };
      rec.onend = () => {
        if (this.recognition === rec) this.recognition = null;
        if (this.active && !this.suppressed) {
          this._restartTimer = window.setTimeout(() => this._startRecognition(), 320);
        }
      };
      rec.start();
    } catch (err) {
      this.onError('start-failed');
    }
  }

  _handleFinal(rawText) {
    if (this.suppressed) return;
    const text = String(rawText || '').replace(/\s+/g, ' ').trim();
    if (!text) return;
    const hasWake = WAKE_PATTERN.test(text);
    const cleaned = hasWake ? text.replace(WAKE_PATTERN, '').trim() : text;
    this.onFinal(cleaned, hasWake, text);
  }

  // Pause pickup while Jarvis is speaking so the TTS voice does not feed back into recognition.
  suppress(on) {
    this.suppressed = !!on;
    if (on) {
      window.clearTimeout(this._restartTimer);
      if (this.recognition) {
        try { this.recognition.abort(); } catch { /* ignore */ }
        this.recognition = null;
      }
      if (this.active) this.onState('paused');
    } else if (this.active) {
      this._restartTimer = window.setTimeout(() => this._startRecognition(), 180);
    }
  }

  stop() {
    this.active = false;
    this.suppressed = false;
    window.clearTimeout(this._restartTimer);
    if (this.recognition) {
      try { this.recognition.abort(); } catch { /* ignore */ }
      this.recognition = null;
    }
    this.onState('idle');
  }
}

export function speechErrorMessage(code) {
  switch (code) {
    case 'unsupported':
      return '이 브라우저는 음성 인식을 지원하지 않아요. Chrome 또는 Edge에서 사용하거나 텍스트 입력을 이용해 주세요.';
    case 'not-allowed':
    case 'service-not-allowed':
      return '마이크 권한이 필요합니다. 주소창의 마이크 아이콘에서 이 사이트를 허용한 뒤 다시 눌러 주세요.';
    case 'audio-capture':
      return '사용 가능한 마이크를 찾지 못했어요. 마이크 연결을 확인해 주세요.';
    case 'network':
      return '음성 인식 서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.';
    case 'start-failed':
      return '음성 인식을 시작하지 못했어요. 잠시 뒤 다시 시도해 주세요.';
    default:
      return '음성 인식 중 문제가 생겼어요. 다시 시도해 주세요.';
  }
}
