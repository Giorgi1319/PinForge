"""Regenerate docs/screenshots/*.png: runs the desktop app from source, sets up a demo project and
captures the real window. Run: .venv/Scripts/python tools/make_screenshots.py (Windows; keep the window visible)."""
import ctypes, ctypes.wintypes as wt, os, struct, sys, threading, time, zlib, tempfile

ctypes.windll.shcore.SetProcessDpiAwareness(2)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "docs", "screenshots")
sys.path.insert(0, ROOT)
import webview, desktop, server  # noqa: E402

u32, g32, dwm = ctypes.windll.user32, ctypes.windll.gdi32, ctypes.windll.dwmapi


def png(path, w, h, bgra):
    raw = bytearray()
    for y in range(h):
        raw.append(0)
        row = bgra[y * w * 4:(y + 1) * w * 4]
        for x in range(0, len(row), 4):
            raw += bytes((row[x + 2], row[x + 1], row[x]))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    with open(path, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) +
                chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b""))


def grab(hwnd, name):
    r = wt.RECT()
    dwm.DwmGetWindowAttribute(hwnd, 9, ctypes.byref(r), ctypes.sizeof(r))  # extended frame bounds
    w, h = r.right - r.left, r.bottom - r.top
    sdc = u32.GetDC(0); mdc = g32.CreateCompatibleDC(sdc); bmp = g32.CreateCompatibleBitmap(sdc, w, h)
    g32.SelectObject(mdc, bmp); g32.BitBlt(mdc, 0, 0, w, h, sdc, r.left, r.top, 0x00CC0020)

    class BIH(ctypes.Structure):
        _fields_ = [("biSize", wt.DWORD), ("biWidth", wt.LONG), ("biHeight", wt.LONG), ("biPlanes", wt.WORD),
                    ("biBitCount", wt.WORD), ("biCompression", wt.DWORD), ("biSizeImage", wt.DWORD),
                    ("biXPelsPerMeter", wt.LONG), ("biYPelsPerMeter", wt.LONG), ("biClrUsed", wt.DWORD), ("biClrImportant", wt.DWORD)]
    bih = BIH(ctypes.sizeof(BIH), w, -h, 1, 32, 0, 0, 0, 0, 0, 0)
    buf = ctypes.create_string_buffer(w * h * 4)
    g32.GetDIBits(mdc, bmp, 0, h, buf, ctypes.byref(bih), 0)
    g32.DeleteObject(bmp); g32.DeleteDC(mdc); u32.ReleaseDC(0, sdc)
    png(os.path.join(OUT, name + ".png"), w, h, buf.raw)
    print("saved", name, w, h, flush=True)


SETUP = r"""
(() => {
  localStorage.clear();
  useChip('esp32s3');
  S = MODEL.defaultState('esp32s3'); applyPart(S, 'devkitc1-n8r8');
  S.project.name = 'weather_station'; S.project.outDir = 'C:\\Users\\you\\esp';
  ['I2C0', 'UART1', 'SPI2', 'LEDC', 'ADC1', 'GPTIMER', 'RMT'].forEach(enablePeriph);
  setParam('I2C0', 'devices', 'bme280:0x76, oled:0x3C');
  const put = (g, sig, label) => { S.pins[g] = { sig, label, params: {} }; };
  put(2, 'GPIO_Output', 'STATUS_LED'); put(0, 'GPIO_EXTI', 'BOOT_BTN'); put(21, 'GPIO_Input', 'RAIN_SENSOR');
  for (const g in S.pins) if (S.pins[g].sig === 'I2C0_SDA') S.pins[g].label = 'SENSOR_SDA';
  for (const g in S.pins) if (S.pins[g].sig === 'I2C0_SCL') S.pins[g].label = 'SENSOR_SCL';
  undoStack.length = 0; saveLocal();
  selection = { kind: 'periph', id: 'I2C0' };
  W.last = S; hideWelcome(); activateTab('pinout'); renderAll();
  return Object.keys(S.pins).length;
})()
"""


def run(window):
    time.sleep(5)
    hwnd = u32.FindWindowW(None, desktop.APP_NAME)
    u32.SetForegroundWindow(hwnd)
    ev = window.evaluate_js
    print("pins", ev(SETUP), flush=True)
    steps = [
        ("01_start_toolchain", "showWelcome()"),
        ("02_start_new_or_open", "W.tool='idf'; wGo('start')"),
        ("03_chip_picker", "W.family='esp32s3'; W.part='devkitc1-n8r8'; W.name='weather_station'; wGo('part')"),
        ("04_chip_picker_c6", "W.family='esp32c6'; W.part='c6-devkitc1-n8'; renderWelcome()"),
        ("05_pinout", "hideWelcome(); selection={kind:'periph', id:'I2C0'}; activateTab('pinout'); renderAll()"),
        ("06_pin_menu", "(() => { const el = document.querySelector('#chip g[data-no=\"17\"]'); const r = el.getBoundingClientRect(); openMenu(12, r.right + 6, r.top); })()"),
        ("07_clock_system", "closeMenu(); activateTab('clock')"),
        ("08_project_manager", "activateTab('project')"),
        ("09_code_preview", "codeFile='main/periph_init.c'; activateTab('code')"),
        ("10_report", "activateTab('report')"),
    ]
    for name, js in steps:
        ev(js)
        time.sleep(1.2)
        ev("document.getElementById('toast').hidden = true")  # no leftover notifications in the shots
        u32.SetForegroundWindow(hwnd)
        time.sleep(0.3)
        grab(hwnd, name)
    window.destroy()


os.makedirs(OUT, exist_ok=True)
httpd = server._make_server(0); httpd.daemon_threads = True
threading.Thread(target=httpd.serve_forever, daemon=True).start()
api = desktop.DesktopApi()
api._window = webview.create_window(desktop.APP_NAME, f"http://127.0.0.1:{httpd.server_address[1]}/", js_api=api,
                                    width=1360, height=820, x=20, y=20, on_top=True, background_color="#12171d")
webview.start(run, api._window, private_mode=False, storage_path=os.path.join(tempfile.gettempdir(), "esp32cfg_shots"))
