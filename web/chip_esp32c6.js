// ESP32-C6 (QFN40 5x5) chip description.
// Sources:
//   ESP32-C6 Series Datasheet v1.6 — Tables 1-1 (variants), 2-1/2-2 (Pin Overview QFN40/QFN32), 2-4/2-5 (IO MUX),
//   2-7 (LP IO MUX), 2-9 (Analog Functions), 2-10/2-11 (Peripheral Pin Assignment), 2-16 (flash pins),
//   3-1..3-7 (Strapping), 5-6 (ADC ranges) — https://www.espressif.com/sites/default/files/documentation/esp32-c6_datasheet_en.pdf
//   ESP-IDF v6.1: soc/esp32c6/include/soc/soc_caps.h, adc_channel.h, rtc_io_channel.h, uart_pins.h, clk_tree_defs.h;
//   esp_hal_gpspi/esp32c6/include/soc/spi_pins.h; esp_hal_rmt/.../rmt_ll.h (2 TX + 2 RX, 48 words/ch);
//   esp_hal_timg/.../timg_ll.h (2 GPTIMERs); esp_hal_i2s/.../i2s_ll.h (1 I2S); esp_system/port/soc/esp32c6/Kconfig.cpu;
//   spi_flash/esp32c6/Kconfig.flash_freq; esp_hw_support/port/esp32c6/Kconfig.rtc; esp_adc/esp32c6/include/adc_cali_schemes.h.
// Not offered: LP UART (fixed GPIO5/4), LP I2C (fixed GPIO6/7), second TWAI controller (generator handles one 'TWAI').
// The drawing is the QFN40 die (GPIO0–13, 15–30). QFN32 variants (ESP32-C6FH4/FH8, MINI-1) have GPIO14 instead of
// GPIO10/11 and no GPIO24–30; GPIO14 cannot be drawn on the QFN40 package.
'use strict';

