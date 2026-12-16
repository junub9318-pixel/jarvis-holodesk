// ═══════════════════════════════════════════════════════════════
// J.A.R.V.I.S. HOLODESK — MediaPipe Hands tracking + pinch gesture
// Loads @mediapipe/hands from jsDelivr and renders a cyan wire skeleton
// over the mirrored webcam feed. Pinch state uses hysteresis so it never flickers.
// ═══════════════════════════════════════════════════════════════

const MP_VERSION = '0.4.1675469240';
const MP_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/hands@${MP_VERSION}`;

export const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];
const PALM_LOOP = [0, 5, 9, 13, 17];

function loadMediaPipe() {
  if (window.Hands) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-mediapipe-hands]');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('MediaPipe Hands 스크립트를 불러오지 못했습니다.')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = `${MP_BASE}/hands.js`;
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.dataset.mediapipeHands = 'true';
    script.addEventListener('load', () => resolve(), { once: true });
    script.addEventListener('error', () => reject(new Error('MediaPipe Hands 스크립트를 불러오지 못했습니다.')), { once: true });
    document.head.appendChild(script);
  });
}

export class HandTracker {
  constructor({ video, canvas, onUpdate, onStatus, onFps } = {}) {
    this.video = video;
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    this.onUpdate = typeof onUpdate === 'function' ? onUpdate : () => {};
    this.onStatus = typeof onStatus === 'function' ? onStatus : () => {};
    this.onFps = typeof onFps === 'function' ? onFps : () => {};
    this.hands = null;
    this.active = false;
    this.busy = false;
    this.pinching = false;
    this.point = null;
    this.lastVideoTime = -1;
    this.frameCount = 0;
    this.fpsStamp = performance.now();
    this.fps = 0;
    this._raf = 0;
    this._errorNotified = false;
  }

  async start() {
    if (this.active) return;
    this.onStatus('loading', 'HAND TRACKER LOADING');
    await loadMediaPipe();
    if (!window.Hands) throw new Error('MediaPipe Hands를 초기화하지 못했습니다.');
    this.hands = new window.Hands({
      locateFile: (file) => `${MP_BASE}/${file}`,
    });
    this.hands.setOptions({
      maxNumHands: 1,
      modelComplexity: 0,
      minDetectionConfidence: 0.62,
      minTrackingConfidence: 0.58,
    });
    this.hands.onResults((results) => this._onResults(results));
    this.active = true;
    this._errorNotified = false;
    this.onStatus('active', 'TRACKING ACTIVE');
    this._loop();
  }

  async stop() {
    this.active = false;
    cancelAnimationFrame(this._raf);
    if (this.pinching) {
      this.pinching = false;
      this.onUpdate({ present: false, pinching: false, pinchStarted: false, pinchEnded: true, x: null, y: null, ratio: 1 });
    } else {
      this.onUpdate({ present: false, pinching: false, pinchStarted: false, pinchEnded: false, x: null, y: null, ratio: 1 });
    }
    if (this.canvas && this.ctx) this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.point = null;
    if (this.hands) {
      try { await this.hands.close(); } catch { /* already closed */ }
      this.hands = null;
    }
    this.onStatus('idle', 'STANDBY');
  }

  _loop() {
    if (!this.active) return;
    this._raf = requestAnimationFrame(() => this._loop());
    const v = this.video;
    if (!v || v.readyState < 2 || !this.hands || this.busy) return;
    if (v.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = v.currentTime;
    this.busy = true;
    this.hands.send({ image: v })
      .catch((err) => {
        if (!this._errorNotified) {
          this._errorNotified = true;
          this.onStatus('error', 'TRACKING ERROR');
          console.warn('[JARVIS] hand tracking frame skipped:', err?.message || err);
        }
      })
      .finally(() => { this.busy = false; });
  }

  // Map a normalized MediaPipe landmark onto the mirrored, object-fit: cover viewport.
  _screenPoint(nx, ny) {
    const v = this.video;
    const rect = v.getBoundingClientRect();
    const vw = v.videoWidth || 640;
    const vh = v.videoHeight || 480;
    const scale = Math.max(rect.width / vw, rect.height / vh);
    const dispW = vw * scale;
    const dispH = vh * scale;
    const offX = (rect.width - dispW) / 2;
    const offY = (rect.height - dispH) / 2;
    const localX = rect.width - (nx * vw * scale + offX);
    const localY = ny * vh * scale + offY;
    return {
      x: rect.left + Math.max(0, Math.min(rect.width, localX)),
      y: rect.top + Math.max(0, Math.min(rect.height, localY)),
      localX: Math.max(0, Math.min(rect.width, localX)),
      localY: Math.max(0, Math.min(rect.height, localY)),
      rect,
    };
  }

  _syncCanvas(rect) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.ctx.clearRect(0, 0, rect.width, rect.height);
  }

  _onResults(results) {
    if (!this.active || !this.ctx) return;
    this.frameCount++;
    const now = performance.now();
    if (now - this.fpsStamp >= 1000) {
      this.fps = Math.round((this.frameCount * 1000) / (now - this.fpsStamp));
      this.frameCount = 0;
      this.fpsStamp = now;
      this.onFps(this.fps);
    }

    const landmarks = results?.multiHandLandmarks?.[0] || null;
    if (!landmarks || landmarks.length < 21) {
      const hadPinch = this.pinching;
      this.pinching = false;
      this.point = null;
      this._syncCanvas(this.video.getBoundingClientRect());
      this.onUpdate({
        present: false, pinching: false, pinchStarted: false, pinchEnded: hadPinch,
        x: null, y: null, ratio: 1, landmarks: null,
      });
      return;
    }

    const wrist = landmarks[0];
    const middle = landmarks[9];
    const thumb = landmarks[4];
    const index = landmarks[8];
    const palm = Math.hypot(middle.x - wrist.x, middle.y - wrist.y) || 0.18;
    const pinchDist = Math.hypot(thumb.x - index.x, thumb.y - index.y, (thumb.z - index.z) * 0.55);
    const ratio = pinchDist / palm;
    const wasPinching = this.pinching;
    // Enter pinch under 0.38, release above 0.55 — stable against tracking jitter.
    const pinching = wasPinching ? ratio < 0.55 : ratio < 0.38;
    this.pinching = pinching;

    const mapped = this._screenPoint(index.x, index.y);
    if (!this.point) this.point = { x: mapped.x, y: mapped.y };
    else {
      const alpha = 0.55;
      const dx = mapped.x - this.point.x;
      const dy = mapped.y - this.point.y;
      if (Math.hypot(dx, dy) > 260) { this.point.x = mapped.x; this.point.y = mapped.y; }
      else { this.point.x += dx * alpha; this.point.y += dy * alpha; }
    }

    this._drawSkeleton(landmarks, mapped.rect, pinching);

    this.onUpdate({
      present: true,
      pinching,
      pinchStarted: pinching && !wasPinching,
      pinchEnded: !pinching && wasPinching,
      x: this.point.x,
      y: this.point.y,
      ratio,
      landmarks: landmarks.map(p => ({ x: p.x, y: p.y, z: p.z })),
    });
  }

  _drawSkeleton(landmarks, rect, pinching) {
    this._syncCanvas(rect);
    const ctx = this.ctx;
    const pts = landmarks.map(p => this._screenPoint(p.x, p.y));

    ctx.save();
    // soft palm veil
    ctx.beginPath();
    PALM_LOOP.forEach((i, n) => {
      const p = pts[i];
      const lx = p.localX, ly = p.localY;
      if (n === 0) ctx.moveTo(lx, ly); else ctx.lineTo(lx, ly);
    });
    ctx.closePath();
    ctx.fillStyle = 'rgba(0, 229, 255, 0.055)';
    ctx.fill();

    // glow layer
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const strokeConnections = () => {
      for (const [a, b] of HAND_CONNECTIONS) {
        const p1 = pts[a], p2 = pts[b];
        ctx.moveTo(p1.localX, p1.localY);
        ctx.lineTo(p2.localX, p2.localY);
      }
    };
    ctx.beginPath();
    strokeConnections();
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.22)';
    ctx.lineWidth = 6;
    ctx.shadowColor = 'rgba(0, 229, 255, 0.9)';
    ctx.shadowBlur = 14;
    ctx.stroke();

    ctx.beginPath();
    strokeConnections();
    const grad = ctx.createLinearGradient(rect.left, rect.top, rect.right, rect.bottom);
    grad.addColorStop(0, 'rgba(92, 170, 255, 0.9)');
    grad.addColorStop(0.55, 'rgba(0, 229, 255, 0.95)');
    grad.addColorStop(1, 'rgba(137, 248, 255, 1)');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 1.8;
    ctx.shadowBlur = 7;
    ctx.stroke();

    // joint points
    ctx.shadowBlur = 8;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const tip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
      const isPinchJoint = i === 4 || i === 8;
      ctx.beginPath();
      ctx.arc(p.localX, p.localY, tip ? 4.2 : 2.6, 0, Math.PI * 2);
      ctx.fillStyle = isPinchJoint && pinching ? '#ffbe5c' : tip ? '#b6fcff' : 'rgba(137, 248, 255, 0.9)';
      ctx.fill();
      if (tip) {
        ctx.beginPath();
        ctx.arc(p.localX, p.localY, 7.5, 0, Math.PI * 2);
        ctx.strokeStyle = isPinchJoint && pinching ? 'rgba(255, 190, 92, .85)' : 'rgba(0, 229, 255, .45)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    // pinch distance visual
    const thumbP = pts[4], indexP = pts[8];
    ctx.beginPath();
    ctx.setLineDash([3, 4]);
    ctx.moveTo(thumbP.localX, thumbP.localY);
    ctx.lineTo(indexP.localX, indexP.localY);
    ctx.strokeStyle = pinching ? 'rgba(255, 190, 92, .95)' : 'rgba(0, 229, 255, .5)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.setLineDash([]);
    if (pinching) {
      const mx = (thumbP.localX + indexP.localX) / 2;
      const my = (thumbP.localY + indexP.localY) / 2;
      ctx.beginPath();
      ctx.arc(mx, my, 12 + Math.sin(performance.now() / 100) * 2, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255, 190, 92, .8)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();
  }
}
