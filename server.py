#!/usr/bin/env python3
"""PinForge local backend (Python 3 stdlib only).

Serves the web UI from ./web and offers a small JSON API so the browser can
write generated code straight into a project folder (preserving USER CODE
sections) and run an ESP-IDF build.

Usage: python server.py [--port N] [--no-browser]
"""
import argparse
import json
import mimetypes
import os
import re
import shutil
import socket
import string
import subprocess
import sys
import threading
import urllib.parse
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

VERSION = 1
HERE = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))  # PyInstaller bundle dir when frozen
WEB_DIR = os.path.join(HERE, "web")
DEFAULT_PORT = 8765
IDF_PROFILE = os.environ.get(
    "ESP_IDF_PROFILE", r"C:\Espressif\tools\Microsoft.v6.1.PowerShell_profile.ps1")
IDF_TARGET = "esp32s3"
BUILD_TIMEOUT = 15 * 60
PIO_BUILD_TIMEOUT = 25 * 60
DEFAULT_PIO_ENV = "esp32-s3"
# env vars from an ESP-IDF shell that would confuse PlatformIO's own framework copy
_PIO_DROP_ENV = {"MSYSTEM", "IDF_PATH", "IDF_TOOLS_PATH", "IDF_PYTHON_ENV_PATH",
                 "ESP_IDF_VERSION", "OPENOCD_SCRIPTS"}
BUILD_LOG_LINES = 400
MAX_BODY = 64 * 1024 * 1024

_build_lock = threading.Lock()


class ApiError(Exception):
    pass


# ---------------------------------------------------------------- USER CODE merge
# Same algorithm as CODEGEN.mergeUserCode in web/codegen.js
_MARK_RE = re.compile(r"USER CODE (BEGIN|END) (.+?)\s*(\*/)?\s*$")


def merge_user_code(old_text, new_text):
    """Return (merged_text, preserved) where preserved is True if any non-empty
    user section from old_text was carried into new_text."""
    saved = {}
    cur, buf = None, []
    for line in old_text.split("\n"):
        m = _MARK_RE.search(line)
        if m and m.group(1) == "BEGIN":
            cur, buf = m.group(2), []
            continue
        if m and m.group(1) == "END" and cur == m.group(2):
            saved[cur] = buf
            cur = None
            continue
        if cur is not None:
            buf.append(line)

    out = []
    skip = None
    preserved = False
    for line in new_text.split("\n"):
        m = _MARK_RE.search(line)
        if m and m.group(1) == "BEGIN":
            out.append(line)
            name = m.group(2)
            if name in saved:
                out.extend(saved[name])
                skip = name
                if any(l.strip() for l in saved[name]):
                    preserved = True
            continue
        if m and m.group(1) == "END" and skip == m.group(2):
            skip = None
            out.append(line)
            continue
        if skip is None:
            out.append(line)
    return "\n".join(out), preserved


# ---------------------------------------------------------------- helpers
def _norm(text):
    return text.replace("\r\n", "\n").replace("\r", "\n")


def _require_abs_dir_path(p, field):
    if not isinstance(p, str) or not p.strip():
        raise ApiError(f"'{field}' must be a non-empty string")
    p = os.path.expanduser(p.strip())
    if not os.path.isabs(p):
        raise ApiError(f"'{field}' must be an absolute path: {p}")
    return os.path.normpath(p)


def _check_relpath(rel):
    if not isinstance(rel, str) or not rel:
        raise ApiError("invalid empty file path")
    r = rel.replace("\\", "/")
    if os.path.isabs(rel) or r.startswith("/") or re.match(r"^[A-Za-z]:", r):
        raise ApiError(f"absolute file path not allowed: {rel}")
    parts = r.split("/")
    if ".." in parts or any(p == "" for p in parts):
        raise ApiError(f"invalid file path: {rel}")
    return os.path.join(*parts)


