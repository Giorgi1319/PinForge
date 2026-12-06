// ESP32-S2 (QFN56) chip description, with its modules / dev boards.
// Sources:
//   ESP32-S2 Series Datasheet v1.9 — Tables 1-1 (variants), 2-1 (pin overview), 2-3 (IO MUX), 2-8 (analog),
//     2-14 (chip <-> flash/PSRAM), 3-1/3-3/3-4/3-5 (strapping), 5-6 (ADC ranges)
//     https://www.espressif.com/sites/default/files/documentation/esp32-s2_datasheet_en.pdf
//   ESP32-S2 TRM v1.3, ch. 5 (IO MUX, drive strength)
//   ESP-IDF v6.1: soc/esp32s2 soc_caps.h, adc_channel.h, dac_channel.h, rtc_io_channel.h, uart_pins.h, usb_pins.h,
//     clk_tree_defs.h; esp_hal_*/esp32s2 *_ll.h (RMT/TIMG/I2S/LEDC/TWAI/SPI caps); esp_adc/esp32s2 (line fitting only);
//     Kconfig: esp_system/port/soc/esp32s2, esp_hw_support/port/esp32s2, spi_flash/esp32s2, esp_psram/esp32s2, esp_stdio.
// Notable differences from the S3: 2 UARTs, 1 I2S (std mode only), 4 RMT channels shared between TX and RX
// (64-symbol blocks), ADC oneshot is 13-bit with line-fitting calibration, DAC on GPIO17/18, no USB Serial/JTAG
// (USB console = USB CDC over OTG), no octal flash/PSRAM in IDF, GPIO22–25/47/48 don't exist, GPIO46 input-only.
'use strict';

