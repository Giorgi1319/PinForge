// ESP32-C3 (QFN32 5x5) chip description.
// Sources:
//   ESP32-C3 Series Datasheet v2.5 — Tables 1-1 (variants), 2-1 (Pin Overview), 2-4 (IO MUX), 2-6 (Analog
//   Functions), 2-12 (flash pins), 3-1/3-3 (Strapping) — https://www.espressif.com/sites/default/files/documentation/esp32-c3_datasheet_en.pdf
//   ESP-IDF v6.1: soc/esp32c3/include/soc/soc_caps.h, adc_channel.h, uart_pins.h, clk_tree_defs.h;
//   esp_hal_gpspi/esp32c3/include/soc/spi_pins.h; esp_hal_rmt/.../rmt_ll.h (2 TX + 2 RX, 48 words/ch);
//   esp_hal_timg/.../timg_ll.h (2 GPTIMERs); esp_system/port/soc/esp32c3/Kconfig.cpu; spi_flash/esp32c3/Kconfig.flash_freq;
//   esp_hw_support/port/esp32c3/Kconfig.rtc; esp_adc/esp32c3/include/adc_cali_schemes.h (curve fitting).
// ADC2 (single channel, GPIO5) is intentionally omitted: IDF v6.1 refuses ADC2 oneshot on C3 unless
// CONFIG_ADC_ONESHOT_FORCE_USE_ADC2_ON_C3 is set (unstable per errata).
'use strict';

