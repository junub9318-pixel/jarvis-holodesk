// ═══════════════════════════════════════════════════════════════
// J.A.R.V.I.S. HOLODESK — local PC bridge client (127.0.0.1:8765)
// Auto-probes the Python/EXE bridge; the web app still works fully offline.
// ═══════════════════════════════════════════════════════════════

export const BRIDGE_BASE = 'http://127.0.0.1:8765';

export const BRIDGE_TARGETS = {
  blender: { label: '블렌더', kind: 'app' },
  chrome: { label: '크롬', kind: 'app' },
  notepad: { label: '메모장', kind: 'app' },
  calculator: { label: '계산기', kind: 'app' },
  explorer: { label: '파일 탐색기', kind: 'app' },
  youtube: { label: '유튜브', kind: 'url' },
  github: { label: 'GitHub', kind: 'url' },
  google: { label: 'Google', kind: 'url' },
};

export class BridgeClient {
  constructor({
    base = BRIDGE_BASE, onStatus = () => {}, onStats = () => {},
    intervalOnline = 4000, intervalOffline = 9000,
  } = {}) {
    this.base = base;
    this.onStatus = onStatus;
    this.onStats = onStats;
    this.intervalOnline = intervalOnline;
    this.intervalOffline = intervalOffline;
    this.online = false;
    this.lastStats = null;
    this.inFlight = null;
    this.failCount = 0;
    this.stopped = true;
    this._timer = 0;
    this._hasReported = false;
    this._onVisible = () => {
      if (!this.stopped && document.visibilityState === 'visible' && !this.online) this.check();
    };
  }

  start() {
    this.stopped = false;
    document.addEventListener('visibilitychange', this._onVisible);
    if (document.visibilityState === 'visible') {
      this._timer = window.setTimeout(() => this.check(), 1200);
    }
  }

  stop() {
    this.stopped = true;
    window.clearTimeout(this._timer);
    document.removeEventListener('visibilitychange', this._onVisible);
  }

  _schedule(ms) {
    window.clearTimeout(this._timer);
    if (this.stopped) return;
    this._timer = window.setTimeout(() => this.check(), ms);
  }

  _emit(online, stats = null) {
    this.online = online;
    this.lastStats = stats;
    this.onStatus({ online, stats });
    if (online && stats) this.onStats(stats);
  }

  async check({ force = false } = {}) {
    if (this.inFlight) return this.inFlight;
    this.inFlight = (async () => {
      let nextOnline = false;
      let stats = null;
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 1700);
      try {
        const res = await fetch(`${this.base}/stats?t=${Date.now()}`, {
          method: 'GET', cache: 'no-store', signal: controller.signal,
        });
        if (res.ok) {
          const data = await res.json();
          if (data && data.ok !== false) {
            stats = data;
            nextOnline = true;
          }
        }
      } catch { /* offline is an expected state on the web-only path */ }
      finally { window.clearTimeout(timeout); }

      const changed = this.online !== nextOnline;
      if (nextOnline) this.failCount = 0;
      else this.failCount = Math.min(8, this.failCount + 1);

      if (changed || !this._hasReported || force) {
        this._hasReported = true;
        this._emit(nextOnline, stats);
      } else if (nextOnline) {
        this.lastStats = stats;
        this.onStats(stats);
      }

      const delay = nextOnline
        ? this.intervalOnline
        : Math.min(30000, this.intervalOffline * Math.pow(1.55, Math.max(0, this.failCount - 1)));
      this._schedule(delay);
      return nextOnline;
    })();
    try { return await this.inFlight; }
    finally { this.inFlight = null; }
  }

  async open(target) {
    const info = BRIDGE_TARGETS[target];
    if (!info) throw new Error('허용되지 않은 실행 대상입니다.');
    if (!this.online) {
      const ok = await this.check({ force: true });
      if (!ok) {
        throw new Error('로컬 브리지가 연결되어 있지 않습니다. 노트북에서 pc_agent/start_jarvis.bat 또는 JarvisHoloDesk-Bridge.exe를 실행해 주세요.');
      }
    }
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 5000);
    let res;
    try {
      res = await fetch(`${this.base}/command`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'open', target }),
        signal: controller.signal,
      });
    } catch {
      this._emit(false, null);
      this._schedule(this.intervalOffline);
      throw new Error('로컬 브리지에 연결하지 못했습니다. 브리지가 실행 중인지 확인해 주세요.');
    } finally { window.clearTimeout(timeout); }

    let data = null;
    try { data = await res.json(); } catch { /* ignore */ }
    if (!res.ok || !data || data.ok === false) {
      throw new Error((data && data.error) || `${info.label} 실행 요청을 처리하지 못했습니다.`);
    }
    // Refresh stats shortly after a successful action (e.g. app launch raises CPU).
    window.setTimeout(() => this.check(), 900);
    return { target, label: info.label, detail: data.result || `${info.label} 실행 요청 완료` };
  }
}
