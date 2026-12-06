// Orderable ESP32-S3 parts. Choosing one sets flash/PSRAM defaults (the pinout is the same QFN56 die).
// Suffixes (ESP32-S3 Series Datasheet v2.2 §1.1): F = in-package flash, N/H + size = flash MB (normal/high temp),
// R/RH + size = in-package PSRAM MB (RH = high temp). R2 = quad PSRAM, R8/R16 = octal PSRAM. V = 1.8 V VDD_SPI.
// "(EOL)" = end of life per the current Espressif datasheet / user guide.
'use strict';

const S3_PARTS = [
  // ---- bare chips (ESP32-S3 Series Datasheet v2.2, Table 1-1) ----
  { id: 'esp32s3', group: 'Chip', name: 'ESP32-S3', flash: 'external', psram: 'none', sys: { psram: 'none' }, note: 'No in-package flash/PSRAM — external flash on GPIO27–32 (VDD_SPI 3.3 V or 1.8 V)' },
  { id: 'esp32s3r2', group: 'Chip', name: 'ESP32-S3R2 (EOL)', flash: 'external', psram: '2 MB quad', sys: { psram: 'quad' }, note: 'EOL — replaced by ESP32-S3RH2. GPIO26 (SPICS1) used by PSRAM' },
  { id: 'esp32s3rh2', group: 'Chip', name: 'ESP32-S3RH2', flash: 'external', psram: '2 MB quad', sys: { psram: 'quad' }, note: 'High-temp (105 °C) PSRAM. GPIO26 (SPICS1) used by PSRAM' },
  { id: 'esp32s3r8', group: 'Chip', name: 'ESP32-S3R8', flash: 'external', psram: '8 MB octal', sys: { psram: 'octal' }, note: 'GPIO26 + GPIO33–37 used by octal PSRAM' },
  { id: 'esp32s3r8v', group: 'Chip', name: 'ESP32-S3R8V (EOL)', flash: 'external (1.8 V)', psram: '8 MB octal', sys: { psram: 'octal' }, note: 'EOL. GPIO26 + GPIO33–37 used by octal PSRAM; 1.8 V VDD_SPI: external flash must be 1.8 V, GPIO47/48 are 1.8 V' },
  { id: 'esp32s3r16v', group: 'Chip', name: 'ESP32-S3R16V', flash: 'external (1.8 V)', psram: '16 MB octal', sys: { psram: 'octal' }, note: 'GPIO26 + GPIO33–37 used by octal PSRAM; 1.8 V VDD_SPI: external flash must be 1.8 V, GPIO47/48 are 1.8 V' },
  { id: 'esp32s3fn8', group: 'Chip', name: 'ESP32-S3FN8', flash: '8 MB quad', psram: 'none', sys: { flashMode: 'qio', flashSize: '8MB', psram: 'none' } },
  { id: 'esp32s3fh4r2', group: 'Chip', name: 'ESP32-S3FH4R2', flash: '4 MB quad', psram: '2 MB quad', sys: { flashMode: 'qio', flashSize: '4MB', psram: 'quad' }, note: 'GPIO26 (SPICS1) used by PSRAM' },
  // ---- modules ----
  // ESP32-S3-WROOM-1/1U Datasheet v1.8, Table 1-1: all quad flash; R2 = quad PSRAM, R8/R16V = octal PSRAM.
  // [suffix, flash MB, PSRAM MB, 1.8 V VDD_SPI]
  ...[['N4', 4, 0], ['N8', 8, 0], ['N16', 16, 0], ['H4', 4, 0], ['N4R2', 4, 2], ['N8R2', 8, 2], ['N16R2', 16, 2],
      ['N4R8', 4, 8], ['N8R8', 8, 8], ['N16R8', 16, 8], ['N16R16VA', 16, 16, true]].map(([v, f, r, lv]) => ({
    id: 'wroom1-' + v.toLowerCase(), group: 'Module', name: 'ESP32-S3-WROOM-1-' + v,
    flash: `${f} MB quad${lv ? ' (1.8 V)' : ''}`, psram: r ? `${r} MB ${r >= 8 ? 'octal' : 'quad'}` : 'none',
    sys: { flashMode: 'qio', flashSize: f + 'MB', psram: r >= 8 ? 'octal' : r === 2 ? 'quad' : 'none' },
    note: [v === 'H4' ? 'High-temp (105 °C) flash' : '',
           r >= 8 ? 'IO35–37 (module pins) are wired to the octal PSRAM — not usable' : '',
           lv ? '1.8 V VDD_SPI: GPIO47/48 are 1.8 V' : ''].filter(Boolean).join('; '),
  })),
  // ESP32-S3-WROOM-2 Datasheet v1.7: octal flash + octal PSRAM, 1.8 V (ESP32-S3R8V / R16V inside).
  { id: 'wroom2-n16r8v', group: 'Module', name: 'ESP32-S3-WROOM-2-N16R8V (EOL)', flash: '16 MB octal', psram: '8 MB octal', sys: { flashMode: 'opi', flashSize: '16MB', psram: 'octal' }, note: 'EOL. Octal flash + PSRAM, 1.8 V: GPIO33–37 internal (not on module pins), GPIO47/48 are 1.8 V' },
  { id: 'wroom2-n32r8v', group: 'Module', name: 'ESP32-S3-WROOM-2-N32R8V (EOL)', flash: '32 MB octal', psram: '8 MB octal', sys: { flashMode: 'opi', flashSize: '32MB', psram: 'octal' }, note: 'EOL. Octal flash + PSRAM, 1.8 V: GPIO33–37 internal (not on module pins), GPIO47/48 are 1.8 V' },
  { id: 'wroom2-n32r16v', group: 'Module', name: 'ESP32-S3-WROOM-2-N32R16V', flash: '32 MB octal', psram: '16 MB octal', sys: { flashMode: 'opi', flashSize: '32MB', psram: 'octal' }, note: 'Octal flash + PSRAM, 1.8 V: GPIO33–37 internal (not on module pins), GPIO47/48 are 1.8 V' },
  // ESP32-S3-MINI-1/1U Datasheet v1.7: N8 = ESP32-S3FN8, N4R2 = ESP32-S3FH4R2.
  { id: 'mini1-n8', group: 'Module', name: 'ESP32-S3-MINI-1-N8', flash: '8 MB quad', psram: 'none', sys: { flashMode: 'qio', flashSize: '8MB', psram: 'none' }, note: 'ESP32-S3FN8 inside' },
  { id: 'mini1-n4r2', group: 'Module', name: 'ESP32-S3-MINI-1-N4R2', flash: '4 MB quad', psram: '2 MB quad', sys: { flashMode: 'qio', flashSize: '4MB', psram: 'quad' }, note: 'ESP32-S3FH4R2 inside; module pin IO26 is wired to the PSRAM — not usable' },
  // ---- dev boards ----
  // ESP32-S3-DevKitC-1 user guide v1.0 / v1.1 (esp-dev-kits). The same configs apply to the DevKitC-1U (ext. antenna) boards.
  // PlatformIO has a single Espressif ID for all DevKitC-1 variants (its defaults = N8); sys below sets flash/PSRAM.
  { id: 'devkitc1-n8', group: 'Board', name: 'ESP32-S3-DevKitC-1-N8 (EOL)', flash: '8 MB quad', psram: 'none', pioBoard: 'esp32-s3-devkitc-1', sys: { flashMode: 'qio', flashSize: '8MB', psram: 'none' }, note: 'WROOM-1-N8. RGB LED: GPIO38 (v1.1) / GPIO48 (v1.0)' },
  { id: 'devkitc1-n8r2', group: 'Board', name: 'ESP32-S3-DevKitC-1-N8R2 (EOL)', flash: '8 MB quad', psram: '2 MB quad', pioBoard: 'esp32-s3-devkitc-1', sys: { flashMode: 'qio', flashSize: '8MB', psram: 'quad' }, note: 'WROOM-1-N8R2. RGB LED: GPIO38 (v1.1) / GPIO48 (v1.0)' },
  { id: 'devkitc1-n8r8', group: 'Board', name: 'ESP32-S3-DevKitC-1-N8R8', flash: '8 MB quad', psram: '8 MB octal', pioBoard: 'esp32-s3-devkitc-1', sys: { flashMode: 'qio', flashSize: '8MB', psram: 'octal' }, note: 'WROOM-1-N8R8: GPIO35–37 used by octal PSRAM. RGB LED: GPIO38 (v1.1) / GPIO48 (v1.0)' },
  { id: 'devkitc1-n16r8', group: 'Board', name: 'ESP32-S3-DevKitC-1-N16R8', flash: '16 MB quad', psram: '8 MB octal', pioBoard: 'esp32-s3-devkitc-1', sys: { flashMode: 'qio', flashSize: '16MB', psram: 'octal' }, note: 'WROOM-1-N16R8: GPIO35–37 used by octal PSRAM. RGB LED: GPIO38 (v1.1) / GPIO48 (v1.0)' },
  { id: 'devkitc1-n16r8v', group: 'Board', name: 'ESP32-S3-DevKitC-1-N16R8V (EOL)', flash: '16 MB octal', psram: '8 MB octal', pioBoard: 'esp32-s3-devkitc-1', sys: { flashMode: 'opi', flashSize: '16MB', psram: 'octal' }, note: 'WROOM-2-N16R8V (1.8 V): GPIO35–37 used by flash/PSRAM, GPIO47/48 are 1.8 V' },
  { id: 'devkitc1-n32r8v', group: 'Board', name: 'ESP32-S3-DevKitC-1-N32R8V (EOL)', flash: '32 MB octal', psram: '8 MB octal', pioBoard: 'esp32-s3-devkitc-1', sys: { flashMode: 'opi', flashSize: '32MB', psram: 'octal' }, note: 'WROOM-2-N32R8V (1.8 V): GPIO35–37 used by flash/PSRAM, GPIO47/48 are 1.8 V' },
  { id: 'devkitc1-n32r16v', group: 'Board', name: 'ESP32-S3-DevKitC-1-N32R16V', flash: '32 MB octal', psram: '16 MB octal', pioBoard: 'esp32-s3-devkitc-1', sys: { flashMode: 'opi', flashSize: '32MB', psram: 'octal' }, note: 'WROOM-2-N32R16V (1.8 V): GPIO35–37 used by flash/PSRAM, GPIO47/48 are 1.8 V. RGB LED: GPIO38 (v1.1) / GPIO48 (v1.0)' },
  { id: 'devkitm1-n8', group: 'Board', name: 'ESP32-S3-DevKitM-1 (MINI-1-N8)', flash: '8 MB quad', psram: 'none', pioBoard: 'esp32-s3-devkitm-1', sys: { flashMode: 'qio', flashSize: '8MB', psram: 'none' }, note: 'Discontinued (Espressif suggests DevKitC-1-N8R8 instead). MINI-1/1U with ESP32-S3FN8' },
];
// All parts: the S3 list above plus the parts each chip file registers (defineChip({ parts })).
const PARTS = [...S3_PARTS.map(p => Object.assign(p, { chip: "esp32s3" })), ...Object.values(CHIPS).filter(c => c.target !== "esp32s3").flatMap(c => c.parts)];
PARTS.byId = Object.fromEntries(PARTS.map(p => [p.id, p]));

// Chip families shown in the picker; only the S3 has pin data so far.
const FAMILIES = [
  { id: 'esp32s3', name: 'ESP32-S3', desc: 'Dual-core Xtensa LX7 · Wi-Fi + BLE 5 · 45 GPIO · USB OTG' },
  { id: 'esp32', name: 'ESP32', desc: 'Dual-core Xtensa LX6 · Wi-Fi + BT Classic/BLE' },
  { id: 'esp32s2', name: 'ESP32-S2', desc: 'Single-core LX7 · Wi-Fi · USB OTG' },
  { id: 'esp32c3', name: 'ESP32-C3', desc: 'RISC-V · Wi-Fi + BLE 5' },
  { id: 'esp32c6', name: 'ESP32-C6', desc: 'RISC-V · Wi-Fi 6 + BLE 5 + 802.15.4' },
  { id: 'esp32h2', name: 'ESP32-H2', desc: 'RISC-V · BLE 5 + 802.15.4' },
];
FAMILIES.forEach(f => { f.ready = !!CHIPS[f.id]; });

if (typeof module !== 'undefined') module.exports = { PARTS, FAMILIES };
