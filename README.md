# J.A.R.V.I.S. · HOLODESK

> **“Yes, sir.”** — 웹캠 손 추적, 사물 스캔, 3D 홀로그램, 음성 대화, 윈도우 PC 브리지를 하나로 묶은 홀로그램 AI 비서.

- **바로 열기:** https://junub9318-pixel.github.io/jarvis-holodesk/
- **저장소:** https://github.com/junub9318-pixel/jarvis-holodesk
- **스타일:** 아이언맨 자비스 HOLODESK — 딥 네이비/블랙 + 시안 `#00e5ff` HUD, 스캔라인, 코너 브래킷, 아크 리액터 HUD

웹페이지만 열어도 스캔 데모·3D 홀로그램·음성 대화·패널 드래그가 모두 동작합니다. 윈도우 노트북에서 로컬 브리지를 실행하면 CPU·RAM·디스크·배터리 실시간 표시와 허용 목록 앱 실행이 추가로 연결됩니다.

---

## 1. 5분 만에 시작하기

1. Chrome 또는 Edge에서 **https://junub9318-pixel.github.io/jarvis-holodesk/** 를 엽니다.
2. 오른쪽 위 **GEMINI / GROQ** 칩(또는 톱니바퀴)을 눌러 무료 API 키를 넣습니다.
   - **Gemini API 키 (사물 스캔 + 메인 대화):** [Google AI Studio → Create API key](https://aistudio.google.com/app/apikey)
   - **Groq API 키 (빠른 텍스트 대화 폴백):** [console.groq.com/keys](https://console.groq.com/keys)
   - 키는 **이 브라우저의 `localStorage`에만** 저장되며 서버로 전송되지 않습니다. OpenAI·Gemini 유료 구독과 별개의 무료 API 키입니다.
   - 모달의 `TEST` 버튼으로 연결을 확인하고 `설정 저장`을 누르세요.
3. 중앙의 **웹캠 연결**을 누르고 카메라 권한을 허용합니다. (권한이 없어도 **샘플 스캔으로 체험**으로 모든 홀로그램 기능을 먼저 볼 수 있습니다.)
4. 마이크 버튼을 누르거나 입력창에 **`스캔해`**, **`이제 합쳐보자`** 를 입력합니다.

> 음성 인식(Web Speech API)과 웹캠은 **Chrome / Edge 데스크톱**에서 가장 잘 동작합니다. GitHub Pages는 HTTPS라서 카메라·마이크 권한을 사용할 수 있습니다.

---

## 2. 주요 기능

### 🖐 웹캠 + MediaPipe Hands 손 추적
- 중앙 HUD에 웹캠 피드를 띄우고 `@mediapipe/hands`로 손 랜드마크 21점을 시안 와이어 스켈레톤으로 렌더링합니다.
- **엄지–검지 핀치**로 조작합니다.
  - 홀로그램 3D 뷰어 위에서 핀치 → 3D 모델 회전
  - `OBJECT ANALYSIS` 패널 핀치 → 패널을 집어 화면 어디든 이동
  - `HOLO PROJECTION` 헤더/프레임 핀치 → 3D 패널 이동
- 웹캠이 없거나 권한이 거부되어도 **마우스 드래그 100% 지원**:
  - 3D 뷰어 드래그 = 회전, 휠 = 확대/축소, 더블클릭 = 시점 초기화
  - 패널 헤더 드래그 = 패널 이동, 헤더 더블클릭 = 그 패널 위치 초기화
  - 상단의 ⟲ 버튼 = 모든 패널·3D 시점 초기화

### 📷 사물 스캔 `"스캔해"` → 3D 홀로그램
- 웹캠 프레임을 캡처해 **Gemini Vision API**로 분석합니다.
- `OBJECT ANALYSIS` 패널에 **사물명 · 재질 · 구조 · 활용 아이디어 · 요약**을 표시합니다.
- 분석 결과의 `modelType`(컵, 컵라면, 병, 스피커, 노트북, 책, 시계, 헤드폰 등 24종)에 맞춰 **Three.js 와이어프레임 3D 홀로그램**을 생성합니다.
- 웹캠이 없거나 키가 없을 때는 **샘플 스캔**으로 `머그컵 → 무선 스피커` 데모를 체험할 수 있습니다. (화면에 `DEMO SCAN`으로 표시됨)

### ⧉ 합치기 `"이제 합쳐보자"`
- 최근 스캔한 사물 **2개를 기억**해 `SCAN MEMORY A/B` 슬롯에 보관합니다.
- 두 사물을 결합한 **신제품 이름 · 캐치프레이즈 · 콘셉트 · 핵심 기능 · 재질 · 3D 모델 메모**를 제안합니다.
  - Gemini 키가 있으면 Gemini가, 없거나 실패하면 Groq이, 둘 다 없으면 내장 조합 엔진이 생성합니다.
- 두 사물의 형태를 결합한 **하이브리드 3D 홀로그램**(베이스 모델 + 부착 모듈 + 결합 링)을 띄워 회전할 수 있습니다.
- 예시: `머그컵` + `무선 스피커` → **AURA MUG** (음악이 흐르는 스마트 머그컵)

### 🗣 자비스 음성 대화 & TTS
- **마이크 버튼**: Web Speech API `ko-KR` 연속 인식 시작/중지. 버튼을 켠 뒤에는 `"자비스, 스캔해"` 같은 **웨이크 워드**로 말하거나 바로 말해도 됩니다.
- **텍스트 입력창**: Enter로 명령 실행.
- **Jarvis 페르소나**: 차분하고 정중한 아이언맨 비서 어조, `"Yes, sir."` 오프너, 짧은 한국어 응답.
- 응답은 **한국어 TTS**(Web Speech Synthesis)로 읽어줍니다. 음성 출력은 하단 `VOICE OUT` 버튼 또는 설정에서 ON/OFF.
- 자비스가 말하는 동안에는 음성 인식을 잠시 멈춰 TTS가 다시 마이크에 들어오는 피드백을 막습니다.

### 🖥 윈도우 PC 로컬 브리지 (선택)
- 브리지가 꺼져 있으면 상단·좌측에 **`WEB ONLY MODE`** 로 표시되고 웹 기능은 그대로 동작합니다.
- `http://127.0.0.1:8765` 에서 실행되면 자동 감지해 **`LOCAL BRIDGE LINKED`** 로 바뀌고 다음이 연결됩니다.
  - 실시간 **CPU · RAM · 디스크 · 배터리** 수치와 CPU 스파크라인
  - 허용 목록 앱/URL 실행: `"블렌더 열어줘"`, `"크롬 열어줘"`, `"메모장 열어줘"`, `"계산기 열어줘"`, `"탐색기 열어줘"`, `"유튜브 열어줘"`, `"깃허브 열어줘"`, `"구글 열어줘"`

---

## 3. 윈도우 노트북에서 브리지 실행하기

### 방법 A — Python + `start_jarvis.bat` (간단)
1. [python.org](https://www.python.org/downloads/)에서 Python 3를 설치합니다. 설치 시 **Add python.exe to PATH**를 체크하세요.
2. 이 저장소를 받거나 클론한 뒤 `pc_agent\start_jarvis.bat`을 더블클릭합니다.
   - `psutil`이 없으면 자동으로 `pip install --user psutil`을 실행합니다.
   - 검은 콘솔 창에 `Listening : http://127.0.0.1:8765`가 뜨고 대시보드가 브라우저에서 열립니다.
3. 이 창을 켜 둔 동안 웹 HUD가 CPU/RAM/배터리와 앱 실행 명령을 사용할 수 있습니다. 끄려면 창을 닫거나 Ctrl+C.

또는 직접:
```bat
cd pc_agent
pip install -r requirements.txt
python jarvis_pc.py
```

### 방법 B — `JarvisHoloDesk-Bridge.exe` (Python 설치 불필요)
GitHub Actions 워크플로 `.github/workflows/build-exe.yml`이 윈도우용 단일 파일 EXE를 빌드합니다.
1. GitHub 저장소의 **Actions → Build Windows Bridge EXE → 최신 실행**으로 갑니다.
2. 아래 **Artifacts**에서 `JarvisHoloDesk-Bridge-windows.zip`을 내려받아 압축을 풉니다.
3. `JarvisHoloDesk-Bridge.exe`를 더블클릭합니다. (Windows SmartScreen이 처음 실행을 확인하면 "추가 정보 → 실행"을 선택)
4. 잠시 뒤 `http://127.0.0.1:8765/health`가 응답하고 HUD가 자동으로 열립니다.

> `pc_agent/**` 파일을 수정해 `main`에 푸시하거나 Actions 탭에서 **Run workflow**를 누르면 EXE가 다시 빌드됩니다. 워크플로는 EXE를 빌드한 뒤 실제로 실행해 `/health`·`/stats`를 검사하는 스모크 테스트까지 수행합니다.

### 브리지 API (참고)
| Method | Path | 설명 |
|---|---|---|
| `GET` | `/health` | `{ok:true, name, version, allowed_targets}` |
| `GET` | `/stats` | CPU·RAM·디스크·배터리 JSON |
| `POST` | `/command` | `{"action":"open","target":"blender"}` — 허용 목록만 |
| `OPTIONS` | `*` | CORS + Private Network Access preflight |

- 바인딩: `127.0.0.1:8765` (외부 네트워크에 노출되지 않음)
- CORS: `https://junub9318-pixel.github.io` 및 로컬 개발 `localhost`/`127.0.0.1`만 허용
- POST는 `Content-Type: application/json`만 받고 `action:"open"` + 허용 목록만 처리합니다.
- 테스트용 `python pc_agent/jarvis_pc.py --dry-run --no-browser`는 앱을 실제로 열지 않고 응답만 시뮬레이션합니다.

---

## 4. 명령어 모음

| 말/입력 | 동작 |
|---|---|
| `자비스, 스캔해` / `스캔해` / `이거 뭐야` | 웹캠 프레임을 Gemini Vision으로 분석하고 3D 홀로그램 표시 |
| `이제 합쳐보자` / `합쳐줘` / `결합해줘` | 최근 스캔 2개를 결합한 신제품 콘셉트 + 하이브리드 3D 모델 |
| `블렌더 열어줘` | PC 브리지로 Blender 실행 |
| `크롬 열어줘` / `메모장 열어줘` / `계산기 열어줘` | 허용 목록 앱 실행 |
| `유튜브 열어줘` / `깃허브 열어줘` / `구글 열어줘` | 기본 브라우저로 해당 URL 열기 |
| `카메라 켜줘` / `카메라 꺼줘` | 웹캠 피드 연결/해제 |
| `패널 초기화` / `화면 정리` | 패널 위치·3D 시점 초기화 |
| `도움말` | 사용 가능한 기능 요약 |
| 그 밖의 문장 | Jarvis 페르소나로 AI 대화 (Gemini → Groq 폴백, 로컬 인사·시간·날짜는 키 없이도 응답) |

---

## 5. 문제 해결

| 증상 | 해결 |
|---|---|
| `사물 스캔에는 Gemini API 키가 필요합니다` | 오른쪽 위 GEMINI 칩 → 무료 키 입력 → TEST → 저장 |
| `Gemini API 키가 올바르지 않아요` | 키 앞뒤 공백·복사 누락 확인. Google AI Studio에서 새 키 생성 후 다시 테스트 |
| `무료 사용 한도에 도달했어요` | 잠시 후 다시 시도하거나 Groq 키를 넣어 대화를 이어가세요. 스캔은 Gemini Vision이 필요합니다 |
| 웹캠이 안 켜짐 | Chrome/Edge 주소창의 카메라 아이콘에서 허용. 다른 앱(줌·캡처 프로그램)이 카메라를 쓰고 있지 않은지 확인 |
| 손 추적이 안 됨 | MediaPipe Hands CDN(jsDelivr)이 차단된 네트워크인지 확인. 손 추적이 실패해도 마우스 드래그로 모든 조작 가능 |
| 음성 인식이 안 됨 | Chrome/Edge에서 마이크 권한 허용. 음성 인식은 브라우저의 온라인 서비스에 연결되므로 오프라인이면 텍스트 입력 사용 |
| `LOCAL BRIDGE OFFLINE` | `pc_agent\start_jarvis.bat` 또는 EXE 실행 후 `RETRY` 클릭. 그래도 안 되면 `http://127.0.0.1:8765/health`가 열리는지 확인 |
| `블렌더를 찾지 못했습니다` | Blender를 기본 경로(`C:\Program Files\Blender Foundation\...`)에 설치하거나 PATH에 `blender.exe` 등록 |
| 앱 실행이 차단됨 | 브리지가 127.0.0.1에만 바인딩되어 있고 허용 목록만 실행합니다. 페이지 주소가 `https://junub9318-pixel.github.io/jarvis-holodesk/`인지 확인 |

---

## 6. 폴더 구조

```
jarvis-holodesk/
├── index.html                  # HUD 마크업 + import map (three)
├── css/style.css               # 홀로그램 HUD 디자인·애니메이션·반응형
├── js/
│   ├── app.js                  # 상태·명령 라우터·스캔·합치기·브리지 UI·제스처
│   ├── ai.js                   # Gemini/Groq REST, Vision, 합성, 오류 처리
│   ├── hologram.js             # Three.js 절차적 3D 와이어프레임 (24종 + 하이브리드)
│   ├── handtracker.js          # MediaPipe Hands + 핀치 감지 + 스켈레톤 드로잉
│   ├── bridge.js               # 127.0.0.1:8765 자동 감지·명령 클라이언트
│   └── speech.js               # Web Speech 인식(ko-KR) + TTS
├── assets/favicon.svg
├── pc_agent/
│   ├── jarvis_pc.py            # 로컬 브리지 (stdlib http.server + psutil)
│   ├── start_jarvis.bat        # 윈도우 Python 런처 (psutil 자동 설치)
│   └── requirements.txt
├── tests/
│   ├── ai.test.mjs             # Gemini/Groq 요청·폴백·정규화 (fetch 모의)
│   ├── hand.test.mjs           # 손 랜드마크 좌표 매핑·핀치 히스테리시스
│   └── bridge.test.mjs         # 로컬 브리지 프로토콜 클라이언트
└── .github/workflows/build-exe.yml   # Windows EXE 빌드 + 스모크 테스트
```

로컬 테스트(Node.js 18+):
```bash
node tests/ai.test.mjs && node tests/hand.test.mjs && node tests/bridge.test.mjs
```

### 기술 메모
- 정적 페이지 하나로 동작하며 별도 백엔드가 없습니다. GitHub Pages(`main` 루트)에서 제공됩니다.
- 라이브러리는 CDN에서 로드합니다: Three.js `0.160.0` (ES module import map), `@mediapipe/hands@0.4.1675469240`.
- Gemini REST: `gemini-2.5-flash` → `gemini-2.5-flash-lite` 폴백, 모델이 사라진 경우 `/models`에서 사용 가능한 Flash 모델을 자동 탐색.
- Groq REST: OpenAI 호환 `chat/completions` + 모델 폴백(`llama-3.3-70b-versatile` 등).
- API 키는 `jarvis.holodesk.settings.v1` 키로 브라우저 `localStorage`에만 저장됩니다. 저장소·코드·분석 서버 어디에도 키가 기록되지 않습니다.
- 카메라 프레임은 브라우저 안에서만 사용되며, `스캔해`를 실행할 때만 현재 프레임 1장이 Gemini Vision API로 전송됩니다.
- 사진/영상·오디오는 어떤 서버에도 업로드·저장하지 않습니다.

---

Made for **배준우** · Team IEUM / SEIL High School · 2026