(() => {
  const DS_CHIP = 'https://www.espressif.com/sites/default/files/documentation/esp32-c6_datasheet_en.pdf';
  const DS_WROOM1 = 'https://www.espressif.com/sites/default/files/documentation/esp32-c6-wroom-1_wroom-1u_datasheet_en.pdf';
  const DS_MINI1 = 'https://www.espressif.com/sites/default/files/documentation/esp32-c6-mini-1_mini-1u_datasheet_en.pdf';
  const UG_DEVKITC1 = 'https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32c6/esp32-c6-devkitc-1/user_guide.html';
  const UG_DEVKITM1 = 'https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32c6/esp32-c6-devkitm-1/user_guide.html';

  const mark = (gpios, reason) => Object.fromEntries(gpios.map(g => [g, reason]));
  // QFN40 + external flash in a module: GPIO24–26/28–30 = SPI0/1 flash bus, GPIO27 = VDD_SPI (flash supply)
  const MOD_FLASH = Object.assign(mark([24, 25, 26, 28, 29, 30], 'not on module pins (flash)'), mark([27], 'VDD_SPI — flash power (internal to module)'));
  // QFN32 (in-package flash): GPIO10/11 and GPIO24–30 do not exist
  const QFN32 = Object.assign(mark([10, 11], 'does not exist on QFN32 (ESP32-C6FH4/FH8)'), mark([24, 25, 26, 27, 28, 29, 30], 'does not exist on QFN32 (in-package flash)'));
  const QFN32_NOTE = 'QFN32 die (in-package flash): no GPIO10/11 or GPIO24–30; adds GPIO14 (not shown on the QFN40 drawing)';

  // Module variant lists (WROOM-1/1U Datasheet v1.4 Tables 1-1/1-2; MINI-1/1U Datasheet v1.5 Tables 1-1/1-2)
  const wroom1 = [['N4', 4], ['N8', 8], ['N16', 16]].flatMap(([v, f]) => ['', 'U'].map(u => ({
    id: `c6-wroom1${u.toLowerCase()}-${v.toLowerCase()}`, group: 'Module', name: `ESP32-C6-WROOM-1${u}-${v}`,
    flash: `${f} MB quad (external, in module)`, psram: 'none', sys: { flashMode: 'qio', flashSize: f + 'MB', psram: 'none' },
    note: u ? 'External antenna connector' : 'PCB antenna',
  })));
  const mini1 = [['N4', 4, ''], ['H4', 4, 'High-temp (105 °C)'], ['H8', 8, 'High-temp (105 °C)']].flatMap(([v, f, n]) => ['', 'U'].map(u => ({
    id: `c6-mini1${u.toLowerCase()}-${v.toLowerCase()}`, group: 'Module', name: `ESP32-C6-MINI-1${u}-${v}`,
    flash: `${f} MB quad (in-package)`, psram: 'none', sys: { flashMode: 'qio', flashSize: f + 'MB', psram: 'none' },
    note: [u ? 'External antenna connector' : 'PCB antenna', n, QFN32_NOTE].filter(Boolean).join('; '),
  })));

  const parts = [
    // ---- bare chips (Datasheet v1.6, Table 1-1) ----
    { id: 'c6-esp32c6', group: 'Chip', name: 'ESP32-C6 (QFN40)', flash: 'external', psram: 'none', sys: { flashMode: 'dio', flashSize: '4MB', psram: 'none' }, note: 'No in-package flash — external flash on GPIO24–26/28–30, powered from VDD_SPI (GPIO27)' },
    { id: 'c6-esp32c6fh4', group: 'Chip', name: 'ESP32-C6FH4 (QFN32)', flash: '4 MB quad', psram: 'none', sys: { flashMode: 'qio', flashSize: '4MB', psram: 'none' }, note: 'High-temp in-package flash. ' + QFN32_NOTE },
    { id: 'c6-esp32c6fh8', group: 'Chip', name: 'ESP32-C6FH8 (QFN32)', flash: '8 MB quad', psram: 'none', sys: { flashMode: 'qio', flashSize: '8MB', psram: 'none' }, note: 'High-temp in-package flash. ' + QFN32_NOTE },
    // ---- modules ----
    ...wroom1, ...mini1,
    // ---- dev boards (esp-dev-kits user guides; PlatformIO ids verified on docs.platformio.org) ----
    { id: 'c6-devkitc1-n8', group: 'Board', name: 'ESP32-C6-DevKitC-1-N8 (WROOM-1-N8)', flash: '8 MB quad', psram: 'none', pioBoard: 'esp32-c6-devkitc-1', sys: { flashMode: 'qio', flashSize: '8MB', psram: 'none' }, note: 'RGB LED GPIO8, BOOT GPIO9, USB-UART on GPIO16/17, native USB on GPIO12/13' },
    { id: 'c6-devkitm1-n4', group: 'Board', name: 'ESP32-C6-DevKitM-1-N4 (MINI-1-N4)', flash: '4 MB quad', psram: 'none', pioBoard: 'esp32-c6-devkitm-1', sys: { flashMode: 'qio', flashSize: '4MB', psram: 'none' }, note: 'RGB LED GPIO8, BOOT GPIO9, USB-UART on GPIO16/17, native USB on GPIO12/13. GPIO14 is on header J1 but cannot be shown on the QFN40 drawing' },
  ];

  const partPins = {
    'c6-esp32c6fh4': { unavailable: QFN32, source: DS_CHIP },
    'c6-esp32c6fh8': { unavailable: QFN32, source: DS_CHIP },
  };
  wroom1.forEach(p => { partPins[p.id] = { unavailable: MOD_FLASH, source: DS_WROOM1 }; });
  mini1.forEach(p => { partPins[p.id] = { unavailable: QFN32, source: DS_MINI1 }; });
  const devkitOnboard = { 8: 'Addressable RGB LED (WS2812)', 9: 'BOOT button (to GND)', 16: 'USB-UART bridge RX←TX (U0TXD)', 17: 'USB-UART bridge TX→RX (U0RXD)', 12: 'USB-C (native USB D-)', 13: 'USB-C (native USB D+)' };
  partPins['c6-devkitc1-n8'] = { unavailable: MOD_FLASH, onboard: devkitOnboard, source: UG_DEVKITC1 };
  partPins['c6-devkitm1-n4'] = { unavailable: QFN32, onboard: devkitOnboard, source: UG_DEVKITM1 };

  defineChip({
    name: 'ESP32-C6',
    target: 'esp32c6',
    pkg: 'QFN40 (5x5 mm)',
    core: 'RISC-V single-core 160 MHz · Wi-Fi 6 · BLE 5 · 802.15.4',
    pins: [
      [1, 'ANT', null, 'rf'], [2, 'VDDA3P3', null, 'pwr'], [3, 'VDDA3P3', null, 'pwr'], [4, 'CHIP_PU', null, 'ctl'], [5, 'VDDPST1', null, 'pwr'],
      [6, 'XTAL_32K_P', 0], [7, 'XTAL_32K_N', 1], [8, 'GPIO2', 2], [9, 'GPIO3', 3], [10, 'MTMS', 4],
      [11, 'MTDI', 5], [12, 'MTCK', 6], [13, 'MTDO', 7], [14, 'GPIO8', 8], [15, 'GPIO9', 9],
      [16, 'GPIO10', 10], [17, 'GPIO11', 11], [18, 'GPIO12', 12], [19, 'GPIO13', 13], [20, 'SPICS0', 24],
      [21, 'SPIQ', 25], [22, 'SPIWP', 26], [23, 'VDD_SPI', 27], [24, 'SPIHD', 28], [25, 'SPICLK', 29],
      [26, 'SPID', 30], [27, 'GPIO15', 15], [28, 'VDDPST2', null, 'pwr'], [29, 'U0TXD', 16], [30, 'U0RXD', 17],
      [31, 'SDIO_CMD', 18], [32, 'SDIO_CLK', 19], [33, 'SDIO_DATA0', 20], [34, 'SDIO_DATA1', 21], [35, 'SDIO_DATA2', 22],
      [36, 'SDIO_DATA3', 23], [37, 'VDDA1', null, 'pwr'], [38, 'XTAL_N', null, 'xtal'], [39, 'XTAL_P', null, 'xtal'], [40, 'VDDA2', null, 'pwr'],
    ],
    strapping: {
      4: 'Strapping: SDIO slave sampling edge (MTMS, floating) — only matters for SDIO slave',
      5: 'Strapping: SDIO slave driving edge (MTDI, floating) — only matters for SDIO slave',
      8: 'Strapping: boot mode / ROM log (floating; must be HIGH for download boot)',
      9: 'Strapping: boot mode (weak pull-up, 1 = SPI boot, 0 = download) — BOOT button',
      15: 'Strapping: JTAG source select (only if EFUSE_JTAG_SEL_ENABLE is burnt; no internal pull)',
    },
    iomux: {
      2: 'FSPIQ', 4: 'MTMS / FSPIHD', 5: 'MTDI / FSPIWP', 6: 'MTCK / FSPICLK', 7: 'MTDO / FSPID',
      16: 'U0TXD / FSPICS0', 17: 'U0RXD / FSPICS1',
      18: 'SDIO_CMD / FSPICS2', 19: 'SDIO_CLK / FSPICS3', 20: 'SDIO_DATA0 / FSPICS4', 21: 'SDIO_DATA1 / FSPICS5',
      22: 'SDIO_DATA2', 23: 'SDIO_DATA3',
      24: 'SPICS0', 25: 'SPIQ', 26: 'SPIWP', 28: 'SPIHD', 29: 'SPICLK', 30: 'SPID',
    },
    // SPI2 IO MUX set (spi_pins.h): CS0 is GPIO16 = U0TXD, so defaults below use the GPIO matrix instead.
    spi2IomuxPins: { SCLK: 6, MOSI: 7, MISO: 2, CS0: 16 },
    driveDefault: { 12: '40 mA', 13: '40 mA' },
    adc: { 1: { 0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6 } },
    touch: {},
    // LP IO (SOC_RTCIO_PIN_COUNT 8): LP_GPIO0–7 = GPIO0–7, deep-sleep wake pins
    rtc: { 0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7 },
    pinNotes: {
      0: 'GPIO0 is XTAL_32K_P — also used by an external 32 kHz oscillator (RTC clock "ext_osc").',
      27: 'GPIO27 is VDD_SPI — the supply output for external flash; usable only if flash is powered externally.',
    },
    sysPins: {
      flash: [24, 25, 26, 27, 28, 29, 30], psramCs: null, octal: null, usb: [12, 13],
      jtag: { MTCK: 6, MTDO: 7, MTDI: 5, MTMS: 4 }, uart0: [16, 17], xtal32k: [0, 1],
    },
    sysOptions: {
      cpu: [['80', '80 MHz'], ['120', '120 MHz'], ['160', '160 MHz']],
      flashMode: [['qio', 'QIO'], ['qout', 'QOUT'], ['dio', 'DIO'], ['dout', 'DOUT']],
      flashFreq: [['20m', '20 MHz'], ['40m', '40 MHz'], ['80m', '80 MHz']],
      flashSize: [['2MB', '2 MB'], ['4MB', '4 MB'], ['8MB', '8 MB'], ['16MB', '16 MB']],
      psram: [['none', 'None']],
      psramFreq: [['80m', '—']],
      usb: [['serial_jtag', 'USB Serial/JTAG (default)'], ['gpio', 'Free as GPIO']],
      console: [['usb_serial_jtag', 'USB Serial/JTAG'], ['uart0', 'UART0 (GPIO16/17)'], ['none', 'None']],
      jtag: [['usb', 'Over USB (no pins)'], ['pads', 'Pins GPIO4–7 (needs eFuse)']],
      rtcClk: [['int_rc', 'Internal 136 kHz RC'], ['ext_crys', 'External 32.768 kHz crystal (GPIO0/1)'], ['ext_osc', 'External 32 kHz oscillator (GPIO0)']],
    },
    sysDefaults: {
      cpu: '160', flashMode: 'qio', flashSize: '4MB', flashFreq: '80m', psram: 'none', psramFreq: '80m',
      console: 'usb_serial_jtag', usb: 'serial_jtag', jtag: 'usb', rtcClk: 'int_rc', tick: '1000', logLevel: 'info',
    },
    features: {
      adcCali: 'curve', ledcClkHz: 80000000, xtalMHz: 40, cores: 1, cpuName: 'RISC-V', pllMHz: 480,
      rtcFreq: { int_rc: '136 kHz', ext_crys: '32.768 kHz', ext_osc: '32 kHz' },
      adcAtten: [['0', '0 dB (0–1.0 V)'], ['2_5', '2.5 dB (0–1.3 V)'], ['6', '6 dB (0–1.9 V)'], ['12', '12 dB (0–3.3 V)']],
    },
    periphs: {
      UART0: PF.uart(0, { TX: 16, RX: 17 }), UART1: PF.uart(1, { TX: 2, RX: 3 }),
      I2C0: PF.i2c(0, { SDA: 22, SCL: 23 }),
      SPI2: PF.spi(2, 'SPI2 (GP-SPI2)', { SCLK: 19, MOSI: 18, MISO: 20, CS0: 21 }),
      TWAI: PF.twai({ TX: 0, RX: 1 }),
      I2S0: PF.i2s(0, { BCLK: 4, WS: 5, DOUT: 6, DIN: 7 }),
      LEDC: PF.ledc(6, 4, 20),
      ADC1: PF.adc(1, { 0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6 }),
      // 4 x 48-word blocks: TX ch0-1, RX ch2-3; a channel may borrow following blocks (max 192). No RMT DMA on C6.
      RMT: PF.rmt(2, 2, 48, 192),
      GPTIMER: PF.gptimer(2),
      GPIO: PF.gpio(),
    },
    periphOrder: ['SYS', 'GPIO', 'ADC1', 'LEDC', 'GPTIMER', 'RMT', 'UART0', 'UART1', 'I2C0', 'SPI2', 'TWAI', 'I2S0'],
    preferred: [18, 19, 20, 21, 22, 23, 10, 11, 2, 3, 0, 1, 4, 5, 6, 7, 15, 8, 9, 12, 13, 16, 17],
    pio: { board: 'esp32-c6-devkitc-1', env: 'esp32-c6' },
    parts,
    partPins,
  });
})();
