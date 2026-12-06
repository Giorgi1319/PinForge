// Per-part GPIO availability for ESP32-S3 modules / dev boards (and in-package-memory chips).
//   unavailable: GPIOs the user cannot use on this part (not broken out, or wired to flash/PSRAM)
//   onboard:     GPIOs that are usable but already have something connected on the board
// Keys are part ids from parts.js. Bare chips without in-package memory (esp32s3) need no entry.
// GPIO26-32 (SPI0/1 flash bus) are reserved globally by the configurator; they are listed here too
// where the part makes them physically unavailable, the two sets are merged.
//
// Sources (Espressif official):
//   ESP32-S3 Series Datasheet v2.2, Table 1-1 (variants), Table 2-14 (pin mapping chip <-> flash/PSRAM)
//     https://www.espressif.com/sites/default/files/documentation/esp32-s3_datasheet_en.pdf
//   ESP32-S3-WROOM-1/1U Datasheet v1.8, Table 3-1 (pin definitions + notes b, c)
//     https://www.espressif.com/sites/default/files/documentation/esp32-s3-wroom-1_wroom-1u_datasheet_en.pdf
//   ESP32-S3-WROOM-2 Datasheet v1.7, Table 3-1 (pins 28-30 NC, note 2: GPIO47/48 at 1.8 V)
//     https://www.espressif.com/sites/default/files/documentation/esp32-s3-wroom-2_datasheet_en.pdf
//   ESP32-S3-MINI-1/1U Datasheet v1.7, Table 3-1 (IO26 broken out; used by PSRAM only on -N4R2)
//     https://www.espressif.com/sites/default/files/documentation/esp32-s3-mini-1_mini-1u_datasheet_en.pdf
//   ESP32-S3-DevKitC-1 User Guide v1.1 (+ v1.0 initial release): headers J1/J3, RGB LED GPIO38 (v1.1) / GPIO48 (v1.0)
//     https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s3/esp32-s3-devkitc-1/user_guide_v1.1.html
//     https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s3/esp32-s3-devkitc-1/user_guide_v1.0.html
//   ESP32-S3-DevKitM-1 User Guide: headers J1/J3, RGB LED GPIO48
//     https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s3/esp32-s3-devkitm-1/user_guide.html
'use strict';