def _pio_exe():
    """Path of the PlatformIO CLI (PIO_EXE env var or the default penv location)."""
    exe = os.environ.get("PIO_EXE")
    if not exe:
        exe = os.path.join(os.path.expanduser("~"), ".platformio", "penv",
                           "Scripts" if os.name == "nt" else "bin",
                           "pio.exe" if os.name == "nt" else "pio")
    return exe


def _toolchain(body):
    tc = body.get("toolchain") or "idf"
    if tc not in ("idf", "pio"):
        raise ApiError("'toolchain' must be 'idf' or 'pio'")
    return tc


def _pio_env_name(body, required=False):
    env = body.get("pioEnv")
    if env is None or env == "":
        return DEFAULT_PIO_ENV if required else None
    if not isinstance(env, str) or not re.fullmatch(r"[A-Za-z0-9_.\-]+", env):
        raise ApiError(f"invalid 'pioEnv': {env!r}")
    return env


def _backup_path(dest):
    cand = dest + ".bak"
    i = 1
    while os.path.exists(cand):
        cand = f"{dest}.bak{i}"
        i += 1
    return cand


def _parse_ini_sections(text):
    """Minimal INI reader: returns [(section, {key: value})] in file order.
    Skips ';'/'#' comment lines, strips inline ' ;' comments, joins
    indented continuation lines."""
    sections, cur, key = [], None, None
    for line in _norm(text).split("\n"):
        stripped = line.strip()
        if not stripped or stripped[0] in ";#":
            continue
        m = re.match(r"^\[([^\]]+)\]", stripped)
        if m and not line[:1].isspace():
            cur = (m.group(1).strip(), {})
            sections.append(cur)
            key = None
            continue
        if cur is None:
            continue
        if line[:1].isspace() and key is not None:
            cur[1][key] = (cur[1][key] + "\n" + stripped).strip()
            continue
        if "=" in stripped:
            k, v = stripped.split("=", 1)
            v = re.split(r"\s;", v, maxsplit=1)[0]
            key = k.strip()
            cur[1][key] = v.strip()
    return sections


def _drive_roots():
    if hasattr(os, "listdrives"):
        try:
            return sorted(os.listdrives())
        except OSError:
            pass
    return [f"{d}:\\" for d in string.ascii_uppercase if os.path.exists(f"{d}:\\")]


# ---------------------------------------------------------------- API handlers
def api_ping(_body=None):
    pio = _pio_exe()
    return {"ok": True, "version": VERSION, "cwd": os.getcwd(),
            "home": os.path.expanduser("~"),
            "pio": pio if os.path.isfile(pio) else None,
            "idfProfile": IDF_PROFILE if os.path.isfile(IDF_PROFILE) else None}


def api_generate(body):
    out_dir = _require_abs_dir_path(body.get("outDir"), "outDir")
    files = body.get("files")
    if not isinstance(files, dict) or not files:
        raise ApiError("'files' must be a non-empty object {relpath: content}")
    # validate everything before touching the disk
    toolchain = _toolchain(body)
    pio_env = _pio_env_name(body, required=True) if toolchain == "pio" else None
    plan = []
    for rel, content in files.items():
        if not isinstance(content, str):
            raise ApiError(f"content of {rel} must be a string")
        plan.append((rel, _check_relpath(rel), _norm(content)))

    os.makedirs(out_dir, exist_ok=True)
    written, unchanged, merged, backed_up = [], [], [], []
    for rel, relos, content in plan:
        dest = os.path.join(out_dir, relos)
        os.makedirs(os.path.dirname(dest) or out_dir, exist_ok=True)
        if os.path.isfile(dest):
            with open(dest, "r", encoding="utf-8", errors="replace", newline="") as f:
                old = _norm(f.read())
            content, preserved = merge_user_code(old, content)
            if preserved:
                merged.append(rel)
            if content == old:
                unchanged.append(rel)
                continue
            # no markers at all -> the user wrote this file: keep a copy first
            if "USER CODE BEGIN" not in old and not rel.lower().endswith(".esp32cfg"):
                bak = _backup_path(dest)
                shutil.copy2(dest, bak)
                backed_up.append(os.path.relpath(bak, out_dir).replace("\\", "/"))
        with open(dest, "w", encoding="utf-8", newline="\n") as f:
            f.write(content)
        written.append(rel)

    sdk_reset = False
    if body.get("resetSdkconfig"):
        name = "sdkconfig" if toolchain == "idf" else f"sdkconfig.{pio_env}"
        sdk = os.path.join(out_dir, name)
        if os.path.isfile(sdk):
            os.replace(sdk, sdk + ".old")
            sdk_reset = True

    return {"ok": True, "outDir": out_dir, "toolchain": toolchain, "written": written,
            "unchanged": unchanged, "merged": merged, "backedUp": backed_up,
            "sdkconfigReset": sdk_reset}