(() => {
  const DS_CHIP = 'https://www.espressif.com/sites/default/files/documentation/esp32-c3_datasheet_en.pdf';
  const DS_WROOM02 = 'https://www.espressif.com/sites/default/files/documentation/esp32-c3-wroom-02_datasheet_en.pdf';
  const DS_MINI1 = 'https://www.espressif.com/sites/default/files/documentation/esp32-c3-mini-1_datasheet_en.pdf';
  const UG_DEVKITM1 = 'https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32c3/esp32-c3-devkitm-1/user_guide.html';
  const UG_DEVKITC02 = 'https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32c3/esp32-c3-devkitc-02/user_guide.html';
  const UG_LCDKIT = 'https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32c3/esp32-c3-lcdkit/user_guide.html';
  const UG_RUST2 = 'https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32c3/esp32-c3-devkit-rust-2/user_guide.html';

  const mark = (gpios, reason) => Object.fromEntries(gpios.map(g => [g, reason]));
  // GPIO11 = VDD_SPI (flash supply), GPIO12-17 = SPI0/1 flash bus
  const PKG_FLASH = Object.assign(mark([11], 'VDD_SPI — powers the in-package flash'), mark([12, 13, 14, 15, 16, 17], 'in-package flash'));
  const NC_FLASH = Object.assign(mark([11], 'VDD_SPI — powers the in-package flash'), mark([12, 13, 14, 15, 16, 17], 'not bonded (NC) on this variant'));
  const MOD_FLASH = Object.assign(mark([11], 'VDD_SPI — flash power (internal to module)'), mark([12, 13, 14, 15, 16, 17], 'not on module pins (flash)'));

  // Module variant lists (WROOM-02/02U Datasheet v1.7 Tables 1-1/1-2; MINI-1/1U Datasheet v2.2 Tables 1-1/1-2)
  const wroom02 = [['N4', 4, ''], ['H4', 4, 'High-temp (105 °C)'], ['N8', 8, '']].flatMap(([v, f, n]) => ['', 'U'].map(u => ({
    id: `c3-wroom02${u.toLowerCase()}-${v.toLowerCase()}`, group: 'Module', name: `ESP32-C3-WROOM-02${u}-${v}`,
    flash: `${f} MB quad (external, in module)`, psram: 'none', sys: { flashMode: 'qio', flashSize: f + 'MB', psram: 'none' },
    note: [u ? 'External antenna connector' : 'PCB antenna', n].filter(Boolean).join('; '),
  })));
  const mini1 = [
    ['N4X', 4, '', 'Recommended; ESP32-C3FH4X (rev v1.1)'], ['H4X', 4, '', 'Recommended; high-temp (105 °C), rev v1.1'],
    ['H8X', 8, '', 'High-temp (105 °C), rev v1.1'], ['N4', 4, ' (NRND)', 'ESP32-C3FH4 (rev v0.4)'],
    ['H4', 4, ' (NRND)', 'High-temp, rev v0.4'], ['H4-AZ', 4, ' (NRND)', 'ESP32-C3FH4AZ, rev v0.4'],
  ].map(([v, f, st, n]) => ({
    id: 'c3-mini1-' + v.toLowerCase(), group: 'Module', name: `ESP32-C3-MINI-1-${v}${st}`,
    flash: `${f} MB quad (in-package)`, psram: 'none', sys: { flashMode: 'qio', flashSize: f + 'MB', psram: 'none' }, note: n,
  }));
  const mini1u = [['N4X', 'Recommended'], ['H4X', 'Recommended; high-temp'], ['N4', 'NRND'], ['H4', 'NRND; high-temp']].map(([v, n]) => ({
    id: 'c3-mini1u-' + v.toLowerCase(), group: 'Module', name: `ESP32-C3-MINI-1U-${v}${/NRND/.test(n) ? ' (NRND)' : ''}`,
    flash: '4 MB quad (in-package)', psram: 'none', sys: { flashMode: 'qio', flashSize: '4MB', psram: 'none' }, note: 'External antenna connector; ' + n,
  }));

  const parts = [
    // ---- bare chips (Datasheet v2.5, Table 1-1) ----
    { id: 'c3-esp32c3', group: 'Chip', name: 'ESP32-C3', flash: 'external', psram: 'none', sys: { flashMode: 'dio', flashSize: '4MB', psram: 'none' }, note: 'No in-package flash — external flash on GPIO12–17, powered from VDD_SPI (GPIO11)' },
    { id: 'c3-esp32c3fn4', group: 'Chip', name: 'ESP32-C3FN4 (EOL)', flash: '4 MB quad', psram: 'none', sys: { flashMode: 'qio', flashSize: '4MB', psram: 'none' }, note: 'EOL. GPIO11–17 used by in-package flash' },
    { id: 'c3-esp32c3fh4', group: 'Chip', name: 'ESP32-C3FH4', flash: '4 MB quad', psram: 'none', sys: { flashMode: 'qio', flashSize: '4MB', psram: 'none' }, note: 'High-temp flash. GPIO11–17 used by in-package flash' },
    { id: 'c3-esp32c3fh4az', group: 'Chip', name: 'ESP32-C3FH4AZ (NRND)', flash: '4 MB quad', psram: 'none', sys: { flashMode: 'qio', flashSize: '4MB', psram: 'none' }, note: 'NRND. 16 GPIOs: pins 19–24 (GPIO12–17) are NC' },
    { id: 'c3-esp32c3fh4x', group: 'Chip', name: 'ESP32-C3FH4X', flash: '4 MB quad', psram: 'none', sys: { flashMode: 'qio', flashSize: '4MB', psram: 'none' }, note: 'Recommended (rev v1.1). 16 GPIOs: pins 19–24 (GPIO12–17) are NC' },
    { id: 'c3-esp32c3fh8x', group: 'Chip', name: 'ESP32-C3FH8X', flash: '8 MB quad', psram: 'none', sys: { flashMode: 'qio', flashSize: '8MB', psram: 'none' }, note: 'Rev v1.1. GPIO11–17 used by in-package flash' },
    // ---- modules ----
    ...wroom02, ...mini1, ...mini1u,
    // ---- dev boards (esp-dev-kits user guides; PlatformIO ids verified on docs.platformio.org) ----
    { id: 'c3-devkitm1', group: 'Board', name: 'ESP32-C3-DevKitM-1 (MINI-1-N4X)', flash: '4 MB quad', psram: 'none', pioBoard: 'esp32-c3-devkitm-1', sys: { flashMode: 'qio', flashSize: '4MB', psram: 'none' }, note: 'DevKitM-1-N4X (the original DevKitM-1 is EOL). RGB LED GPIO8, BOOT GPIO9, USB-UART on GPIO21/20' },
    { id: 'c3-devkitc02', group: 'Board', name: 'ESP32-C3-DevKitC-02 (WROOM-02) (EOL)', flash: '4 MB quad', psram: 'none', pioBoard: 'esp32-c3-devkitc-02', sys: { flashMode: 'qio', flashSize: '4MB', psram: 'none' }, note: 'EOL. RGB LED GPIO8, BOOT GPIO9, USB-UART on GPIO21/20' },
    { id: 'c3-devkitc02u', group: 'Board', name: 'ESP32-C3-DevKitC-02U (WROOM-02U) (EOL)', flash: '4 MB quad', psram: 'none', pioBoard: 'esp32-c3-devkitc-02', sys: { flashMode: 'qio', flashSize: '4MB', psram: 'none' }, note: 'EOL. External antenna. RGB LED GPIO8, BOOT GPIO9, USB-UART on GPIO21/20' },
    { id: 'c3-lcdkit', group: 'Board', name: 'ESP32-C3-LCDkit (MINI-1)', flash: '4 MB quad', psram: 'none', pioBoard: 'esp32-c3-devkitm-1', sys: { flashMode: 'qio', flashSize: '4MB', psram: 'none' }, note: 'No PlatformIO board — uses esp32-c3-devkitm-1. 1.28" GC9A01 LCD, encoder, IR, speaker; native USB on GPIO18/19' },
    { id: 'c3-rust2', group: 'Board', name: 'ESP32-C3-DevKit-RUST-2 (MINI-1)', flash: '4 MB quad', psram: 'none', pioBoard: 'esp32-c3-devkitm-1', sys: { flashMode: 'qio', flashSize: '4MB', psram: 'none' }, note: 'No PlatformIO board — uses esp32-c3-devkitm-1. WS2812 GPIO2, I2C SDA10/SCL8 (IMU + SHTC3); native USB' },
  ];

  const partPins = {
    'c3-esp32c3fn4': { unavailable: PKG_FLASH, source: DS_CHIP },
    'c3-esp32c3fh4': { unavailable: PKG_FLASH, source: DS_CHIP },
    'c3-esp32c3fh8x': { unavailable: PKG_FLASH, source: DS_CHIP },
    'c3-esp32c3fh4az': { unavailable: NC_FLASH, source: DS_CHIP },
    'c3-esp32c3fh4x': { unavailable: NC_FLASH, source: DS_CHIP },
  };
  wroom02.forEach(p => { partPins[p.id] = { unavailable: MOD_FLASH, source: DS_WROOM02 }; });
  [...mini1, ...mini1u].forEach(p => { partPins[p.id] = { unavailable: MOD_FLASH, source: DS_MINI1 }; });
  const devkitOnboard = { 8: 'Addressable RGB LED (WS2812)', 9: 'BOOT button (to GND)', 20: 'USB-UART bridge TX→RX (U0RXD)', 21: 'USB-UART bridge RX←TX (U0TXD)' };
  partPins['c3-devkitm1'] = { unavailable: MOD_FLASH, onboard: devkitOnboard, source: UG_DEVKITM1 };
  partPins['c3-devkitc02'] = { unavailable: MOD_FLASH, onboard: devkitOnboard, source: UG_DEVKITC02 };
  partPins['c3-devkitc02u'] = { unavailable: MOD_FLASH, onboard: devkitOnboard, source: UG_DEVKITC02 };
  partPins['c3-lcdkit'] = {
    unavailable: MOD_FLASH, source: UG_LCDKIT,
    onboard: {
      0: 'LCD SDA (SPI data, GC9A01)', 1: 'LCD SCL (SPI clock)', 2: 'LCD D/C', 3: 'Speaker amplifier enable (NS4150)',
      4: 'IR RX/TX (jumper-selected)', 5: 'LCD backlight', 6: 'Encoder B', 7: 'LCD CS', 8: 'RGB LED (WS2812B)',
      9: 'Encoder push switch (also BOOT)', 10: 'Encoder A', 20: 'UART header (RX)', 21: 'UART header (TX)',
    },
  };
  partPins['c3-rust2'] = {
    unavailable: MOD_FLASH, source: UG_RUST2,
    onboard: {
      2: 'Addressable RGB LED (WS2812)', 7: 'User LED (per pin tables; guide is inconsistent — may be GPIO10)',
      8: 'I2C SCL (ICM-42670-P 0x68, SHTC3 0x70)', 9: 'BOOT button', 10: 'I2C SDA (ICM-42670-P, SHTC3)',
    },
  };

  defineChip({
    name: 'ESP32-C3',
    target: 'esp32c3',
    pkg: 'QFN32 (5x5 mm)',
    core: 'RISC-V single-core 160 MHz · Wi-Fi 4 · BLE 5',
    pins: [
      [1, 'LNA_IN', null, 'rf'], [2, 'VDD3P3', null, 'pwr'], [3, 'VDD3P3', null, 'pwr'], [4, 'XTAL_32K_P', 0],
      [5, 'XTAL_32K_N', 1], [6, 'GPIO2', 2], [7, 'CHIP_EN', null, 'ctl'], [8, 'GPIO3', 3],
      [9, 'MTMS', 4], [10, 'MTDI', 5], [11, 'VDD3P3_RTC', null, 'pwr'], [12, 'MTCK', 6],
      [13, 'MTDO', 7], [14, 'GPIO8', 8], [15, 'GPIO9', 9], [16, 'GPIO10', 10],
      [17, 'VDD3P3_CPU', null, 'pwr'], [18, 'VDD_SPI', 11], [19, 'SPIHD', 12], [20, 'SPIWP', 13],
      [21, 'SPICS0', 14], [22, 'SPICLK', 15], [23, 'SPID', 16], [24, 'SPIQ', 17],
      [25, 'GPIO18', 18], [26, 'GPIO19', 19], [27, 'U0RXD', 20], [28, 'U0TXD', 21],
      [29, 'XTAL_N', null, 'xtal'], [30, 'XTAL_P', null, 'xtal'], [31, 'VDDA', null, 'pwr'], [32, 'VDDA', null, 'pwr'],
    ],
    strapping: {
      2: 'Strapping: boot mode (floating; keep HIGH at reset — recommended pull-up)',
      8: 'Strapping: boot mode / ROM log (floating; must be HIGH for download boot)',
      9: 'Strapping: boot mode (weak pull-up, 1 = SPI boot, 0 = download) — BOOT button',
    },
    iomux: {
      2: 'FSPIQ', 4: 'MTMS / FSPIHD', 5: 'MTDI / FSPIWP', 6: 'MTCK / FSPICLK', 7: 'MTDO / FSPID', 10: 'FSPICS0',
      12: 'SPIHD', 13: 'SPIWP', 14: 'SPICS0', 15: 'SPICLK', 16: 'SPID', 17: 'SPIQ', 20: 'U0RXD', 21: 'U0TXD',
    },
    spi2IomuxPins: { SCLK: 6, MOSI: 7, MISO: 2, CS0: 10 },
    driveDefault: { 2: '10 mA', 3: '10 mA', 4: '10 mA', 5: '10 mA', 18: '40 mA', 19: '40 mA' },
    adc: { 1: { 0: 0, 1: 1, 2: 2, 3: 3, 4: 4 } },
    touch: {},
    // No RTC IO mux on C3 (SOC_RTCIO_PIN_COUNT 0); GPIO0–5 are in the RTC power domain and are the deep-sleep wake pins.
    rtc: { 0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5 },
    pinNotes: {
      5: 'GPIO5 is ADC2_CH0 — ADC2 is not offered (unstable on C3, disabled by default in ESP-IDF).',
      18: 'GPIO18 shows a ~50 µs high-level glitch at power-up.',
    },
    sysPins: {
      flash: [11, 12, 13, 14, 15, 16, 17], psramCs: null, octal: null, usb: [18, 19],
      jtag: { MTCK: 6, MTDO: 7, MTDI: 5, MTMS: 4 }, uart0: [21, 20], xtal32k: [0, 1],
    },
    sysOptions: {
      cpu: [['80', '80 MHz'], ['160', '160 MHz']],
      flashMode: [['qio', 'QIO'], ['qout', 'QOUT'], ['dio', 'DIO'], ['dout', 'DOUT']],
      flashFreq: [['20m', '20 MHz'], ['26m', '26 MHz'], ['40m', '40 MHz'], ['80m', '80 MHz']],
      flashSize: [['2MB', '2 MB'], ['4MB', '4 MB'], ['8MB', '8 MB'], ['16MB', '16 MB']],
      psram: [['none', 'None']],
      psramFreq: [['80m', '—']],
      usb: [['serial_jtag', 'USB Serial/JTAG (default)'], ['gpio', 'Free as GPIO']],
      console: [['usb_serial_jtag', 'USB Serial/JTAG'], ['uart0', 'UART0 (GPIO21/20)'], ['none', 'None']],
      jtag: [['usb', 'Over USB (no pins)'], ['pads', 'Pins GPIO4–7 (needs eFuse)']],
      rtcClk: [['int_rc', 'Internal 136 kHz RC'], ['ext_crys', 'External 32.768 kHz crystal (GPIO0/1)'], ['int_8md256', 'Internal 17.5 MHz / 256'], ['ext_osc', 'External 32 kHz oscillator (GPIO0)']],
    },
    sysDefaults: {
      cpu: '160', flashMode: 'qio', flashSize: '4MB', flashFreq: '80m', psram: 'none', psramFreq: '80m',
      console: 'usb_serial_jtag', usb: 'serial_jtag', jtag: 'usb', rtcClk: 'int_rc', tick: '1000', logLevel: 'info',
    },
    features: {
      adcCali: 'curve', ledcClkHz: 80000000, xtalMHz: 40, cores: 1, cpuName: 'RISC-V', pllMHz: 480,
      rtcFreq: { int_rc: '136 kHz', ext_crys: '32.768 kHz', int_8md256: '68 kHz', ext_osc: '32 kHz' },
    },
    periphs: {
      UART0: PF.uart(0, { TX: 21, RX: 20 }), UART1: PF.uart(1, { TX: 4, RX: 5 }),
      I2C0: PF.i2c(0, { SDA: 10, SCL: 3 }),
      SPI2: PF.spi(2, 'SPI2 (GP-SPI2)', { SCLK: 6, MOSI: 7, MISO: 2, CS0: 10 }),
      TWAI: PF.twai({ TX: 0, RX: 1 }),
      I2S0: PF.i2s(0, { BCLK: 4, WS: 5, DOUT: 6, DIN: 7 }),
      LEDC: PF.ledc(6, 4, 14),
      ADC1: PF.adc(1, { 0: 0, 1: 1, 2: 2, 3: 3, 4: 4 }),
      // 4 x 48-word blocks shared: TX ch0-1, RX ch2-3; a channel may borrow following blocks (max 192)
      RMT: PF.rmt(2, 2, 48, 192),
      GPTIMER: PF.gptimer(2),
      GPIO: PF.gpio(),
    },
    periphOrder: ['SYS', 'GPIO', 'ADC1', 'LEDC', 'GPTIMER', 'RMT', 'UART0', 'UART1', 'I2C0', 'SPI2', 'TWAI', 'I2S0'],
    preferred: [3, 10, 4, 5, 6, 7, 0, 1, 2, 8, 9, 20, 21, 18, 19],
    pio: { board: 'esp32-c3-devkitm-1', env: 'esp32-c3' },
    parts,
    partPins,
  });
})();
