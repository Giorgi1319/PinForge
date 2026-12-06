// ESP32 (classic, ESP32-D0WD-V3, QFN48) chip description + its modules / dev boards.
// Sources:
//   ESP32 Series Datasheet v5.3: Table 1-1 (variants), Table 2-1 (Pin Overview), Tables 2-5/2-6 (flash/PSRAM pins),
//     §3 Boot Configurations (strapping), Appendix A (IO_MUX, input-only GPIO34-39, drive strength 2'd2 = 20 mA),
//     ADC characteristics (attenuation ranges)
//     https://www.espressif.com/sites/default/files/documentation/esp32_datasheet_en.pdf
//   ESP-IDF v6.1: soc/esp32/include/soc/{soc_caps.h, adc_channel.h, dac_channel.h, rtc_io_channel.h, uart_pins.h,
//     clk_tree_defs.h}, soc/esp32/register/soc/io_mux_reg.h, esp_hal_gpspi/esp32/include/soc/spi_pins.h,
//     esp_hal_touch_sens/esp32/include/hal/touch_sensor_channel.h, esp_hal_{rmt,timg,ledc,i2s,twai}/esp32 *_ll.h,
//     esp_adc/esp32/include/adc_cali_schemes.h (line fitting only), esp_system/port/soc/esp32/Kconfig.cpu,
//     esp_hw_support/port/esp32/Kconfig.{xtal,rtc}, spi_flash/esp32/Kconfig.flash_freq, esp_psram/esp32/Kconfig.spiram,
//     esp_stdio/Kconfig (no USB console on ESP32).
// Notable differences from the S3: GPIO34-39 input-only without pulls, ADC1 on GPIO32-39, ADC2 shared with Wi-Fi,
// no USB, flash on GPIO6-11, JTAG on strapping pins 12/15, 8 bidirectional RMT channels, LEDC up to 20 bit,
// I2S MCLK only on GPIO0/1/3, flash freq max 80 MHz, max 16 MB flash.
'use strict';