def api_openproject(body):
    path = os.path.abspath(_require_abs_dir_path(body.get("path"), "path"))
    if not os.path.isdir(path):
        raise ApiError(f"not a directory: {path}")
    name = os.path.basename(path.rstrip("\\/")) or path
    parent = os.path.dirname(path)
    if parent == path:
        parent = None

    pio_ini = os.path.join(path, "platformio.ini")
    cmake = os.path.join(path, "CMakeLists.txt")
    ptype, pio_envs, src_dir = "unknown", [], None
    if os.path.isfile(pio_ini):
        ptype = "pio"
        with open(pio_ini, "r", encoding="utf-8-sig", errors="replace") as f:
            sections = _parse_ini_sections(f.read())
        src_dir = "src"
        for sec, kv in sections:
            m = re.fullmatch(r"env:(.+)", sec)
            if m:
                pio_envs.append(m.group(1).strip())
            elif sec == "platformio" and kv.get("src_dir"):
                sd = kv["src_dir"].replace("${PROJECT_DIR}", "").strip().strip("/\\")
                src_dir = sd.replace("\\", "/") or "src"
    elif os.path.isfile(cmake):
        with open(cmake, "r", encoding="utf-8", errors="replace") as f:
            if "project.cmake" in f.read():
                ptype = "idf"
                if os.path.isdir(os.path.join(path, "main")):
                    src_dir = "main"

    cfg_files = []
    with os.scandir(path) as it:
        for e in it:
            try:
                if e.is_file() and e.name.lower().endswith(".esp32cfg"):
                    cfg_files.append(e.name)
            except OSError:
                pass
    cfg_files.sort(key=str.lower)
    cfg = None
    if cfg_files:
        pick = next((c for c in cfg_files if os.path.splitext(c)[0] == name), cfg_files[0])
        with open(os.path.join(path, pick), "r", encoding="utf-8-sig") as f:
            cfg = f.read()

    sources = []
    if src_dir:
        root = os.path.normpath(os.path.join(path, src_dir))
        for dp, dns, fns in os.walk(root):
            dns[:] = sorted(d for d in dns if not d.startswith("."))
            for fn in sorted(fns):
                if len(sources) >= 50:
                    break
                if os.path.splitext(fn)[1].lower() in (".c", ".cpp", ".h"):
                    sources.append(os.path.relpath(os.path.join(dp, fn), path).replace("\\", "/"))
            if len(sources) >= 50:
                break

    return {"ok": True, "path": path, "parent": parent, "name": name, "type": ptype,
            "cfgFiles": cfg_files, "cfg": cfg, "pioEnvs": pio_envs,
            "srcDir": src_dir, "existingSources": sources}


def api_listdir(body):
    path = body.get("path") or ""
    if not isinstance(path, str):
        raise ApiError("'path' must be a string")
    path = path.strip()
    if path == "":
        if os.name == "nt":
            return {"ok": True, "path": "", "parent": None,
                    "dirs": _drive_roots(), "hasCfg": []}
        path = "/"
    path = _require_abs_dir_path(path, "path")
    if os.name == "nt" and re.fullmatch(r"[A-Za-z]:", path):
        path += "\\"
    path = os.path.abspath(path)
    if not os.path.isdir(path):
        raise ApiError(f"not a directory: {path}")
    dirs, cfgs = [], []
    try:
        with os.scandir(path) as it:
            for e in it:
                try:
                    if e.is_dir():
                        dirs.append(e.name)
                    elif e.is_file() and e.name.lower().endswith(".esp32cfg"):
                        cfgs.append(e.name)
                except OSError:
                    pass
    except PermissionError:
        raise ApiError(f"permission denied: {path}")
    parent = os.path.dirname(path)
    if parent == path:  # at a root
        parent = "" if os.name == "nt" else None
    return {"ok": True, "path": path, "parent": parent,
            "dirs": sorted(dirs, key=str.lower), "hasCfg": sorted(cfgs, key=str.lower)}


