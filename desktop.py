"""PinForge — desktop application.

Runs the configurator in a native window (Edge WebView2 via pywebview) with the
local backend (server.py) embedded on a private localhost port, and exposes
native Windows file/folder dialogs to the UI.
"""
import base64
import mimetypes
import os
import sys
import threading

import webview

import server

APP_NAME = "PinForge"
DATA_DIR = os.path.join(os.environ.get("LOCALAPPDATA", os.path.expanduser("~")), "ESP32Configurator")


class DesktopApi:
    """Methods callable from JavaScript as window.pywebview.api.<name>()."""

    def __init__(self):
        self._window = None

    def open_cfg(self):
        r = self._window.create_file_dialog(
            webview.FileDialog.OPEN,
            file_types=("ESP32 configuration (*.esp32cfg;*.json)", "All files (*.*)"))
        if not r:
            return None
        path = r[0]
        with open(path, encoding="utf-8-sig") as f:  # tolerate a BOM (files saved by Notepad)
            return {"path": path, "name": os.path.basename(path), "content": f.read()}

    def save_file(self, name, content, is_base64=False):
        ext = os.path.splitext(name)[1].lower()
        types = {
            ".esp32cfg": ("ESP32 configuration (*.esp32cfg)",),
            ".csv": ("CSV file (*.csv)",),
            ".zip": ("ZIP archive (*.zip)",),
        }.get(ext, ()) + ("All files (*.*)",)
        r = self._window.create_file_dialog(webview.FileDialog.SAVE, save_filename=name, file_types=types)
        if not r:
            return None
        path = r if isinstance(r, str) else r[0]
        data = base64.b64decode(content) if is_base64 else content.encode("utf-8")
        with open(path, "wb") as f:
            f.write(data)
        return path

    def choose_folder(self, start=""):
        start = start if start and os.path.isdir(start) else os.path.expanduser("~")
        r = self._window.create_file_dialog(webview.FileDialog.FOLDER, directory=start)
        return r[0] if r else None

    def open_folder(self, path):
        if path and os.path.isdir(path):
            os.startfile(path)
            return True
        return False


def main():
    mimetypes.add_type("application/javascript", ".js")
    mimetypes.add_type("text/css", ".css")
    httpd = server._make_server(0)          # random free port, 127.0.0.1 only
    httpd.daemon_threads = True
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{httpd.server_address[1]}/"

    api = DesktopApi()
    api._window = webview.create_window(
        APP_NAME, url, js_api=api, width=1480, height=920, min_size=(1000, 650),
        background_color="#12171d", text_select=True)
    os.makedirs(DATA_DIR, exist_ok=True)
    # private_mode=False + storage_path keeps the autosaved configuration between runs
    webview.start(private_mode=False, storage_path=DATA_DIR, debug="--debug" in sys.argv)
    httpd.shutdown()


if __name__ == "__main__":
    main()