(() => {
  const DS_CHIP = 'https://www.espressif.com/sites/default/files/documentation/esp32_datasheet_en.pdf';
  const DS_WROOM32E = 'https://www.espressif.com/sites/default/files/documentation/esp32-wroom-32e_esp32-wroom-32ue_datasheet_en.pdf';
  const DS_WROVERE = 'https://www.espressif.com/sites/default/files/documentation/esp32-wrover-e_esp32-wrover-ie_datasheet_en.pdf';
  const DS_MINI1 = 'https://www.espressif.com/sites/default/files/documentation/esp32-mini-1_datasheet_en.pdf';
  const DS_PICO = 'https://www.espressif.com/sites/default/files/documentation/esp32-pico-v3_datasheet_en.pdf';
  const DS_PICOMINI02 = 'https://www.espressif.com/sites/default/files/documentation/esp32-pico-mini-02_datasheet_en.pdf';
  const UG_DEVKITC = 'https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32/esp32-devkitc/user_guide.html';
  const UG_DEVKITM1 = 'https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32/esp32-devkitm-1/user_guide.html';
  const UG_PICOKIT1 = 'https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32/esp32-pico-kit-1/user_guide.html';
  const UG_PICODEVKITM2 = 'https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32/esp32-pico-devkitm-2/user_guide.html';
  const UG_WROVERKIT = 'https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32/esp-wrover-kit/user_guide.html';

  const mark = (gpios, reason) => Object.fromEntries(gpios.map(g => [g, reason]));

  // ---------- parts ----------
  // Bare chips (datasheet v5.3 Table 1-1). In-package memory: D0WDR(H)2-V3 = 2 MB PSRAM (CE# on GPIO16, SCLK on SD_CLK);
  // U4WDH = 4 MB flash on GPIO6/7/8/11/16/17 (GPIO9/10 stay free).
  const parts = [
    { id: 'esp32-d0wd-v3', group: 'Chip', name: 'ESP32-D0WD-V3', flash: 'external', psram: 'none', sys: { psram: 'none' }, note: 'QFN48 5x5. External flash on GPIO6–11' },
    { id: 'esp32-d0wdrh2-v3', group: 'Chip', name: 'ESP32-D0WDRH2-V3', flash: 'external', psram: '2 MB quad', sys: { psram: 'quad' }, note: 'In-package 2 MB PSRAM (3.3 V): CE# on GPIO16, clock on SD_CLK — GPIO17 stays free. Replaces D0WDR2-V3' },
    { id: 'esp32-d0wdr2-v3', group: 'Chip', name: 'ESP32-D0WDR2-V3 (EOL)', flash: 'external', psram: '2 MB quad', sys: { psram: 'quad' }, note: 'EOL — upgraded to ESP32-D0WDRH2-V3 (PCN20251001). PSRAM CE# on GPIO16' },
    { id: 'esp32-u4wdh', group: 'Chip', name: 'ESP32-U4WDH', flash: '4 MB quad', psram: 'none', sys: { flashMode: 'dio', flashSize: '4MB', psram: 'none' }, note: 'In-package 4 MB flash (3.3 V) on GPIO6/7/8/11/16/17; GPIO9/10 are free' },
    { id: 'esp32-d0wdq6-v3', group: 'Chip', name: 'ESP32-D0WDQ6-V3 (NRND)', flash: 'external', psram: 'none', sys: { psram: 'none' }, note: 'QFN48 6x6, same pinout. Not recommended for new designs' },
    // ESP32-WROOM-32E / 32UE Datasheet v2.1 Table 1/2 — quad flash, R2 = in-package 2 MB PSRAM (ESP32-D0WDR2-V3)
    ...[['N4', 4, 0], ['N8', 8, 0], ['N16', 16, 0], ['H4', 4, 0], ['H8', 8, 0], ['N4R2', 4, 2], ['N8R2', 8, 2], ['N16R2', 16, 2]].flatMap(([v, f, r]) =>
      ['32E', '32UE'].map(m => ({
        id: `esp32-wroom${m.toLowerCase()}-${v.toLowerCase()}`, group: 'Module', name: `ESP32-WROOM-${m}-${v}`,
        flash: `${f} MB quad`, psram: r ? `${r} MB quad` : 'none',
        sys: { flashMode: 'qio', flashSize: f + 'MB', psram: r ? 'quad' : 'none' },
        note: [m === '32UE' ? 'External antenna (U.FL)' : '', v[0] === 'H' ? 'High-temp (105 °C)' : '',
               r ? 'In-package PSRAM: IO16 not usable' : ''].filter(Boolean).join('; '),
      }))),
    // ESP32-WROVER-E / IE Datasheet v2.4 — R8 = external 8 MB PSRAM (GPIO16 CS, GPIO17 CLK); R2 variants EOL
    ...[['N4R8', 4, 8], ['N8R8', 8, 8], ['N16R8', 16, 8], ['N4R2', 4, 2, true], ['N8R2', 8, 2, true], ['N16R2', 16, 2, true]].flatMap(([v, f, r, eol]) =>
      ['E', 'IE'].map(m => ({
        id: `esp32-wrover${m.toLowerCase()}-${v.toLowerCase()}`, group: 'Module', name: `ESP32-WROVER-${m}-${v}${eol ? ' (EOL)' : ''}`,
        flash: `${f} MB quad`, psram: `${r} MB quad`,
        sys: { flashMode: 'qio', flashSize: f + 'MB', psram: 'quad' },
        note: [m === 'IE' ? 'External antenna (U.FL)' : '', 'GPIO16/17 used by PSRAM (module pins NC)',
               r === 8 ? 'Only 4 MB of the 8 MB PSRAM is directly mapped (rest via himem)' : ''].filter(Boolean).join('; '),
      }))),
    // ESP32-MINI-1 / MINI-1U Datasheet v1.8 — ESP32-U4WDH inside
    ...['MINI-1', 'MINI-1U'].flatMap(m => ['N4', 'H4'].map(v => ({
      id: `esp32-${m.toLowerCase()}-${v.toLowerCase()}`, group: 'Module', name: `ESP32-${m}-${v}`, flash: '4 MB quad', psram: 'none',
      sys: { flashMode: 'dio', flashSize: '4MB', psram: 'none' },
      note: ['ESP32-U4WDH inside: GPIO6/7/8/11/16/17 = in-package flash; GPIO9/10 usable', v === 'H4' ? 'High-temp (105 °C)' : ''].filter(Boolean).join('; '),
    }))),
    // ESP32-PICO SiPs — LGA48 7x7 package, NOT the QFN48 pinout shown here (PICO Series Datasheet v1.5, all NRND)
    { id: 'esp32-pico-v3', group: 'Module', name: 'ESP32-PICO-V3 (NRND)', flash: '4 MB quad', psram: 'none', sys: { flashMode: 'dio', flashSize: '4MB', psram: 'none' }, note: 'SiP, different package/pin numbers (LGA48 7x7). Flash on GPIO6/11; GPIO7–10 and GPIO20 usable; GPIO16/17 not connected' },
    { id: 'esp32-pico-v3-02', group: 'Module', name: 'ESP32-PICO-V3-02 (NRND)', flash: '8 MB quad', psram: '2 MB quad', sys: { flashMode: 'dio', flashSize: '8MB', psram: 'quad' }, note: 'SiP, different package/pin numbers. Flash GPIO6/11, PSRAM GPIO9 (CLK) / GPIO10 (CS); GPIO7/8/20 usable; GPIO16/17 not connected' },
    { id: 'esp32-pico-mini-02', group: 'Module', name: 'ESP32-PICO-MINI-02', flash: '8 MB quad', psram: '2 MB quad', sys: { flashMode: 'dio', flashSize: '8MB', psram: 'quad' }, note: 'ESP32-PICO-V3-02 inside (different package). Flash GPIO6/11, PSRAM GPIO9/10; GPIO7/8/20 usable' },
    // ---- dev boards (esp-dev-kits) ----
    { id: 'esp32-devkitc-32e', group: 'Board', name: 'ESP32-DevKitC-32E (V4)', flash: '4 MB quad', psram: 'none', pioBoard: 'esp32dev', sys: { flashMode: 'qio', flashSize: '4MB', psram: 'none' }, note: 'ESP32-WROOM-32E-N4. BOOT = GPIO0, USB-UART on GPIO1/3, power LED only' },
    { id: 'esp32-devkitc-32ue', group: 'Board', name: 'ESP32-DevKitC-32UE (V4)', flash: '4 MB quad', psram: 'none', pioBoard: 'esp32dev', sys: { flashMode: 'qio', flashSize: '4MB', psram: 'none' }, note: 'ESP32-WROOM-32UE-N4 (U.FL). BOOT = GPIO0, USB-UART on GPIO1/3' },
    { id: 'esp32-devkitc-ve', group: 'Board', name: 'ESP32-DevKitC-VE (V4)', flash: '8 MB quad', psram: '8 MB quad', pioBoard: 'esp32dev', sys: { flashMode: 'qio', flashSize: '8MB', psram: 'quad' }, note: 'ESP32-WROVER-E-N8R8: GPIO16/17 reserved for PSRAM. No dedicated PlatformIO id (esp32dev + PSRAM flags)' },
    { id: 'esp32-devkitc-vie', group: 'Board', name: 'ESP32-DevKitC-VIE (V4)', flash: '8 MB quad', psram: '8 MB quad', pioBoard: 'esp32dev', sys: { flashMode: 'qio', flashSize: '8MB', psram: 'quad' }, note: 'ESP32-WROVER-IE-N8R8 (U.FL): GPIO16/17 reserved for PSRAM' },
    { id: 'esp32-devkitm-1', group: 'Board', name: 'ESP32-DevKitM-1', flash: '4 MB quad', psram: 'none', pioBoard: 'esp32dev', sys: { flashMode: 'dio', flashSize: '4MB', psram: 'none' }, note: 'ESP32-MINI-1 (U4WDH). No PlatformIO id (esp32dev). Boards made before 2021-12-02 are single-core (CONFIG_FREERTOS_UNICORE)' },
    { id: 'esp32-pico-kit-1', group: 'Board', name: 'ESP32-PICO-KIT-1', flash: '4 MB quad', psram: 'none', pioBoard: 'esp32dev', sys: { flashMode: 'dio', flashSize: '4MB', psram: 'none' }, note: 'ESP32-PICO-V3 SiP (different package): GPIO20 broken out. No dedicated PlatformIO id' },
    { id: 'esp32-pico-devkitm-2', group: 'Board', name: 'ESP32-PICO-DevKitM-2', flash: '8 MB quad', psram: '2 MB quad', pioBoard: 'esp32-pico-devkitm-2', sys: { flashMode: 'dio', flashSize: '8MB', psram: 'quad' }, note: 'ESP32-PICO-MINI-02 (different package): GPIO20 broken out, PSRAM on GPIO9/10' },
    { id: 'esp32-pico-kit', group: 'Board', name: 'ESP32-PICO-KIT V4.1 (EOL)', flash: '4 MB quad', psram: 'none', pioBoard: 'pico32', sys: { flashMode: 'dio', flashSize: '4MB', psram: 'none' }, note: 'ESP32-PICO-D4 (different package): flash on GPIO6/7/8/11/16/17' },
    { id: 'esp32-wrover-kit', group: 'Board', name: 'ESP-WROVER-KIT v4.1 (EOL)', flash: '4 MB quad', psram: '8 MB quad', pioBoard: 'esp-wrover-kit', sys: { flashMode: 'qio', flashSize: '4MB', psram: 'quad' }, note: 'ESP32-WROVER-E: GPIO16/17 = PSRAM. RGB LED, LCD, microSD, camera and JTAG share many GPIOs' },
  ];

  // ---------- per-part GPIO availability ----------
  const FLASH_MOD = mark([6, 7, 8, 9, 10, 11], 'internal SPI flash (not led out)');
  const NOT_ON_MOD = mark([37, 38], 'not on module pins');
  const WROOM = { unavailable: { ...FLASH_MOD, ...NOT_ON_MOD }, source: DS_WROOM32E };
  const WROOM_R2 = { unavailable: { ...FLASH_MOD, ...NOT_ON_MOD, 16: 'in-package PSRAM (CE#)' }, source: DS_WROOM32E };
  const WROVER_UNAV = { ...FLASH_MOD, ...NOT_ON_MOD, 16: 'PSRAM CS (module pin NC)', 17: 'PSRAM CLK (module pin NC)' };
  const WROVER = { unavailable: WROVER_UNAV, source: DS_WROVERE };
  const U4WDH_FLASH = mark([6, 7, 8, 11, 16, 17], 'in-package flash (ESP32-U4WDH)');
  const MINI1 = { unavailable: { ...U4WDH_FLASH }, source: DS_MINI1 };
  // PICO SiPs: GPIO16/17 not bonded out (V3 / V3-02); 37/38 are broken out on PICO-V3.
  const PICO_V3 = { unavailable: { ...mark([6, 11], 'in-package flash'), ...mark([16, 17], 'not connected on ESP32-PICO-V3') }, source: DS_PICO };
  const PICO_V302 = { unavailable: { ...mark([6, 11], 'in-package flash'), ...mark([9, 10], 'in-package PSRAM'), ...mark([16, 17], 'not connected on ESP32-PICO-V3-02') }, source: DS_PICOMINI02 };
  const DEVKIT_ONBOARD = { 0: 'BOOT button (to GND) + auto-download circuit', 1: 'USB-UART bridge (U0TXD)', 3: 'USB-UART bridge (U0RXD)' };

  const partPins = {
    'esp32-d0wdrh2-v3': { unavailable: { 16: 'in-package PSRAM (CE#)' }, source: DS_CHIP },
    'esp32-d0wdr2-v3': { unavailable: { 16: 'in-package PSRAM (CE#)' }, source: DS_CHIP },
    'esp32-u4wdh': { unavailable: { ...U4WDH_FLASH }, source: DS_CHIP },
    'esp32-pico-v3': PICO_V3,
    'esp32-pico-v3-02': PICO_V302,
    'esp32-pico-mini-02': { ...PICO_V302, source: DS_PICOMINI02 },
    'esp32-devkitc-32e': { ...WROOM, onboard: DEVKIT_ONBOARD, source: UG_DEVKITC },
    'esp32-devkitc-32ue': { ...WROOM, onboard: DEVKIT_ONBOARD, source: UG_DEVKITC },
    'esp32-devkitc-ve': { ...WROVER, onboard: DEVKIT_ONBOARD, source: UG_DEVKITC },
    'esp32-devkitc-vie': { ...WROVER, onboard: DEVKIT_ONBOARD, source: UG_DEVKITC },
    'esp32-devkitm-1': { ...MINI1, onboard: DEVKIT_ONBOARD, source: UG_DEVKITM1 },
    'esp32-pico-kit-1': { ...PICO_V3, onboard: DEVKIT_ONBOARD, source: UG_PICOKIT1 },
    'esp32-pico-devkitm-2': { ...PICO_V302, onboard: DEVKIT_ONBOARD, source: UG_PICODEVKITM2 },
    'esp32-pico-kit': { unavailable: mark([6, 7, 8, 11, 16, 17], 'in-package flash (ESP32-PICO-D4)'), onboard: DEVKIT_ONBOARD, source: DS_PICO },
    'esp32-wrover-kit': {
      unavailable: WROVER_UNAV,
      onboard: {
        0: 'BOOT button + RGB LED red + camera reset', 2: 'RGB LED green + microSD DATA0', 4: 'RGB LED blue + microSD DATA1 + camera D0',
        5: 'LCD backlight + camera D1', 12: 'microSD DATA2 / JTAG TDI', 13: 'microSD DATA3 / JTAG TCK', 14: 'microSD CLK / JTAG TMS',
        15: 'microSD CMD / JTAG TDO', 18: 'LCD RESET + camera', 19: 'LCD SCL + camera', 21: 'LCD D/C + microSD CD + camera XCLK',
        22: 'LCD CS + camera PCLK', 23: 'LCD SDA + camera HREF', 25: 'LCD SDO + camera VSYNC', 26: 'camera SIO_D', 27: 'camera SIO_C',
        32: '32.768 kHz crystal (default)', 33: '32.768 kHz crystal (default)',
        1: 'USB-UART (FT2232HL ch. B)', 3: 'USB-UART (FT2232HL ch. B)',
      },
      source: UG_WROVERKIT,
    },
  };
  parts.filter(p => /^esp32-wroom32u?e-/.test(p.id)).forEach(p => { partPins[p.id] = /r2$/.test(p.id) ? WROOM_R2 : WROOM; });
  parts.filter(p => /^esp32-wroveri?e-/.test(p.id)).forEach(p => { partPins[p.id] = WROVER; });
  parts.filter(p => /^esp32-mini-1u?-/.test(p.id)).forEach(p => { partPins[p.id] = MINI1; });

  // ADC maps (adc_channel.h): channel -> GPIO
  const ADC1 = { 0: 36, 1: 37, 2: 38, 3: 39, 4: 32, 5: 33, 6: 34, 7: 35 };
  const ADC2 = { 0: 4, 1: 0, 2: 2, 3: 15, 4: 13, 5: 12, 6: 14, 7: 27, 8: 25, 9: 26 };

  defineChip({
    name: 'ESP32',
    target: 'esp32',
    pkg: 'QFN48 (5x5 / 6x6 mm)',
    core: 'Xtensa LX6 dual-core · Wi-Fi · BT Classic + BLE',
    pins: [
      [1, 'VDDA', null, 'pwr'], [2, 'LNA_IN', null, 'rf'], [3, 'VDD3P3', null, 'pwr'], [4, 'VDD3P3', null, 'pwr'],
      [5, 'SENSOR_VP', 36], [6, 'SENSOR_CAPP', 37], [7, 'SENSOR_CAPN', 38], [8, 'SENSOR_VN', 39],
      [9, 'CHIP_PU', null, 'ctl'], [10, 'VDET_1', 34], [11, 'VDET_2', 35], [12, '32K_XP', 32],
      [13, '32K_XN', 33], [14, 'GPIO25', 25], [15, 'GPIO26', 26], [16, 'GPIO27', 27],
      [17, 'MTMS', 14], [18, 'MTDI', 12], [19, 'VDD3P3_RTC', null, 'pwr'], [20, 'MTCK', 13],
      [21, 'MTDO', 15], [22, 'GPIO2', 2], [23, 'GPIO0', 0], [24, 'GPIO4', 4],
      [25, 'GPIO16', 16], [26, 'VDD_SDIO', null, 'pwr'], [27, 'GPIO17', 17], [28, 'SD_DATA_2', 9],
      [29, 'SD_DATA_3', 10], [30, 'SD_CMD', 11], [31, 'SD_CLK', 6], [32, 'SD_DATA_0', 7],
      [33, 'SD_DATA_1', 8], [34, 'GPIO5', 5], [35, 'GPIO18', 18], [36, 'GPIO23', 23],
      [37, 'VDD3P3_CPU', null, 'pwr'], [38, 'GPIO19', 19], [39, 'GPIO22', 22], [40, 'U0RXD', 3],
      [41, 'U0TXD', 1], [42, 'GPIO21', 21], [43, 'VDDA', null, 'pwr'], [44, 'XTAL_N', null, 'xtal'],
      [45, 'XTAL_P', null, 'xtal'], [46, 'VDDA', null, 'pwr'], [47, 'CAP2', null, 'pwr'], [48, 'CAP1', null, 'pwr'],
    ],
    strapping: {
      0: 'Strapping: boot mode (weak pull-up; 1 = SPI boot, 0 = download). BOOT button on dev boards',
      2: 'Strapping: boot mode (weak pull-down; must be low or floating to enter download mode)',
      5: 'Strapping: SDIO slave timing (weak pull-up)',
      12: 'Strapping MTDI: flash voltage (weak pull-down; 0 = 3.3 V). If held HIGH at reset, VDD_SDIO switches to 1.8 V and modules with 3.3 V flash (WROOM/WROVER) fail to boot — keep it low at power-up',
      15: 'Strapping MTDO: ROM boot log on U0TXD (weak pull-up; low = silent) + SDIO slave timing',
    },
    inputOnly: [34, 35, 36, 37, 38, 39],
    noPull: [34, 35, 36, 37, 38, 39],
    i2sMclkPins: [0, 1, 3],
    iomux: {
      0: 'CLK_OUT1 / EMAC_TX_CLK', 1: 'U0TXD / CLK_OUT3', 2: 'HSPIWP / HS2_DATA0', 3: 'U0RXD / CLK_OUT2',
      4: 'HSPIHD / HS2_DATA1', 5: 'VSPICS0 / HS1_DATA6', 6: 'SPICLK / U1CTS', 7: 'SPIQ / U2RTS', 8: 'SPID / U2CTS',
      9: 'SPIHD / U1RXD', 10: 'SPIWP / U1TXD', 11: 'SPICS0 / U1RTS',
      12: 'MTDI / HSPIQ / HS2_DATA2', 13: 'MTCK / HSPID / HS2_DATA3', 14: 'MTMS / HSPICLK / HS2_CLK', 15: 'MTDO / HSPICS0 / HS2_CMD',
      16: 'U2RXD / HS1_DATA4 / EMAC_CLK_OUT', 17: 'U2TXD / HS1_DATA5 / EMAC_CLK_OUT_180', 18: 'VSPICLK / HS1_DATA7',
      19: 'VSPIQ / U0CTS / EMAC_TXD0', 21: 'VSPIHD / EMAC_TX_EN', 22: 'VSPIWP / U0RTS / EMAC_TXD1', 23: 'VSPID / HS1_STROBE',
      25: 'EMAC_RXD0', 26: 'EMAC_RXD1', 27: 'EMAC_RX_DV',
    },
    // HSPI IO MUX set (spi_pins.h SPI2_IOMUX_PIN_NUM_*): note MISO = MTDI (strapping) and CS0 = MTDO (strapping)
    spi2IomuxPins: { SCLK: 14, MOSI: 13, MISO: 12, CS0: 15 },
    driveDefault: {},   // every pad defaults to 2'd2 (~20 mA)
    adc: { 1: ADC1, 2: ADC2 },
    touch: { 4: 0, 0: 1, 2: 2, 15: 3, 13: 4, 12: 5, 14: 6, 27: 7, 33: 8, 32: 9 },
    rtc: { 36: 0, 37: 1, 38: 2, 39: 3, 34: 4, 35: 5, 25: 6, 26: 7, 33: 8, 32: 9, 4: 10, 0: 11, 2: 12, 15: 13, 13: 14, 12: 15, 14: 16, 27: 17 },
    pinNotes: {
      0: 'I2S MCLK output is only possible on GPIO0, GPIO1 or GPIO3 (CLK_OUT1–3)',
      1: 'I2S MCLK output is only possible on GPIO0, GPIO1 or GPIO3 (CLK_OUT1–3)',
      3: 'I2S MCLK output is only possible on GPIO0, GPIO1 or GPIO3 (CLK_OUT1–3)',
      4: 'ADC2 channel: ADC2 reads fail (ESP_ERR_TIMEOUT) while Wi-Fi is running',
      13: 'JTAG MTCK — not usable when debugging over JTAG',
      14: 'JTAG MTMS — not usable when debugging over JTAG',
      16: 'Used as PSRAM chip select on WROVER modules / D0WDR2 chips',
      17: 'Used as PSRAM clock on WROVER modules (external PSRAM)',
      25: 'DAC channel 0 output (8-bit)',
      26: 'DAC channel 1 output (8-bit)',
      27: 'ADC2 channel: ADC2 reads fail while Wi-Fi is running',
      32: '32.768 kHz crystal input (32K_XP) if an external RTC crystal is used',
      33: '32.768 kHz crystal output / external oscillator input (32K_XN)',
      34: 'Input only, no internal pull-up/down', 35: 'Input only, no internal pull-up/down',
      36: 'Input only, no internal pull-up/down', 37: 'Input only, no internal pull-up/down (not on WROOM/WROVER pins)',
      38: 'Input only, no internal pull-up/down (not on WROOM/WROVER pins)', 39: 'Input only, no internal pull-up/down',
    },
    sysPins: {
      flash: [6, 7, 8, 9, 10, 11], psramCs: 16, octal: null, usb: null,
      jtag: { MTCK: 13, MTDO: 15, MTDI: 12, MTMS: 14 }, uart0: [1, 3], xtal32k: [32, 33], extOsc: [32, 33],
    },
    sysOptions: {
      cpu: [['80', '80 MHz'], ['160', '160 MHz'], ['240', '240 MHz']],
      flashMode: [['qio', 'QIO'], ['qout', 'QOUT'], ['dio', 'DIO'], ['dout', 'DOUT']],
      flashFreq: [['20m', '20 MHz'], ['26m', '26 MHz'], ['40m', '40 MHz'], ['80m', '80 MHz']],
      flashSize: [['1MB', '1 MB'], ['2MB', '2 MB'], ['4MB', '4 MB'], ['8MB', '8 MB'], ['16MB', '16 MB']],
      psram: [['none', 'None'], ['quad', 'Quad PSRAM (WROVER / D0WDR2) — reserves GPIO16']],
      psramFreq: [['40m', '40 MHz'], ['80m', '80 MHz (needs 80 MHz flash)']],
      usb: [['none', 'No USB']],
      console: [['uart0', 'UART0 (GPIO1/3)'], ['none', 'None']],
      jtag: [['off', 'Not used'], ['pads', 'Pins GPIO12–15 (reserve them)']],
      rtcClk: [['int_rc', 'Internal 150 kHz RC'], ['ext_crys', 'External 32.768 kHz crystal (GPIO32/33)'],
               ['ext_osc', 'External 32 kHz oscillator on 32K_XN (GPIO33)'], ['int_8md256', 'Internal 8.5 MHz / 256']],
    },
    sysDefaults: {
      cpu: '240', flashMode: 'dio', flashSize: '4MB', flashFreq: '40m', psram: 'none', psramFreq: '40m',
      console: 'uart0', usb: 'none', jtag: 'off', rtcClk: 'int_rc', tick: '1000', logLevel: 'info',
    },
    // XTAL_FREQ default is already 40 MHz; written out so the main-crystal assumption is visible in sdkconfig.
    sdkconfigExtra: sys => {
      const L = ['CONFIG_XTAL_FREQ_40=y'];
      // 80 MHz PSRAM only exists with 80 MHz flash (SPIRAM_SPEED_80M depends on ESPTOOLPY_FLASHFREQ_80M)
      if (sys.psram === 'quad' && String(sys.psramFreq) === '80m' && String(sys.flashFreq) !== '80m')
        L.push('# NOTE: 80 MHz PSRAM requires 80 MHz flash — Kconfig falls back to 40 MHz PSRAM');
      return L;
    },
    features: {
      adcCali: 'line', ledcClkHz: 80000000, xtalMHz: 40, cores: 2, cpuName: 'Xtensa LX6', pllMHz: 480,
      rtcFreq: { int_rc: '150 kHz', ext_crys: '32.768 kHz', ext_osc: '32.768 kHz', int_8md256: '33 kHz' },
      adcAtten: [['0', '0 dB (0.1–0.95 V)'], ['2_5', '2.5 dB (0.1–1.25 V)'], ['6', '6 dB (0.15–1.75 V)'], ['12', '12 dB (0.15–2.45 V)']],
    },
    periphs: {
      UART0: PF.uart(0, { TX: 1, RX: 3 }),
      UART1: PF.uart(1, { TX: 4, RX: 36 }),        // IO MUX pins GPIO9/10 are the flash bus -> remapped
      UART2: PF.uart(2, { TX: 17, RX: 16 }),       // IO MUX pins; not usable on WROVER (PSRAM)
      I2C0: PF.i2c(0, { SDA: 21, SCL: 22 }), I2C1: PF.i2c(1, { SDA: 33, SCL: 32 }),
      // HSPI IO MUX pins 12/15 are strapping pins -> default routes MISO/CS0 through the GPIO matrix
      SPI2: PF.spi(2, 'SPI2 (HSPI)', { SCLK: 14, MOSI: 13, MISO: 35, CS0: 27 }),
      SPI3: PF.spi(3, 'SPI3 (VSPI)', { SCLK: 18, MOSI: 23, MISO: 19, CS0: 5 }),
      TWAI: PF.twai({ TX: 25, RX: 34 }),
      I2S0: PF.i2s(0, { BCLK: 26, WS: 25, DOUT: 22, DIN: 39 }),   // MCLK (if needed) only on GPIO0/1/3
      I2S1: PF.i2s(1, { BCLK: 32, WS: 33, DOUT: 4, DIN: 36 }),
      // 8 low-speed channels / 4 timers (the generator uses LEDC_LOW_SPEED_MODE; the 8 high-speed channels are not exposed)
      LEDC: PF.ledc(8, 4, 20),
      ADC1: PF.adc(1, ADC1),
      ADC2: PF.adc(2, ADC2),
      // 8 RMT channels in total, each usable as TX *or* RX (TX0–7 and RX0–7 share the same 8 channels):
      // use at most 8 RMT signals. 64-symbol memory blocks, 8 x 64 = 512 max.
      RMT: PF.rmt(8, 8, 64, 512, 313726),   // 80 MHz / 255 = lowest resolution
      GPTIMER: PF.gptimer(4, 40000000),      // prescaler >= 2 on the 80 MHz APB clock
      GPIO: PF.gpio(),
    },
    periphOrder: ['SYS', 'GPIO', 'ADC1', 'ADC2', 'LEDC', 'GPTIMER', 'RMT', 'UART0', 'UART1', 'UART2', 'I2C0', 'I2C1', 'SPI2', 'SPI3', 'TWAI', 'I2S0', 'I2S1'],
    preferred: [23, 22, 21, 19, 18, 4, 25, 26, 27, 32, 33, 13, 14, 16, 17, 5, 2, 15, 12, 1, 3, 0, 34, 35, 36, 39, 37, 38],
    pio: { board: 'esp32dev', env: 'esp32' },
    parts,
    partPins,
  });
})();