def api_readfile(body):
    path = _require_abs_dir_path(body.get("path"), "path")
    if not path.lower().endswith(".esp32cfg"):
        raise ApiError("only .esp32cfg files can be read")
    if not os.path.isfile(path):
        raise ApiError(f"file not found: {path}")
    with open(path, "r", encoding="utf-8-sig") as f:
        return {"ok": True, "path": path, "content": f.read()}


def _ps_quote(s):
    return "'" + s.replace("'", "''") + "'"


def _run_build(cmd, cwd, env, timeout):
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    try:
        p = subprocess.run(cmd, cwd=cwd, env=env, stdout=subprocess.PIPE,
                           stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
                           timeout=timeout, creationflags=flags)
        rc, raw, extra = p.returncode, p.stdout, ""
    except subprocess.TimeoutExpired as e:
        rc, raw = -1, e.output or b""
        extra = f"\n*** build timed out after {timeout // 60} minutes ***"
    except FileNotFoundError:
        raise ApiError(f"{cmd[0]} not found")
    text = _norm(raw.decode("utf-8", errors="replace")) + extra
    lines = text.rstrip("\n").split("\n")
    log = "\n".join(lines[-BUILD_LOG_LINES:])
    return {"ok": rc == 0, "returncode": rc, "log": log}


def _build_pio(body, out_dir):
    if not os.path.isfile(os.path.join(out_dir, "platformio.ini")):
        raise ApiError(f"no platformio.ini in {out_dir} - generate the project first")
    exe = _pio_exe()
    if not os.path.isfile(exe):
        raise ApiError(f"PlatformIO not found: {exe} (install PlatformIO or set PIO_EXE)")
    cmd = [exe, "run", "-d", out_dir]
    env_name = _pio_env_name(body)
    if env_name:
        cmd += ["-e", env_name]
    env = {k: v for k, v in os.environ.items() if k.upper() not in _PIO_DROP_ENV}
    if not _build_lock.acquire(blocking=False):
        raise ApiError("a build is already running")
    try:
        return _run_build(cmd, out_dir, env, PIO_BUILD_TIMEOUT)
    finally:
        _build_lock.release()


def api_build(body):
    out_dir = _require_abs_dir_path(body.get("outDir"), "outDir")
    if not os.path.isdir(out_dir):
        raise ApiError(f"project folder does not exist: {out_dir}")
    if _toolchain(body) == "pio":
        return _build_pio(body, out_dir)
    if not os.path.isfile(os.path.join(out_dir, "CMakeLists.txt")):
        raise ApiError(f"no CMakeLists.txt in {out_dir} - generate the project first")
    if not os.path.isfile(IDF_PROFILE):
        raise ApiError(f"ESP-IDF profile not found: {IDF_PROFILE} (set ESP_IDF_PROFILE)")
    if not _build_lock.acquire(blocking=False):
        raise ApiError("a build is already running")
    try:
        script = (f". {_ps_quote(IDF_PROFILE)}; "
                  f"Set-Location -LiteralPath {_ps_quote(out_dir)}; "
                  f"if (-not (Test-Path build)) {{ idf.py set-target {IDF_TARGET} }}; "
                  f"idf.py build; exit $LASTEXITCODE")
        env = {k: v for k, v in os.environ.items() if k.upper() != "MSYSTEM"}
        cmd = ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script]
        return _run_build(cmd, out_dir, env, BUILD_TIMEOUT)
    finally:
        _build_lock.release()