(() => {
  const DS_CHIP = 'https://www.espressif.com/sites/default/files/documentation/esp32-s2_datasheet_en.pdf';
  const DS_WROOM = 'https://www.espressif.com/sites/default/files/documentation/esp32-s2-wroom_esp32-s2-wroom-i_datasheet_en.pdf';
  const DS_WROVER = 'https://www.espressif.com/sites/default/files/documentation/esp32-s2-wrover_esp32-s2-wrover-i_datasheet_en.pdf';
  const DS_SOLO = 'https://www.espressif.com/sites/default/files/documentation/esp32-s2-solo_esp32-s2-solo-u_datasheet_en.pdf';
  const DS_SOLO2 = 'https://www.espressif.com/sites/default/files/documentation/esp32-s2-solo-2_esp32-s2-solo-2u_datasheet_en.pdf';
  const DS_MINI1 = 'https://www.espressif.com/sites/default/files/documentation/esp32-s2-mini-1_esp32-s2-mini-1u_datasheet_en.pdf';
  const DS_MINI2 = 'https://www.espressif.com/sites/default/files/documentation/esp32-s2-mini-2_esp32-s2-mini-2u_datasheet_en.pdf';
  const UG_DEVKITC1 = 'https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s2/esp32-s2-devkitc-1/user_guide.html';
  const UG_SAOLA1 = 'https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s2/esp32-s2-saola-1/user_guide_v1.2.html';
  const UG_DEVKITM1 = 'https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s2/esp32-s2-devkitm-1/user_guide.html';
  const UG_KALUGA1 = 'https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s2/esp32-s2-kaluga-1/user_guide.html';

  const rng = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const mark = (gpios, reason) => Object.fromEntries(gpios.map(g => [g, reason]));

  // Chip-level in-package memory (Table 2-14): flash CS0 = GPIO29, PSRAM CS1 = GPIO26, shared 27/28/30/31/32
  const PKG_FLASH = mark([27, 28, 29, 30, 31, 32], 'in-package flash');
  const PKG_PSRAM = mark([26, 27, 28, 30, 31, 32], 'in-package PSRAM');
  const PKG_FLASH_PSRAM = { ...PKG_FLASH, 26: 'in-package PSRAM (CS1)' };
  // Modules: WROOM/WROVER/MINI break out IO26 but not GPIO27–32; SOLO/SOLO-2 break out neither 26 nor 27–32.
  const MOD_FLASH = mark(rng(27, 32), 'not on module pins (internal flash)');
  const MOD_PSRAM26 = { ...MOD_FLASH, 26: 'wired to the module PSRAM (CS) — not usable' };
  const SOLO_PINS = { ...mark(rng(27, 32), 'not on module pins (internal flash)'), 26: 'not on module pins (SPICS1)' };

  const q = (f, r) => ({ flashMode: 'qio', flashSize: f + 'MB', psram: r ? 'quad' : 'none' });
  const mod = (id, name, f, r, note) => ({ id, group: 'Module', name, flash: `${f} MB quad`, psram: r ? `${r} MB quad` : 'none', sys: q(f, r), note });

  const parts = [
    // ---- bare chips (Datasheet v1.9, Table 1-1) ----
    { id: 's2-esp32s2', group: 'Chip', name: 'ESP32-S2', flash: 'external', psram: 'none', sys: { flashMode: 'dio', flashSize: '4MB', psram: 'none' }, note: 'No in-package memory — external flash on GPIO27–32 (VDD_SPI 3.3 V or 1.8 V); optional external PSRAM CS on GPIO26' },
    { id: 's2-esp32s2fh2', group: 'Chip', name: 'ESP32-S2FH2 (EOL)', flash: '2 MB quad', psram: 'none', sys: q(2, 0), note: 'EOL. High-temp flash. GPIO27–32 used by in-package flash' },
    { id: 's2-esp32s2fh4', group: 'Chip', name: 'ESP32-S2FH4', flash: '4 MB quad', psram: 'none', sys: q(4, 0), note: 'High-temp (105 °C) flash. GPIO27–32 used by in-package flash' },
    { id: 's2-esp32s2fn4r2', group: 'Chip', name: 'ESP32-S2FN4R2', flash: '4 MB quad', psram: '2 MB quad', sys: q(4, 2), note: 'GPIO26–32 used by in-package flash + PSRAM' },
    { id: 's2-esp32s2r2', group: 'Chip', name: 'ESP32-S2R2', flash: 'external', psram: '2 MB quad', sys: { flashMode: 'dio', flashSize: '4MB', psram: 'quad' }, note: 'In-package PSRAM on GPIO26 (CS1) + shared SPI lines; external flash on GPIO27–32' },
    // ---- modules ----
    mod('s2-wroom', 'ESP32-S2-WROOM (EOL)', 4, 0, 'EOL. ESP32-S2 + 4 MB flash; IO26 broken out'),
    mod('s2-wroom-i', 'ESP32-S2-WROOM-I (EOL)', 4, 0, 'EOL. External antenna connector'),
    mod('s2-wrover', 'ESP32-S2-WROVER (EOL)', 4, 2, 'EOL. IO26 is connected to the PSRAM CS — not usable'),
    mod('s2-wrover-i', 'ESP32-S2-WROVER-I (EOL)', 4, 2, 'EOL. External antenna; IO26 is the PSRAM CS — not usable'),
    mod('s2-solo-n4', 'ESP32-S2-SOLO-N4 (EOL)', 4, 0, 'EOL. IO26 not on module pins'),
    mod('s2-solo-h4', 'ESP32-S2-SOLO-H4 (EOL)', 4, 0, 'EOL. High-temp; IO26 not on module pins'),
    mod('s2-solo-n4r2', 'ESP32-S2-SOLO-N4R2 (EOL)', 4, 2, 'EOL. ESP32-S2R2 inside; IO26 not on module pins'),
    mod('s2-solo2-n4', 'ESP32-S2-SOLO-2-N4', 4, 0, 'Also SOLO-2U (external antenna). IO26 not on module pins'),
    mod('s2-solo2-h4', 'ESP32-S2-SOLO-2-H4 (EOL)', 4, 0, 'EOL (SOLO-2U-H4 still listed). High-temp; IO26 not on module pins'),
    mod('s2-solo2-n4r2', 'ESP32-S2-SOLO-2-N4R2', 4, 2, 'ESP32-S2R2 inside. Also SOLO-2U. IO26 not on module pins'),
    mod('s2-solo2-n8', 'ESP32-S2-SOLO-2-N8 (EOL)', 8, 0, 'EOL. IO26 not on module pins'),
    mod('s2-solo2-n16', 'ESP32-S2-SOLO-2-N16', 16, 0, 'Also SOLO-2U. IO26 not on module pins'),
    mod('s2-mini1-n4', 'ESP32-S2-MINI-1-N4 (NRND)', 4, 0, 'NRND. ESP32-S2FH4 inside; also MINI-1U'),
    mod('s2-mini1-n4r2', 'ESP32-S2-MINI-1-N4R2 (NRND)', 4, 2, 'NRND (MINI-1U-N4R2 EOL). ESP32-S2FN4R2 inside; IO26 used by PSRAM'),
    mod('s2-mini2-n4', 'ESP32-S2-MINI-2-N4', 4, 0, 'ESP32-S2FH4 inside; also MINI-2U'),
    mod('s2-mini2-n4r2', 'ESP32-S2-MINI-2-N4R2', 4, 2, 'ESP32-S2FN4R2 inside; also MINI-2U. IO26 used by PSRAM'),
    // ---- dev boards (esp-dev-kits user guides). PlatformIO has only esp32-s2-saola-1 / esp32-s2-kaluga-1 for Espressif S2 boards.
    { id: 's2-devkitc1-n8r2', group: 'Board', name: 'ESP32-S2-DevKitC-1-N8R2 (SOLO-2)', flash: '8 MB quad', psram: '2 MB quad', pioBoard: 'esp32-s2-saola-1', sys: q(8, 2), note: 'No PlatformIO board — uses esp32-s2-saola-1. Also DevKitC-1U. RGB LED GPIO18, BOOT GPIO0, USB-UART + native USB port (GPIO19/20)' },
    { id: 's2-devkitc1r', group: 'Board', name: 'ESP32-S2-DevKitC-1R (SOLO) (EOL)', flash: '4 MB quad', psram: '2 MB quad', pioBoard: 'esp32-s2-saola-1', sys: q(4, 2), note: 'EOL. Also DevKitC-1RU. RGB LED GPIO18, BOOT GPIO0, USB-UART + native USB port' },
    { id: 's2-saola1r', group: 'Board', name: 'ESP32-S2-Saola-1R (WROVER) (EOL)', flash: '4 MB quad', psram: '2 MB quad', pioBoard: 'esp32-s2-saola-1', sys: q(4, 2), note: 'EOL. Also Saola-1RI (WROVER-I). WS2812 GPIO18, BOOT GPIO0; native USB only on headers' },
    { id: 's2-saola1m', group: 'Board', name: 'ESP32-S2-Saola-1M (WROOM) (EOL)', flash: '4 MB quad', psram: 'none', pioBoard: 'esp32-s2-saola-1', sys: q(4, 0), note: 'EOL. Also Saola-1MI (WROOM-I). WS2812 GPIO18, BOOT GPIO0; native USB only on headers' },
    { id: 's2-devkitm1-n4r2', group: 'Board', name: 'ESP32-S2-DevKitM-1-N4R2 (MINI-2)', flash: '4 MB quad', psram: '2 MB quad', pioBoard: 'esp32-s2-saola-1', sys: q(4, 2), note: 'No PlatformIO board — uses esp32-s2-saola-1. Also DevKitM-1U-N4R2. RGB LED GPIO18, BOOT GPIO0' },
    { id: 's2-devkitm1', group: 'Board', name: 'ESP32-S2-DevKitM-1 (MINI-1) (EOL)', flash: '4 MB quad', psram: 'none', pioBoard: 'esp32-s2-saola-1', sys: q(4, 0), note: 'EOL. Also DevKitM-1U. RGB LED GPIO18, BOOT GPIO0' },
    { id: 's2-devkitm1r', group: 'Board', name: 'ESP32-S2-DevKitM-1R (MINI-1 N4R2) (EOL)', flash: '4 MB quad', psram: '2 MB quad', pioBoard: 'esp32-s2-saola-1', sys: q(4, 2), note: 'EOL. Also DevKitM-1RU. RGB LED GPIO18, BOOT GPIO0' },
    { id: 's2-kaluga1', group: 'Board', name: 'ESP32-S2-Kaluga-1 v1.3 (WROVER) (EOL)', flash: '4 MB quad', psram: '2 MB quad', pioBoard: 'esp32-s2-kaluga-1', sys: q(4, 2), note: 'EOL. RGB LED GPIO45 (jumper), FT2232 USB-UART/JTAG; touch pads on GPIO1–14 (Touch switch OFF); extension boards share I2S, IO1–3/6/11, JTAG 39–42' },
  ];

  const devkitOnboard = { 0: 'BOOT button (to GND)', 18: 'Addressable RGB LED (WS2812)', 43: 'USB-UART bridge (U0TXD)', 44: 'USB-UART bridge (U0RXD)' };
  const partPins = {
    's2-esp32s2fh2': { unavailable: PKG_FLASH, source: DS_CHIP },
    's2-esp32s2fh4': { unavailable: PKG_FLASH, source: DS_CHIP },
    's2-esp32s2fn4r2': { unavailable: PKG_FLASH_PSRAM, source: DS_CHIP },
    's2-esp32s2r2': { unavailable: PKG_PSRAM, source: DS_CHIP },
    's2-wroom': { unavailable: MOD_FLASH, source: DS_WROOM },
    's2-wroom-i': { unavailable: MOD_FLASH, source: DS_WROOM },
    's2-wrover': { unavailable: MOD_PSRAM26, source: DS_WROVER },
    's2-wrover-i': { unavailable: MOD_PSRAM26, source: DS_WROVER },
    's2-solo-n4': { unavailable: SOLO_PINS, source: DS_SOLO },
    's2-solo-h4': { unavailable: SOLO_PINS, source: DS_SOLO },
    's2-solo-n4r2': { unavailable: SOLO_PINS, source: DS_SOLO },
    's2-solo2-n4': { unavailable: SOLO_PINS, source: DS_SOLO2 },
    's2-solo2-h4': { unavailable: SOLO_PINS, source: DS_SOLO2 },
    's2-solo2-n4r2': { unavailable: SOLO_PINS, source: DS_SOLO2 },
    's2-solo2-n8': { unavailable: SOLO_PINS, source: DS_SOLO2 },
    's2-solo2-n16': { unavailable: SOLO_PINS, source: DS_SOLO2 },
    's2-mini1-n4': { unavailable: MOD_FLASH, source: DS_MINI1 },
    's2-mini1-n4r2': { unavailable: MOD_PSRAM26, source: DS_MINI1 },
    's2-mini2-n4': { unavailable: MOD_FLASH, source: DS_MINI2 },
    's2-mini2-n4r2': { unavailable: MOD_PSRAM26, source: DS_MINI2 },
    's2-devkitc1-n8r2': { unavailable: SOLO_PINS, onboard: { ...devkitOnboard, 19: 'Native USB port D−', 20: 'Native USB port D+' }, source: UG_DEVKITC1 },
    's2-devkitc1r': { unavailable: SOLO_PINS, onboard: { ...devkitOnboard, 19: 'Native USB port D−', 20: 'Native USB port D+' }, source: UG_DEVKITC1 },
    's2-saola1r': { unavailable: MOD_PSRAM26, onboard: devkitOnboard, source: UG_SAOLA1 },
    's2-saola1m': { unavailable: MOD_FLASH, onboard: devkitOnboard, source: UG_SAOLA1 },
    's2-devkitm1-n4r2': { unavailable: MOD_PSRAM26, onboard: devkitOnboard, source: UG_DEVKITM1 },
    's2-devkitm1': { unavailable: MOD_FLASH, onboard: devkitOnboard, source: UG_DEVKITM1 },
    's2-devkitm1r': { unavailable: MOD_PSRAM26, onboard: devkitOnboard, source: UG_DEVKITM1 },
    's2-kaluga1': {
      unavailable: MOD_PSRAM26, source: UG_KALUGA1,
      onboard: {
        0: 'BOOT button', 45: 'RGB LED (WS2812, RGB jumper ON)', 43: 'FT2232 USB-UART (TXD)', 44: 'FT2232 USB-UART (RXD)',
        39: 'FT2232 JTAG (MTCK) / extension boards', 40: 'FT2232 JTAG (MTDO) / extension boards',
        41: 'FT2232 JTAG (MTDI) / extension boards', 42: 'FT2232 JTAG (MTMS) / extension boards',
        ...Object.fromEntries(rng(1, 14).map(g => [g, 'Touch pad (Touch switch OFF) / extension boards'])),
      },
    },
  };

  defineChip({
    name: 'ESP32-S2',
    target: 'esp32s2',
    pkg: 'QFN56 (7x7 mm)',
    core: 'Xtensa LX7 single-core 240 MHz · Wi-Fi 4 · USB OTG',
    pins: [
      [1, 'VDDA', null, 'pwr'], [2, 'LNA_IN', null, 'rf'], [3, 'VDD3P3', null, 'pwr'], [4, 'VDD3P3', null, 'pwr'],
      [5, 'GPIO0', 0], [6, 'GPIO1', 1], [7, 'GPIO2', 2], [8, 'GPIO3', 3], [9, 'GPIO4', 4], [10, 'GPIO5', 5],
      [11, 'GPIO6', 6], [12, 'GPIO7', 7], [13, 'GPIO8', 8], [14, 'GPIO9', 9], [15, 'GPIO10', 10], [16, 'GPIO11', 11],
      [17, 'GPIO12', 12], [18, 'GPIO13', 13], [19, 'GPIO14', 14], [20, 'VDD3P3_RTC', null, 'pwr'],
      [21, 'XTAL_32K_P', 15], [22, 'XTAL_32K_N', 16], [23, 'DAC_1', 17], [24, 'DAC_2', 18],
      [25, 'GPIO19', 19], [26, 'GPIO20', 20], [27, 'VDD3P3_RTC_IO', null, 'pwr'], [28, 'GPIO21', 21],
      [29, 'SPICS1', 26], [30, 'VDD_SPI', null, 'pwr'], [31, 'SPIHD', 27], [32, 'SPIWP', 28], [33, 'SPICS0', 29],
      [34, 'SPICLK', 30], [35, 'SPIQ', 31], [36, 'SPID', 32],
      [37, 'GPIO33', 33], [38, 'GPIO34', 34], [39, 'GPIO35', 35], [40, 'GPIO36', 36], [41, 'GPIO37', 37], [42, 'GPIO38', 38],
      [43, 'MTCK', 39], [44, 'MTDO', 40], [45, 'VDD3P3_CPU', null, 'pwr'], [46, 'MTDI', 41], [47, 'MTMS', 42],
      [48, 'U0TXD', 43], [49, 'U0RXD', 44], [50, 'GPIO45', 45], [51, 'VDDA', null, 'pwr'],
      [52, 'XTAL_N', null, 'xtal'], [53, 'XTAL_P', null, 'xtal'], [54, 'VDDA', null, 'pwr'],
      [55, 'GPIO46', 46], [56, 'CHIP_PU', null, 'ctl'],
    ],
    strapping: {
      0: 'Strapping: boot mode (weak pull-up, 1 = SPI boot, 0 = download)',
      45: 'Strapping: VDD_SPI voltage (weak pull-down, 0 = 3.3 V)',
      46: 'Strapping: boot mode / ROM log printing (weak pull-down, must be 0 for download)',
    },
    inputOnly: [46],
    iomux: {
      8: 'SUBSPICS1', 9: 'FSPIHD', 10: 'FSPICS0 / FSPIIO4', 11: 'FSPID / FSPIIO5', 12: 'FSPICLK / FSPIIO6', 13: 'FSPIQ / FSPIIO7', 14: 'FSPIWP / FSPIDQS',
      15: 'U0RTS', 16: 'U0CTS', 17: 'U1TXD', 18: 'U1RXD / CLK_OUT3', 19: 'U1RTS / CLK_OUT2', 20: 'U1CTS / CLK_OUT1',
      33: 'FSPIHD / SPIIO4', 34: 'FSPICS0 / SPIIO5', 35: 'FSPID / SPIIO6', 36: 'FSPICLK / SPIIO7', 37: 'FSPIQ / SPIDQS', 38: 'FSPIWP',
      39: 'MTCK / CLK_OUT3', 40: 'MTDO / CLK_OUT2', 41: 'MTDI / CLK_OUT1', 42: 'MTMS', 43: 'U0TXD / CLK_OUT1', 44: 'U0RXD / CLK_OUT2',
    },
    spi2IomuxPins: { SCLK: 12, MOSI: 11, MISO: 13, CS0: 10 },
    driveDefault: {},   // all pads 20 mA (Datasheet Table 2-1 note 4)
    adc: {
      1: Object.fromEntries(range(10).map(i => [i, i + 1])),
      2: Object.fromEntries(range(10).map(i => [i, i + 11])),
    },
    touch: Object.fromEntries(range(14).map(i => [i + 1, i + 1])),
    rtc: Object.fromEntries(range(22).map(i => [i, i])),
    pinNotes: {
      17: 'GPIO17 is also DAC_1 (8-bit DAC channel 0).',
      18: 'GPIO18 is also DAC_2 (8-bit DAC channel 1). On Espressif DevKits it drives the RGB LED.',
      46: 'GPIO46 is input-only with a fixed pull-down (strapping pin).',
    },
    sysPins: {
      flash: [27, 28, 29, 30, 31, 32], psramCs: 26, octal: null, usb: [19, 20],
      jtag: { MTCK: 39, MTDO: 40, MTDI: 41, MTMS: 42 }, uart0: [43, 44], xtal32k: [15, 16],
    },
    sysOptions: {
      cpu: [['80', '80 MHz'], ['160', '160 MHz'], ['240', '240 MHz']],
      flashMode: [['qio', 'QIO'], ['qout', 'QOUT'], ['dio', 'DIO'], ['dout', 'DOUT']],
      flashFreq: [['20m', '20 MHz'], ['26m', '26 MHz'], ['40m', '40 MHz'], ['80m', '80 MHz']],
      flashSize: [['2MB', '2 MB'], ['4MB', '4 MB'], ['8MB', '8 MB'], ['16MB', '16 MB']],
      psram: [['none', 'None'], ['quad', 'Quad (R2 parts / WROVER) — CS on GPIO26']],
      psramFreq: [['20m', '20 MHz'], ['26m', '26 MHz'], ['40m', '40 MHz'], ['80m', '80 MHz']],
      usb: [['otg', 'USB OTG / USB CDC console'], ['gpio', 'Free as GPIO']],
      console: [['uart0', 'UART0 (GPIO43/44)'], ['usb_cdc', 'USB CDC (native USB)'], ['none', 'None']],
      jtag: [['gpio', 'Not used (GPIO39–42 free)'], ['pads', 'External probe on GPIO39–42']],
      rtcClk: [['int_rc', 'Internal 90 kHz RC'], ['ext_crys', 'External 32.768 kHz crystal (GPIO15/16)'], ['int_8md256', 'Internal 8 MHz / 256']],
    },
    sysDefaults: {
      cpu: '160', flashMode: 'qio', flashSize: '4MB', flashFreq: '80m', psram: 'none', psramFreq: '40m',
      console: 'uart0', usb: 'otg', jtag: 'gpio', rtcClk: 'int_rc', tick: '1000', logLevel: 'info',
    },
    features: {
      adcCali: 'line', ledcClkHz: 80000000, xtalMHz: 40, cores: 1, cpuName: 'Xtensa LX7', pllMHz: 480,
      rtcFreq: { int_rc: '90 kHz', ext_crys: '32.768 kHz', int_8md256: '31.25 kHz' },
      // Datasheet v1.9 Table 5-6 (calibrated effective ranges)
      adcAtten: [['0', '0 dB (0–0.7 V)'], ['2_5', '2.5 dB (0–0.95 V)'], ['6', '6 dB (0–1.2 V)'], ['12', '12 dB (0–2.3 V)']],
    },
    periphs: {
      UART0: PF.uart(0, { TX: 43, RX: 44 }), UART1: PF.uart(1, { TX: 33, RX: 34 }),
      I2C0: PF.i2c(0, { SDA: 8, SCL: 9 }), I2C1: PF.i2c(1, { SDA: 1, SCL: 2 }),
      SPI2: PF.spi(2, 'SPI2 (FSPI)', { SCLK: 12, MOSI: 11, MISO: 13, CS0: 10 }),
      // SPI3: GPIO matrix only, 1-line (no quad), 3 CS. Also used as DMA by ADC continuous mode.
      SPI3: PF.spi(3, 'SPI3 (SPI3)', { SCLK: 36, MOSI: 35, MISO: 37, CS0: 38 }),
      TWAI: PF.twai({ TX: 21, RX: 3 }),
      I2S0: PF.i2s(0, { BCLK: 4, WS: 5, DOUT: 6, DIN: 7 }),
      LEDC: PF.ledc(8, 4, 14),
      ADC1: PF.adc(1, Object.fromEntries(range(10).map(i => [i, i + 1])), '13 bit'),
      ADC2: PF.adc(2, Object.fromEntries(range(10).map(i => [i, i + 11])), '13 bit'),
      // 4 RMT channels in total, each usable as TX *or* RX (TX0–3 and RX0–3 share the same 4 channels):
      // use at most 4 RMT signals. 64-symbol memory blocks (SOC_RMT_MEM_WORDS_PER_CHANNEL 64), 4 x 64 = 256 max.
      RMT: PF.rmt(4, 4, 64, 256),
      GPTIMER: PF.gptimer(4),
      GPIO: PF.gpio(),
    },
    periphOrder: ['SYS', 'GPIO', 'ADC1', 'ADC2', 'LEDC', 'GPTIMER', 'RMT', 'UART0', 'UART1', 'I2C0', 'I2C1', 'SPI2', 'SPI3', 'TWAI', 'I2S0'],
    preferred: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 1, 2, 3, 21, 33, 34, 35, 36, 37, 38, 17, 18, 15, 16, 39, 40, 41, 42, 19, 20, 26, 43, 44, 45, 0, 46],
    pio: { board: 'esp32-s2-saola-1', env: 'esp32-s2' },
    parts,
    partPins,
  });
})();
