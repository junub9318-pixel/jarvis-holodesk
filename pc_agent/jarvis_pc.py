#!/usr/bin/env python3
"""
J.A.R.V.I.S. HOLODESK — local Windows bridge (127.0.0.1:8765)

Run on the Windows laptop:
    python pc_agent/jarvis_pc.py
or double-click pc_agent/start_jarvis.bat / JarvisHoloDesk-Bridge.exe.

The web HUD (GitHub Pages) auto-detects this local bridge and uses it for:
  - live CPU / RAM / disk / battery telemetry
  - allow-listed app and URL launches ("블렌더 열어줘", "유튜브 열어줘", ...)

Security:
  - listens on loopback only (127.0.0.1), never exposed to the network
  - CORS restricted to the user's GitHub Pages origin and localhost dev origins
  - POST /command accepts only JSON, only "open", and only the allow-list below
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import platform
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.parse
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

try:
    import psutil
except ImportError:  # pragma: no cover - friendly message for manual runs
    print("[J.A.R.V.I.S.] psutil이 설치되어 있지 않습니다.")
    print("  명령 프롬프트에서:  python -m pip install --user psutil")
    raise SystemExit(1)

APP_NAME = "J.A.R.V.I.S. HOLODESK Local Bridge"
VERSION = "1.0.0"
HOST = "127.0.0.1"
PORT = 8765
HUD_URL = "https://junub9318-pixel.github.io/jarvis-holodesk/"
ALLOWED_ORIGINS = {
    "https://junub9318-pixel.github.io",
}
DRY_RUN = os.environ.get("JARVIS_DRY_RUN", "").strip().lower() in {"1", "true", "yes", "on"}

URL_TARGETS = {
    "youtube": ("유튜브", "https://www.youtube.com"),
    "github": ("GitHub", "https://github.com"),
    "google": ("Google", "https://www.google.com"),
}
APP_TARGETS = ("blender", "chrome", "notepad", "calculator", "explorer")
ALL_TARGETS = tuple(URL_TARGETS.keys()) + APP_TARGETS


def log(message: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {message}", flush=True)


def normalize_origin(origin: str | None) -> str:
    return (origin or "").strip().rstrip("/")


def origin_allowed(origin: str | None) -> bool:
    """No Origin header = local CLI/curl; browsers must come from our HUD origins."""
    if not origin:
        return True
    normalized = normalize_origin(origin)
    if normalized in ALLOWED_ORIGINS:
        return True
    # local development origins, e.g. VS Code Live Server or python -m http.server
    try:
        parsed = urllib.parse.urlparse(normalized)
        if parsed.scheme in {"http", "https"} and parsed.hostname in {"localhost", "127.0.0.1"}:
            return True
    except ValueError:
        pass
    return False


def is_windows() -> bool:
    return os.name == "nt"


def first_existing(candidates: list[str | None]) -> str | None:
    for candidate in candidates:
        if not candidate:
            continue
        candidate = os.path.expandvars(os.path.expanduser(candidate))
        if os.path.isfile(candidate):
            return candidate
        found = shutil.which(candidate)
        if found:
            return found
    return None


def find_windows_program_files(pattern: str) -> str | None:
    roots = [
        os.environ.get("ProgramFiles", r"C:\Program Files"),
        os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)"),
        os.environ.get("LOCALAPPDATA", ""),
    ]
    matches: list[str] = []
    for root in filter(None, roots):
        matches.extend(glob.glob(os.path.join(root, pattern)))
    matches = [m for m in matches if os.path.isfile(m)]
    if not matches:
        return None
    # Prefer the newest (Blender 4.x over 3.x, etc.) by path sort.
    return sorted(matches, reverse=True)[0]


def resolve_app(target: str) -> list[str] | None:
    """Return the command argv for an allow-listed app, or None if not installed."""
    if target == "blender":
        if is_windows():
            found = first_existing([shutil.which("blender")]) or find_windows_program_files(
                r"Blender Foundation\Blender *\blender.exe"
            )
            if found:
                return [found]
            # Steam / Microsoft Store aliases are occasional; try a plain PATH launch last.
            return None
        return [p] if (p := first_existing(["blender"])) else None

    if target == "chrome":
        if is_windows():
            found = first_existing([
                shutil.which("chrome.exe"),
                shutil.which("chrome"),
                r"%ProgramFiles%\Google\Chrome\Application\chrome.exe",
                r"%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe",
                r"%LocalAppData%\Google\Chrome\Application\chrome.exe",
                r"%ProgramFiles%\Google\Chrome Beta\Application\chrome.exe",
            ])
            return [found] if found else None
        return [p] if (p := first_existing(["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"])) else None

    if target == "notepad":
        if is_windows():
            found = first_existing([
                r"%SystemRoot%\System32\notepad.exe",
                r"%SystemRoot%\notepad.exe",
                shutil.which("notepad.exe"),
            ])
            return [found] if found else None
        return [p] if (p := first_existing(["gedit", "mousepad", "kate", "notepad"])) else None

    if target == "calculator":
        if is_windows():
            # calc.exe is a Windows App Execution Alias; os.startfile handles it best.
            return ["calc.exe"]
        return [p] if (p := first_existing(["gnome-calculator", "kcalc", "galculator"])) else None

    if target == "explorer":
        if is_windows():
            return [os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "explorer.exe")]
        return [p] if (p := first_existing(["xdg-open", "nautilus", "dolphin"])) else None

    return None


def launch_target(target: str) -> dict:
    if target not in ALL_TARGETS:
        raise ValueError(f"허용되지 않은 실행 대상입니다: {target}")

    if target in URL_TARGETS:
        label, url = URL_TARGETS[target]
        if DRY_RUN:
            return {"target": target, "result": f"DRY-RUN · {label} URL 열기 ({url})"}
        opened = webbrowser.open(url, new=2)
        if not opened:
            raise RuntimeError(f"기본 브라우저를 찾지 못해 {label}을(를) 열지 못했습니다.")
        return {"target": target, "result": f"{label} 열기 요청 완료 ({url})"}

    labels = {"blender": "블렌더", "chrome": "크롬", "notepad": "메모장", "calculator": "계산기", "explorer": "파일 탐색기"}
    if DRY_RUN:
        return {"target": target, "result": f"DRY-RUN · {labels.get(target, target)} 실행"}

    argv = resolve_app(target)
    if not argv:
        label = labels.get(target, target)
        raise FileNotFoundError(
            f"{label}을(를) 찾지 못했습니다. 기본 설치 경로에 설치되어 있는지 확인해 주세요."
        )

    creationflags = 0
    if is_windows():
        # DETACHED_PROCESS keeps launched apps independent from the bridge console.
        creationflags = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
        if target == "calculator":
            try:
                os.startfile(argv[0])  # type: ignore[attr-defined]
                return {"target": target, "result": "계산기 실행 요청 완료"}
            except OSError:
                pass  # fall through to Popen with calc.exe
    try:
        proc = subprocess.Popen(
            argv,
            cwd=str(Path.home()),
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            creationflags=creationflags if is_windows() else 0,
            start_new_session=not is_windows(),
        )
    except FileNotFoundError as exc:
        raise FileNotFoundError(f"실행 파일을 찾지 못했습니다: {argv[0]}") from exc
    handled = {"blender": "블렌더", "chrome": "크롬", "notepad": "메모장", "calculator": "계산기", "explorer": "파일 탐색기"}
    result = {"target": target, "result": f"{handled.get(target, target)} 실행 요청 완료", "pid": proc.pid}
    return result


def collect_stats() -> dict:
    vm = psutil.virtual_memory()
    system_root = os.environ.get("SystemDrive", "C:") + os.sep if is_windows() else os.path.abspath(os.sep)
    try:
        du = psutil.disk_usage(system_root)
        disk_used_gb = du.used / (1024 ** 3)
        disk_total_gb = du.total / (1024 ** 3)
        disk_percent = du.percent
    except OSError:
        disk_used_gb = disk_total_gb = 0.0
        disk_percent = 0.0

    battery_percent = None
    battery_plugged = False
    battery_present = False
    try:
        battery = psutil.sensors_battery() if hasattr(psutil, "sensors_battery") else None
        if battery is not None and battery.percent is not None:
            battery_present = True
            battery_percent = round(float(battery.percent), 1)
            battery_plugged = bool(battery.power_plugged)
    except Exception:
        battery_present = False

    try:
        uptime_sec = max(0, int(time.time() - psutil.boot_time()))
    except Exception:
        uptime_sec = 0

    return {
        "ok": True,
        "name": APP_NAME,
        "version": VERSION,
        "hostname": socket.gethostname(),
        "platform": platform.system(),
        "platform_release": platform.release(),
        "cpu_percent": round(float(psutil.cpu_percent(interval=None)), 1),
        "cpu_count": psutil.cpu_count(logical=True) or 0,
        "ram_percent": round(float(vm.percent), 1),
        "ram_used_gb": round(vm.used / (1024 ** 3), 2),
        "ram_total_gb": round(vm.total / (1024 ** 3), 2),
        "disk_percent": round(float(disk_percent), 1),
        "disk_used_gb": round(disk_used_gb, 1),
        "disk_total_gb": round(disk_total_gb, 1),
        "battery_present": battery_present,
        "battery_percent": battery_percent,
        "battery_plugged": battery_plugged,
        "uptime_sec": uptime_sec,
        "timestamp": int(time.time()),
    }


class BridgeHandler(BaseHTTPRequestHandler):
    server_version = "JarvisHoloDeskBridge/1.0"
    protocol_version = "HTTP/1.1"

    # quieter logging; one concise line per API call
    def log_message(self, fmt: str, *args) -> None:  # noqa: A003
        method = getattr(self, "command", "")
        if method and self.path.startswith(("/stats", "/health", "/command")):
            log(f"{method} {self.path.split('?')[0]} -> {fmt % args}")

    def _cors_headers(self, origin: str | None) -> dict[str, str]:
        headers = {
            "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type",
            "Access-Control-Max-Age": "600",
        }
        if origin and origin_allowed(origin):
            headers["Access-Control-Allow-Origin"] = normalize_origin(origin)
            headers["Vary"] = "Origin"
            headers["Access-Control-Allow-Private-Network"] = "true"
        return headers

    def _send_json(self, status: int, payload: dict, extra_headers: dict | None = None) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        origin = normalize_origin(self.headers.get("Origin"))
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for key, value in self._cors_headers(origin).items():
            self.send_header(key, value)
        for key, value in (extra_headers or {}).items():
            self.send_header(key, value)
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _check_origin(self) -> bool:
        origin = normalize_origin(self.headers.get("Origin"))
        if origin and not origin_allowed(origin):
            self._send_json(403, {"ok": False, "error": "허용되지 않은 출처입니다."})
            return False
        return True

    def do_OPTIONS(self) -> None:  # noqa: N802
        origin = normalize_origin(self.headers.get("Origin"))
        if origin and not origin_allowed(origin):
            self._send_json(403, {"ok": False, "error": "허용되지 않은 출처입니다."})
            return
        self.send_response(204)
        self.send_header("Content-Length", "0")
        for key, value in self._cors_headers(origin).items():
            self.send_header(key, value)
        # Chrome Private Network Access preflight
        if self.headers.get("Access-Control-Request-Private-Network", "").lower() == "true":
            self.send_header("Access-Control-Allow-Private-Network", "true")
        self.end_headers()

    def do_GET(self) -> None:  # noqa: N802
        if not self._check_origin():
            return
        path = urllib.parse.urlparse(self.path).path.rstrip("/") or "/"
        if path in {"/health", ""}:
            self._send_json(200, {
                "ok": True, "name": APP_NAME, "version": VERSION,
                "bind": f"{HOST}:{PORT}", "allowed_targets": list(ALL_TARGETS),
            })
            return
        if path == "/stats":
            try:
                self._send_json(200, collect_stats())
            except Exception as exc:  # keep the bridge responsive even if telemetry fails
                self._send_json(500, {"ok": False, "error": f"시스템 정보를 읽지 못했습니다: {exc}"})
            return
        self._send_json(404, {"ok": False, "error": "not found"})

    def do_POST(self) -> None:  # noqa: N802
        if not self._check_origin():
            return
        path = urllib.parse.urlparse(self.path).path.rstrip("/") or "/"
        if path != "/command":
            self._send_json(404, {"ok": False, "error": "not found"})
            return
        content_type = (self.headers.get("Content-Type") or "").split(";")[0].strip().lower()
        if content_type != "application/json":
            self._send_json(415, {"ok": False, "error": "Content-Type은 application/json이어야 합니다."})
            return
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        if length <= 0 or length > 4096:
            self._send_json(400, {"ok": False, "error": "요청 본문이 비어 있거나 너무 큽니다."})
            return
        try:
            raw = self.rfile.read(length)
            payload = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self._send_json(400, {"ok": False, "error": "JSON 본문을 해석하지 못했습니다."})
            return
        if not isinstance(payload, dict) or payload.get("action") != "open":
            self._send_json(400, {"ok": False, "error": "지원하지 않는 action입니다. action은 'open'만 허용됩니다."})
            return
        target = payload.get("target")
        if not isinstance(target, str) or target not in ALL_TARGETS:
            self._send_json(400, {"ok": False, "error": "허용 목록에 없는 대상입니다.", "allowed_targets": list(ALL_TARGETS)})
            return
        try:
            result = launch_target(target)
            self._send_json(200, {"ok": True, **result})
        except FileNotFoundError as exc:
            self._send_json(404, {"ok": False, "error": str(exc), "target": target})
        except Exception as exc:
            log(f"launch failed for {target}: {exc}")
            self._send_json(500, {"ok": False, "error": f"{target} 실행 중 오류가 발생했습니다: {exc}", "target": target})


class BridgeServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def open_dashboard_later(url: str, delay: float = 0.8) -> None:
    def _open() -> None:
        try:
            webbrowser.open(url, new=2)
        except Exception:
            pass
    threading.Timer(delay, _open).start()


def print_banner(port: int) -> None:
    print()
    print("  +--------------------------------------------------------------+")
    print("  |            J.A.R.V.I.S. HOLODESK  ·  LOCAL BRIDGE             |")
    print("  +--------------------------------------------------------------+")
    print(f"  |  Listening : http://{HOST}:{port}                      |")
    print(f"  |  HUD       : {HUD_URL}")
    print("  |  Telemetry : CPU / RAM / DISK / BATTERY every ~4s             |")
    print("  |  Actions   : " + ", ".join(ALL_TARGETS))
    print("  |  Stop      : Ctrl+C  (or just close this window)              |")
    print("  +--------------------------------------------------------------+")
    if DRY_RUN:
        print("  DRY-RUN mode: app launches are simulated, nothing will be opened.\n")
    else:
        print("  대시보드가 기본 브라우저에서 열립니다...\n")


def main() -> int:
    global DRY_RUN, PORT
    parser = argparse.ArgumentParser(description="J.A.R.V.I.S. HOLODESK local PC bridge")
    parser.add_argument("--port", type=int, default=PORT, help="port to listen on (default 8765)")
    parser.add_argument("--no-browser", action="store_true", help="do not open the HUD in the browser")
    parser.add_argument("--dry-run", action="store_true", help="simulate app launches without opening anything")
    args = parser.parse_args()

    PORT = args.port
    if args.dry_run:
        DRY_RUN = True
    if os.environ.get("JARVIS_NO_BROWSER"):
        args.no_browser = True

    # Prime psutil's CPU delta counter so the first /stats request already has a value.
    try:
        psutil.cpu_percent(interval=0.08)
    except Exception:
        pass

    try:
        server = BridgeServer((HOST, PORT), BridgeHandler)
    except OSError as exc:
        log(f"{HOST}:{PORT} 주소를 사용할 수 없습니다 ({exc}).")
        log("이미 브리지가 실행 중이라면 이 창은 닫아도 됩니다. 대시보드를 엽니다.")
        if not args.no_browser and not DRY_RUN:
            try:
                webbrowser.open(HUD_URL, new=2)
            except Exception:
                pass
        return 0

    print_banner(PORT)
    if not args.no_browser and not DRY_RUN:
        open_dashboard_later(HUD_URL)

    try:
        server.serve_forever(poll_interval=0.25)
    except KeyboardInterrupt:
        print("\n  [J.A.R.V.I.S.] 브리지를 종료합니다. 좋은 하루 되세요, 선생님.")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