ROUTES_POST = {
    "/api/ping": api_ping,
    "/api/generate": api_generate,
    "/api/listdir": api_listdir,
    "/api/readfile": api_readfile,
    "/api/build": api_build,
    "/api/openproject": api_openproject,
}


# ---------------------------------------------------------------- HTTP
class Handler(BaseHTTPRequestHandler):
    server_version = "PinForge/1"

    def log_message(self, fmt, *args):
        sys.stderr.write("[%s] %s\n" % (self.log_date_time_string(), fmt % args))

    def _send(self, code, data, ctype, extra_headers=None):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (extra_headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def _json(self, code, obj):
        self._send(code, json.dumps(obj).encode("utf-8"), "application/json; charset=utf-8")

    def do_GET(self):
        path = urllib.parse.urlsplit(self.path).path
        if path == "/api/ping":
            return self._json(200, api_ping())
        if path.startswith("/api/"):
            return self._json(404, {"ok": False, "error": "unknown endpoint"})
        self._static(path)

    do_HEAD = do_GET

    def do_POST(self):
        path = urllib.parse.urlsplit(self.path).path
        fn = ROUTES_POST.get(path)
        if fn is None:
            return self._json(404, {"ok": False, "error": "unknown endpoint"})
        try:
            length = int(self.headers.get("Content-Length") or 0)
            if length > MAX_BODY:
                raise ApiError("request too large")
            raw = self.rfile.read(length) if length else b""
            try:
                body = json.loads(raw.decode("utf-8")) if raw else {}
            except ValueError:
                raise ApiError("invalid JSON body")
            if not isinstance(body, dict):
                raise ApiError("JSON body must be an object")
            self._json(200, fn(body))
        except ApiError as e:
            self._json(400, {"ok": False, "error": str(e)})
        except OSError as e:
            self._json(400, {"ok": False, "error": f"{type(e).__name__}: {e}"})
        except Exception as e:  # noqa: BLE001
            self._json(500, {"ok": False, "error": f"{type(e).__name__}: {e}"})

    def _static(self, urlpath):
        rel = urllib.parse.unquote(urlpath).lstrip("/")
        if rel == "" or rel.endswith("/"):
            rel += "index.html"
        root = os.path.realpath(WEB_DIR)
        target = os.path.realpath(os.path.join(root, *[p for p in rel.replace("\\", "/").split("/") if p]))
        if os.path.commonpath([root, target]) != root:
            return self._send(403, b"Forbidden", "text/plain")
        if os.path.isdir(target):
            target = os.path.join(target, "index.html")
        if not os.path.isfile(target):
            return self._send(404, b"Not found", "text/plain")
        ctype = mimetypes.guess_type(target)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json"):
            ctype += "; charset=utf-8"
        with open(target, "rb") as f:
            data = f.read()
        self._send(200, data, ctype)


def _make_server(port):
    last = None
    for p in range(port, port + 50):
        try:
            return ThreadingHTTPServer(("127.0.0.1", p), Handler)
        except OSError as e:
            last = e
    raise SystemExit(f"no free port in {port}..{port + 49}: {last}")


def main():
    ap = argparse.ArgumentParser(description="PinForge local backend")
    ap.add_argument("--port", type=int, default=DEFAULT_PORT)
    ap.add_argument("--no-browser", action="store_true")
    args = ap.parse_args()

    mimetypes.add_type("application/javascript", ".js")
    mimetypes.add_type("text/css", ".css")
    mimetypes.add_type("image/svg+xml", ".svg")
    if not os.path.isdir(WEB_DIR):
        print(f"warning: web folder not found: {WEB_DIR}", file=sys.stderr)

    httpd = _make_server(args.port)
    httpd.daemon_threads = True
    url = f"http://127.0.0.1:{httpd.server_address[1]}/"
    print(f"PinForge running at {url}  (Ctrl+C to stop)", flush=True)
    if not args.no_browser:
        threading.Timer(0.5, lambda: webbrowser.open(url)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nstopping")
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