const PART_PINS = (() => {
  const DS_CHIP = 'https://www.espressif.com/sites/default/files/documentation/esp32-s3_datasheet_en.pdf';
  const DS_WROOM1 = 'https://www.espressif.com/sites/default/files/documentation/esp32-s3-wroom-1_wroom-1u_datasheet_en.pdf';
  const DS_WROOM2 = 'https://www.espressif.com/sites/default/files/documentation/esp32-s3-wroom-2_datasheet_en.pdf';
  const DS_MINI1 = 'https://www.espressif.com/sites/default/files/documentation/esp32-s3-mini-1_mini-1u_datasheet_en.pdf';
  const UG_DEVKITC1 = 'https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s3/esp32-s3-devkitc-1/user_guide_v1.1.html';
  const UG_DEVKITM1 = 'https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s3/esp32-s3-devkitm-1/user_guide.html';

  // gpios -> { gpio: reason }
  const mark = (gpios, reason) => Object.fromEntries(gpios.map(g => [g, reason]));
  const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

  // Chip-level in-package memory (datasheet Table 2-14):
  //   flash: CS0 = GPIO29, CLK/D/Q/WP/HD = GPIO27,28,30,31,32
  //   PSRAM: CS1 = GPIO26 (+ shares GPIO27,28,30,31,32)
  //   octal: DQ4..DQ7 + DQS = GPIO33..37
  const PKG_FLASH = mark([27, 28, 29, 30, 31, 32], 'in-package flash');
  const PKG_QPSRAM = mark([26, 27, 28, 30, 31, 32], 'in-package PSRAM');
  const PKG_OPSRAM = { ...mark([26, 27, 28, 30, 31, 32], 'in-package octal PSRAM'), ...mark(range(33, 37), 'in-package octal PSRAM') };
  const VSPI_18 = { 47: '1.8 V I/O (VDD_SPI = 1.8 V)', 48: '1.8 V I/O (VDD_SPI = 1.8 V)' };

  // WROOM-1 module pins carry GPIO0-21 and GPIO35-48; GPIO26-34 are not on the castellations.
  const wroom1 = octal => ({
    unavailable: {
      ...mark(range(26, 34), 'not on module pins (internal flash/PSRAM)'),
      ...(octal ? mark([35, 36, 37], 'octal PSRAM (not available)') : {}),
    },
    source: DS_WROOM1,
  });

  // WROOM-2: octal flash + octal PSRAM; module pins 28-30 (GPIO35-37) are NC, GPIO26-37 not broken out.
  const wroom2 = () => ({
    unavailable: {
      ...mark(range(26, 32), 'not on module pins (internal flash/PSRAM)'),
      ...mark(range(33, 37), 'octal flash/PSRAM (not on module pins)'),
    },
    onboard: { ...VSPI_18 },
    source: DS_WROOM2,
  });

  // DevKitC-1: headers J1/J3 break out every module GPIO (0-21, 35-48).
  const DEVKITC_ONBOARD = {
    0: 'BOOT button (to GND)',
    19: 'USB D- (ESP32-S3 USB port)',
    20: 'USB D+ (ESP32-S3 USB port)',
    38: 'RGB LED (WS2812) on DevKitC-1 v1.1',
    43: 'USB-UART bridge (U0TXD)',
    44: 'USB-UART bridge (U0RXD)',
    48: 'RGB LED (WS2812) on DevKitC-1 v1.0 (initial release)',
  };
  const devkitc1 = moduleEntry => ({
    unavailable: { ...moduleEntry.unavailable },
    onboard: { ...(moduleEntry.onboard || {}), ...DEVKITC_ONBOARD,
      ...(moduleEntry.onboard && moduleEntry.onboard[48] ? { 48: 'RGB LED (WS2812) on v1.0; 1.8 V I/O' } : {}),
      ...(moduleEntry.onboard && moduleEntry.onboard[47] ? { 47: '1.8 V I/O (VDD_SPI = 1.8 V)' } : {}) },
    source: UG_DEVKITC1,
  });

  const T = {
    // ---- bare chips with in-package memory ----
    esp32s3r2: { unavailable: { ...PKG_QPSRAM }, source: DS_CHIP },
    esp32s3r8: { unavailable: { ...PKG_OPSRAM }, source: DS_CHIP },
    esp32s3r8v: { unavailable: { ...PKG_OPSRAM }, onboard: { ...VSPI_18 }, source: DS_CHIP },
    esp32s3fn8: { unavailable: { ...PKG_FLASH }, source: DS_CHIP },
    esp32s3fh4r2: { unavailable: { ...PKG_FLASH, ...mark([26], 'in-package PSRAM (CS1)') }, source: DS_CHIP },

    // ---- WROOM-1 (quad flash; R2 = quad PSRAM, R8 = octal PSRAM) ----
    'wroom1-n4': wroom1(false),
    'wroom1-n8': wroom1(false),
    'wroom1-n16': wroom1(false),
    'wroom1-n8r2': wroom1(false),
    'wroom1-n16r2': wroom1(false),
    'wroom1-n4r8': wroom1(true),
    'wroom1-n8r8': wroom1(true),
    'wroom1-n16r8': wroom1(true),

    // ---- WROOM-2 (octal flash + octal PSRAM, 1.8 V) ----
    'wroom2-n16r8v': wroom2(),
    'wroom2-n32r8v': wroom2(),

    // ---- MINI-1-N8 (ESP32-S3FN8): every GPIO incl. GPIO26 and GPIO33-37 is on a module pin ----
    'mini1-n8': { unavailable: { ...mark([27, 28, 29, 30, 31, 32], 'in-package flash (not on module pins)') }, source: DS_MINI1 },

    // ---- DevKitM-1 (MINI-1-N8): J1/J3 expose GPIO0-21, 26, 33-48 ----
    'devkitm1-n8': {
      unavailable: { ...mark([27, 28, 29, 30, 31, 32], 'in-package flash (not on headers)') },
      onboard: {
        0: 'BOOT button (to GND)',
        19: 'USB D- (ESP32-S3 USB port)',
        20: 'USB D+ (ESP32-S3 USB port)',
        43: 'USB-UART bridge (U0TXD)',
        44: 'USB-UART bridge (U0RXD)',
        48: 'RGB LED (WS2812)',
      },
      source: UG_DEVKITM1,
    },
  };

  // ---- DevKitC-1 boards (module on board -> same unavailable set) ----
  T['devkitc1-n8'] = devkitc1(T['wroom1-n8']);
  T['devkitc1-n8r2'] = devkitc1(T['wroom1-n8r2']);
  T['devkitc1-n8r8'] = devkitc1(T['wroom1-n8r8']);
  T['devkitc1-n32r8v'] = devkitc1(wroom2()); // WROOM-2-N32R8V: GPIO35-37 headers are not connected

  // ---- parts added by the catalog check (same datasheets) ----
  T.esp32s3rh2 = { unavailable: { ...PKG_QPSRAM }, source: DS_CHIP };
  T.esp32s3r16v = { unavailable: { ...PKG_OPSRAM }, onboard: { ...VSPI_18 }, source: DS_CHIP };
  T['wroom1-h4'] = wroom1(false);
  T['wroom1-n4r2'] = wroom1(false);
  T['wroom1-n16r16va'] = { ...wroom1(true), onboard: { ...VSPI_18 } };
  T['wroom2-n32r16v'] = wroom2();
  T['mini1-n4r2'] = { unavailable: { ...mark([27, 28, 29, 30, 31, 32], 'in-package flash (not on module pins)'), 26: 'in-package PSRAM (CS1)' }, source: DS_MINI1 };
  T['devkitc1-n16r8'] = devkitc1(T['wroom1-n16r8']);
  T['devkitc1-n16r8v'] = devkitc1(wroom2());
  T['devkitc1-n32r16v'] = devkitc1(wroom2());

  return T;
})();

if (typeof module !== 'undefined') module.exports = { PART_PINS };
