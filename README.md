# PinForge

**PinForge** is a desktop pin and peripheral configurator for Espressif ESP32 chips, in the spirit of STM32CubeMX.
Pick a chip, module or dev board, assign pins, set up peripherals and system clocks, and generate a
ready-to-build **ESP-IDF v6.x** project for **ESP-IDF** or **PlatformIO**. Your own code survives
regeneration.

> **Status:** early version, under active development. Every supported chip's generated code
> compiles cleanly with ESP-IDF v6.1. It has not yet been tested on real hardware for every chip and
> peripheral combination. See the [Roadmap](#roadmap) for what's planned next.

![Pinout & Configuration view](docs/screenshots/05_pinout.png)

---

## How it works

### 1. Choose the toolchain

Every launch starts here: an **ESP-IDF** project (`idf.py`, sources in `main/`) or a **PlatformIO**
project (`platformio.ini`, `framework = espidf`, sources in `src/`). You can also continue your last
session.

![Start screen: toolchain](docs/screenshots/01_start_toolchain.png)

### 2. New project or existing folder

Start from scratch, or open a project folder you already have. Its configuration is restored, and
any code you wrote is kept.

![Start screen: new or open](docs/screenshots/02_start_new_or_open.png)

### 3. Pick the chip, module or dev board

Pick a chip family, then the exact chip, module or Espressif dev board. The part decides the
flash/PSRAM settings and which GPIOs are actually available.

![Chip, module and board picker](docs/screenshots/03_chip_picker.png)

The same picker for the ESP32-C6:

![ESP32-C6 parts](docs/screenshots/04_chip_picker_c6.png)

### 4. Assign pins and configure peripherals

Enable a peripheral in the tree on the left and its pins are placed automatically, or click any pin
on the chip and choose a signal. Give pins labels such as `STATUS_LED`, and set each peripheral's
parameters in the middle panel. Errors and warnings are listed at the bottom.

![Pinout and peripheral configuration](docs/screenshots/05_pinout.png)

Clicking a pin shows every signal it can carry, with a filter:

![Pin signal menu](docs/screenshots/06_pin_menu.png)

### 5. Clock & System

The clock tree, plus CPU frequency, RTC clock, flash, PSRAM, USB, console and JTAG settings. These
settings decide which pins are reserved.

![Clock & System](docs/screenshots/07_clock_system.png)

### 6. Project Manager

The project name, location and toolchain. **Generate Code** writes the project; **Build** runs
`idf.py build` or `pio run` and shows the log.

![Project Manager](docs/screenshots/08_project_manager.png)

### 7. Code Preview

Preview every generated file before it is written. Your own code goes between the
`USER CODE BEGIN/END` markers.

![Code Preview](docs/screenshots/09_code_preview.png)

### 8. Report

A summary of the pins and peripherals, exportable as CSV.

![Report](docs/screenshots/10_report.png)

---

## Features

- **Start screen:** choose **ESP-IDF** or **PlatformIO**, then start a new project or open an existing
  project folder, then pick the chip, module or dev board.
- **Pinout view:** an interactive drawing of the chip package.
  - Click a pin to give it a signal, or enable a peripheral and its pins are assigned automatically.
  - Pins are colour-coded as free, assigned, warning, error, reserved or power.
  - Pins used by flash/PSRAM, USB, the console, JTAG or the 32 kHz crystal are reserved automatically.
  - Pins a module or board doesn't break out are greyed out.
  - On-board parts are labelled: LEDs, the BOOT button and the USB-UART bridge.
- **Peripheral configuration:** baud rates, bus speeds, SPI/I2C devices, PWM timers, ADC attenuation,
  timers and more, with validation (missing pins, strapping pins, input-only pins, clock limits,
  ADC2 vs Wi-Fi, RMT memory and others).
- **Clock & System:** CPU frequency, RTC clock source, flash mode/speed/size, PSRAM, USB mode,
  console output, JTAG and log level.
- **Project Manager:** project name, location, toolchain, PlatformIO board/env, and **Build** right
  from the app (`idf.py build` or `pio run`).
- **Code Preview:** see every generated file before writing it.
- **Report:** a pin and peripheral summary, with CSV export.
- **USER CODE sections:** code between `/* USER CODE BEGIN x */` and `/* USER CODE END x */` is kept
  when you regenerate. Existing files you wrote yourself are backed up as `.bak` before they are replaced.
- **Desktop app:** a native window with Open/Save/folder dialogs. The last session is autosaved.

## Supported chips

| Family | Package drawn | Parts included |
|---|---|---|
| ESP32-S3 | QFN56 | ESP32-S3 chips (R2/R8/R8V/R16V/FN8/FH4R2), WROOM-1/1U, WROOM-2, MINI-1, DevKitC-1, DevKitM-1 |
| ESP32 | QFN48 | D0WD-V3, D0WDR2-V3, U4WDH, WROOM-32E/32UE, WROVER-E/IE, MINI-1, PICO parts, DevKitC V4, PICO kits, WROVER-KIT |
| ESP32-S2 | QFN56 | ESP32-S2 chips, WROOM, WROVER, SOLO, SOLO-2, MINI-1/2, DevKitC-1, DevKitM-1, Saola-1, Kaluga-1 |
| ESP32-C3 | QFN32 | ESP32-C3 chips (FH4/FN4/FH4X/FH8X…), WROOM-02/02U, MINI-1/1U, DevKitM-1, DevKitC-02, LCDkit, RUST-2 |
| ESP32-C6 | QFN40 | ESP32-C6 / C6FH4 / C6FH8, WROOM-1/1U, MINI-1/1U, DevKitC-1, DevKitM-1 |

Peripherals are offered as far as each chip has them:
- GPIO: output, input and interrupt.
- Communication: UART, I2C (with device handles), SPI (with devices), TWAI (CAN 2.0) and I2S (standard mode).
- Timing: LEDC PWM, RMT and general-purpose timers.
- ADC: oneshot mode with calibration.

Chip and board data comes from Espressif datasheets, module and dev-kit user guides, and the ESP-IDF
v6.1 source (`soc_caps`, Kconfig).

## Requirements

- Windows 10/11 with Microsoft Edge WebView2 (preinstalled on Windows 11).
- To build generated projects, install at least one of:
  - **ESP-IDF v6.1** (Espressif Installation Manager).
  - **PlatformIO** (VS Code extension) with the `espressif32` platform **7.1 or newer**, which bundles ESP-IDF 6.1.
- To run from source: Python 3.10+.

## Getting started

### Run the app

Start `dist\PinForge\PinForge.exe`, or the **PinForge** shortcut on
the Desktop.

### Workflow

1. **Start screen:** choose the toolchain, then *New project* or *Open existing folder*, then the
   chip, module or board.
2. **Pinout & Configuration:** enable peripherals in the left tree, or click pins on the chip.
   Give pins labels; they become `#define LABEL_PIN` in `board_pins.h`.
3. **Clock & System:** set CPU, flash, PSRAM, USB and console. These settings decide which pins are reserved.
4. **Project Manager:** check the location, then press **Generate Code** and optionally **Build**.
5. Open the folder in VS Code (or use `idf.py flash monitor` / `pio run -t upload`) and write your code
   inside the USER CODE sections.

### Generated project

| ESP-IDF | PlatformIO |
|---|---|
| `main/main.c`, `main/periph_init.c/.h`, `main/board_pins.h`, `main/CMakeLists.txt` | the same files in `src/` |
| `CMakeLists.txt`, `sdkconfig.defaults` | `CMakeLists.txt`, `sdkconfig.defaults`, `platformio.ini` |
| `<project>.esp32cfg` (the configuration; open it again later) | same |

The generated code uses the current ESP-IDF v6 drivers: `i2c_master`, `spi_master`, `adc_oneshot`,
`gptimer`, `esp_twai`, `i2s_std`, `rmt_tx/rx` and `ledc`.

## Running from source

```powershell
python -m venv .venv
.venv\Scripts\pip install pywebview pyinstaller
.venv\Scripts\python desktop.py            # desktop window (--debug opens dev tools)
.venv\Scripts\python server.py             # or the same UI in a browser at http://127.0.0.1:8765
```

Build the Windows executable and the Desktop shortcut:

```powershell
powershell -ExecutionPolicy Bypass -File build_exe.ps1
```

If ESP-IDF isn't in the default location, set `ESP_IDF_PROFILE` to the path of your ESP-IDF
PowerShell profile script.

## Project layout

```
desktop.py          desktop window (pywebview) + native dialogs
server.py           local backend: writes projects, merges USER CODE, runs builds
build_exe.ps1       PyInstaller packaging
web/
  index.html, style.css, app.js   user interface
  chip_common.js                  chip framework: defineChip() + peripheral factories
  chip_<target>.js                one file per chip (pins, peripherals, options, parts)
  parts.js, part_pins.js          ESP32-S3 modules and boards
  model.js                        reserved pins and validation
  codegen.js                      ESP-IDF / PlatformIO code generator
  selftest.html                   generates a project with every peripheral, for build tests
docs/screenshots/   images used in this README (regenerate: .venv\Scripts\python tools\make_screenshots.py)
```

## Adding a chip

1. Create `web/chip_<target>.js` that calls `defineChip({...})`. The fields are documented at the top
   of `web/chip_common.js`; `web/chip_esp32s3.js` is a complete example. Put the chip's modules and
   boards in `parts` / `partPins`.
2. Add a `<script>` line for it in `web/index.html` and `web/selftest.html`. The family appears on the
   start screen automatically.
3. Test it. Open
   `http://127.0.0.1:8765/selftest.html?chip=<target>&out=<folder>`,
   which enables every peripheral, checks for errors and writes the project. Then run `idf.py build`
   in that folder. Add `&only=I2S0,TWAI` to test only certain peripherals on small chips.

## Roadmap

The project is being actively developed. Planned and possible future work:

**More chips**
- ESP32-H2, ESP32-C5, ESP32-C61 and ESP32-P4.
- More third-party boards (Seeed XIAO, Adafruit Feather/QT Py, M5Stack, LilyGO and others) with
  their own pin maps.

**More peripherals and features**
- MCPWM (motor control), PCNT (pulse counter), touch sensors, DAC, SDMMC / SD card, USB device
  (TinyUSB), Ethernet, and LP/RTC peripherals.
- Wi-Fi and Bluetooth setup (station/AP, BLE) as generated code.
- Partition table editor and OTA layout.
- Second TWAI controller (ESP32-C6) and the remaining I2S modes (PDM, TDM).
- Power and sleep configuration (light/deep sleep, wake-up sources).

**Workflow**
- Flash and serial monitor from inside the app.
- Board-level pin views (module and dev-kit footprints, not only the bare chip).
- A more detailed, chip-accurate clock tree.
- Project templates and example snippets.
- macOS and Linux builds, plus an installer.
- Testing on real hardware for every supported chip.

Suggestions and bug reports are welcome.
