// Shared chip framework: every chip file (chip_<target>.js) calls defineChip({...}).
// The app works on the global CHIP, which setChip(target) points at one of CHIPS.
//
// defineChip(def) — def fields (see chip_esp32s3.js for a complete example):
//   name, target ('esp32c3' = IDF target), pkg ('QFN32 (5x5 mm)'), core ('RISC-V 160 MHz · Wi-Fi · BLE 5')
//   pins: [[pin no, name, gpio | null, kind?]] — all package pins in order; kind for non-GPIO pins:
//         'pwr' | 'rf' | 'ctl' | 'xtal'. Count must be a multiple of 4 (square QFN, drawn 1/4 per side).
//   strapping: { gpio: 'text' }      inputOnly: [gpio]        iomux: { gpio: 'IO MUX function' }
//   spi2IomuxPins: { SCLK, MOSI, MISO, CS0 }                 driveDefault: { gpio: '10 mA' } (default '20 mA')
//   adc: { 1: { ch: gpio }, 2: { ch: gpio } }   touch: { gpio: ch }   rtc: { gpio: rtc/lp io number }
//   pinNotes: { gpio: 'text shown as info when the pin is used' }
//   noPull: [gpio] — pins without internal pull resistors   i2sMclkPins: [gpio] — only pins that can output I2S MCLK
//   sysPins: { extOsc: [gpio] (pins taken by rtcClk 'ext_osc', default [xtal32k[0]]), flash: [gpio], psramCs: gpio | null, octal: [gpio] | null, usb: [dm, dp] | null,
//              jtag: { MTCK, MTDO, MTDI, MTMS } | null, uart0: [tx, rx], xtal32k: [p, n] | null }
//   sysOptions: { cpu, flashMode, flashFreq, flashSize, psram, psramFreq, usb, console, jtag, rtcClk }
//              each [[value, label]]. Values map to Kconfig: cpu '160' -> CONFIG_ESP_DEFAULT_CPU_FREQ_MHZ_160,
//              rtcClk 'int_rc' -> CONFIG_RTC_CLK_SRC_INT_RC (value = lower-case Kconfig suffix),
//              console 'usb_serial_jtag' | 'usb_cdc' | 'uart0' | 'none', usb 'serial_jtag' | 'otg' | 'gpio' | 'none',
//              psram 'none' | 'quad' | 'octal', flashMode 'qio'|'qout'|'dio'|'dout'|'opi'.
//   sysDefaults: { cpu, flashMode, flashSize, flashFreq, psram, psramFreq, console, usb, jtag, rtcClk, tick, logLevel }
//   features: { adcCali: 'curve' | 'line' | null, ledcClkHz: 80000000, xtalMHz: 40, cores: 1 | 2,
//               cpuName: 'RISC-V', pllMHz: 480, rtcFreq: { int_rc: '136 kHz', ... },
//               adcAtten: [[value, label]] (optional, value '0' | '2_5' | '6' | '12') }
//   periphs: object built with PF.* factories below (ids: UART0.., I2C0.., SPI2/SPI3, TWAI, I2S0/1, LEDC,
//            ADC1/ADC2, RMT, GPTIMER, GPIO)
//   periphOrder: ['SYS', 'GPIO', ...]       preferred: [gpio] — order used to auto-pick free pins
//   pio: { board: 'esp32-c3-devkitm-1', env: 'esp32-c3' }   — defaults for PlatformIO projects
//   parts: [{ id, group: 'Chip'|'Module'|'Board', name, flash, psram, sys: {...}, pioBoard?, note? }]
//          ids must be unique across all chips (e.g. prefix 'c3-').
//   partPins: { partId: { unavailable: { gpio: reason }, onboard: { gpio: text }, source: url } }
'use strict';

const CHIPS = {};
let CHIP = null;

const range = n => Array.from({ length: n }, (_, i) => i);
const sel = (key, label, options, def, help) => ({ key, label, type: 'select', options, def, help });
const num = (key, label, def, min, max, help) => ({ key, label, type: 'number', def, min, max, help });
const txt = (key, label, def, help) => ({ key, label, type: 'text', def, help });
const bool = (key, label, def, help) => ({ key, label, type: 'bool', def, help });

// ---------- peripheral factories ----------
const PF = {
  uart: (n, defaults) => ({
    id: 'UART' + n, kind: 'uart', cat: 'Connectivity', title: 'UART' + n, icon: 'uart',
    signals: ['TX', 'RX', 'RTS', 'CTS'].map(s => `UART${n}_${s}`), defaults: defaults || {},
    params: [
      num('baud', 'Baud rate', 115200, 300, 5000000),
      sel('data', 'Word length', [['5', '5 bits'], ['6', '6 bits'], ['7', '7 bits'], ['8', '8 bits']], '8'),
      sel('parity', 'Parity', [['none', 'None'], ['even', 'Even'], ['odd', 'Odd']], 'none'),
      sel('stop', 'Stop bits', [['1', '1'], ['1.5', '1.5'], ['2', '2']], '1'),
      sel('flow', 'HW flow control', [['none', 'Disable'], ['rts_cts', 'RTS/CTS'], ['rts', 'RTS only'], ['cts', 'CTS only']], 'none'),
      num('rxbuf', 'RX ring buffer (bytes)', 1024, 129, 65536, 'Must be larger than the 128-byte HW FIFO'),
      num('txbuf', 'TX ring buffer (bytes)', 0, 0, 65536, '0 = blocking writes'),
      num('queue', 'Event queue size', 0, 0, 64, '0 = no event queue'),
    ],
  }),
  i2c: (n, defaults) => ({
    id: 'I2C' + n, kind: 'i2c', cat: 'Connectivity', title: 'I2C' + n, icon: 'i2c',
    signals: [`I2C${n}_SDA`, `I2C${n}_SCL`], defaults: defaults || {},
    params: [
      sel('speed', 'Default SCL speed', [['100000', 'Standard 100 kHz'], ['400000', 'Fast 400 kHz'], ['1000000', 'Fast+ 1 MHz']], '400000'),
      bool('pullup', 'Internal pull-ups', true, 'Weak (~45 kΩ). Use external 2.2–4.7 kΩ for 400 kHz+'),
      num('glitch', 'Glitch filter (clk cycles)', 7, 0, 7),
      txt('devices', 'Devices (name:addr, …)', '', 'e.g. imu:0x68, eeprom:0x50 — creates a device handle for each'),
    ],
  }),
  spi: (n, title, defaults, maxHz = 80000000) => ({
    id: 'SPI' + n, kind: 'spi', cat: 'Connectivity', title, icon: 'spi',
    signals: ['SCLK', 'MOSI', 'MISO', 'CS0', 'CS1', 'CS2'].map(s => `SPI${n}_${s}`), defaults: defaults || {},
    params: [
      num('maxxfer', 'Max transfer size (bytes)', 4096, 0, 65536),
      sel('dma', 'DMA', [['auto', 'Auto'], ['off', 'Disabled']], 'auto'),
      ...[0, 1, 2].flatMap(c => [
        num(`cs${c}_hz`, `CS${c} device clock (Hz)`, 10000000, 1000, maxHz),
        sel(`cs${c}_mode`, `CS${c} SPI mode`, [['0', 'Mode 0'], ['1', 'Mode 1'], ['2', 'Mode 2'], ['3', 'Mode 3']], '0'),
      ]),
      num('queue', 'Transaction queue size', 7, 1, 64),
    ],
  }),
  twai: defaults => ({
    id: 'TWAI', kind: 'twai', cat: 'Connectivity', title: 'TWAI (CAN 2.0)', icon: 'can',
    signals: ['TWAI_TX', 'TWAI_RX', 'TWAI_CLKOUT', 'TWAI_BUS_OFF'], defaults: defaults || {},
    params: [
      sel('bitrate', 'Bitrate', [['125000', '125 kbit/s'], ['250000', '250 kbit/s'], ['500000', '500 kbit/s'], ['800000', '800 kbit/s'], ['1000000', '1 Mbit/s']], '500000'),
      sel('mode', 'Mode', [['normal', 'Normal'], ['listen', 'Listen only'], ['selftest', 'Self test (no ACK)'], ['loopback', 'Loopback']], 'normal'),
      num('txq', 'TX queue depth', 5, 1, 64),
    ],
  }),
  i2s: (n, defaults) => ({
    id: 'I2S' + n, kind: 'i2s', cat: 'Multimedia', title: 'I2S' + n + ' (standard)', icon: 'i2s',
    signals: ['MCLK', 'BCLK', 'WS', 'DOUT', 'DIN'].map(s => `I2S${n}_${s}`), defaults: defaults || {},
    params: [
      sel('role', 'Role', [['master', 'Master'], ['slave', 'Slave']], 'master'),
      sel('fmt', 'Format', [['philips', 'Philips (I2S)'], ['msb', 'MSB / left-justified'], ['pcm', 'PCM short']], 'philips'),
      num('rate', 'Sample rate (Hz)', 44100, 8000, 192000),
      sel('bits', 'Data bit width', [['8', '8'], ['16', '16'], ['24', '24'], ['32', '32']], '16'),
      sel('slots', 'Slot mode', [['stereo', 'Stereo'], ['mono', 'Mono']], 'stereo'),
    ],
  }),
  // channels: number of low-speed channels, timers: number of timers, maxRes: max duty resolution (bits)
  ledc: (channels, timers, maxRes, maxHz = 40000000) => ({
    id: 'LEDC', kind: 'ledc', cat: 'Timers', title: 'LEDC (PWM)', icon: 'pwm',
    signals: range(channels).map(i => `LEDC_CH${i}`), defaults: {}, timers, maxRes,
    params: [].concat(...range(timers).map(t => [
      num(`t${t}_freq`, `Timer ${t} frequency (Hz)`, 5000, 1, maxHz),
      sel(`t${t}_res`, `Timer ${t} resolution`, range(maxRes).map(b => [String(b + 1), `${b + 1} bit`]), String(Math.min(13, maxRes))),
    ])),
  }),
  // map: { channel: gpio }
  adc: (unit, map, bitsLabel = '12 bit') => ({
    id: 'ADC' + unit, kind: 'adc', unit, cat: 'Analog', title: `ADC${unit} (oneshot)`, icon: 'adc',
    signals: Object.keys(map).map(c => `ADC${unit}_CH${c}`),
    fixed: Object.fromEntries(Object.entries(map).map(([c, g]) => [`ADC${unit}_CH${c}`, g])),
    params: [
      sel('bits', 'Bit width', [['default', `Default (${bitsLabel})`]], 'default'),
      bool('cali', 'Calibration (mV readings)', true),
    ],
  }),
  // tx/rx: channel counts. bidir: channels usable as TX or RX (classic ESP32 / S2) — pass tx = rx = n.
  rmt: (tx, rx, memSymbols = 48, maxMem = 384, minHz = 1000) => ({
    id: 'RMT', kind: 'rmt', cat: 'Timers', title: 'RMT (IR / WS2812)', icon: 'rmt',
    signals: [...range(tx).map(i => `RMT_TX${i}`), ...range(rx).map(i => `RMT_RX${i}`)], defaults: {}, memSymbols, maxMem,
    params: [
      num('res', 'Resolution (Hz)', 10000000, minHz, 80000000, '10 MHz = 0.1 µs ticks (WS2812)'),
      num('mem', 'Memory block symbols', memSymbols, memSymbols, maxMem, `Multiples of ${memSymbols}`),
      num('txq', 'TX queue depth', 4, 1, 32),
    ],
  }),
  gptimer: (n, maxHz = 80000000) => ({
    id: 'GPTIMER', kind: 'gptimer', cat: 'Timers', title: 'General-purpose timers', icon: 'timer',
    signals: [], pinless: true, count: n,
    params: [].concat(...range(n).map(t => [
      bool(`t${t}_en`, `Timer ${t} enable`, false),
      txt(`t${t}_name`, `Timer ${t} name`, `timer${t}`),
      num(`t${t}_res`, `Timer ${t} resolution (Hz)`, 1000000, 1000, maxHz),
      num(`t${t}_period`, `Timer ${t} alarm period (ticks)`, 1000000, 1, 4294967295, 'With 1 MHz resolution, 1000000 ticks = 1 s'),
      bool(`t${t}_reload`, `Timer ${t} auto-reload`, true),
      bool(`t${t}_start`, `Timer ${t} start at init`, true),
    ])),
  }),
  gpio: () => ({
    id: 'GPIO', kind: 'gpio', cat: 'System Core', title: 'GPIO', icon: 'gpio',
    signals: ['GPIO_Output', 'GPIO_Input', 'GPIO_EXTI'], multi: true, params: [],
  }),
};

// Signals an input-only pin can still carry
const INPUT_SIG = /^(GPIO_Input|GPIO_EXTI|ADC\d_CH\d+|UART\d_(RX|CTS)|SPI\d_MISO|I2S\d_DIN|RMT_RX\d|TWAI_RX)$/;

function defineChip(def) {
  const C = Object.assign({
    strapping: {}, inputOnly: [], noPull: [], i2sMclkPins: null, iomux: {}, spi2IomuxPins: {}, driveDefault: {}, adc: {}, touch: {}, rtc: {},
    pinNotes: {}, parts: [], partPins: {}, categories: ['System Core', 'Analog', 'Timers', 'Connectivity', 'Multimedia'],
  }, def);
  C.features = Object.assign({ adcCali: 'curve', ledcClkHz: 80000000, xtalMHz: 40, cores: 1, cpuName: 'CPU', pllMHz: 480, rtcFreq: {} }, def.features || {});
  C.sysPins = Object.assign({ flash: [], psramCs: null, octal: null, usb: null, jtag: null, uart0: [], xtal32k: null }, def.sysPins || {});
  C.gpios = C.pins.filter(p => p[2] !== null).map(p => p[2]).sort((a, b) => a - b);
  C.pinByGpio = {};
  C.pins.forEach(p => { if (p[2] !== null) C.pinByGpio[p[2]] = p; });
  const adcRev = {};
  for (const u in C.adc) for (const ch in C.adc[u]) adcRev[C.adc[u][ch]] = { unit: +u, ch: +ch };
  C.adcOf = g => adcRev[g] || null;
  C.touchOf = g => (C.touch[g] !== undefined ? C.touch[g] : null);
  C.rtcOf = g => (C.rtc[g] !== undefined ? C.rtc[g] : null);
  C.isInputOnly = g => C.inputOnly.includes(+g);
  const P = C.periphs;
  C.periphOfSignal = sig => {
    if (sig.startsWith('GPIO_')) return 'GPIO';
    for (const id in P) if (P[id].signals.includes(sig)) return id;
    return null;
  };
  // Signals a GPIO may carry: the GPIO matrix routes any digital signal anywhere; ADC channels are fixed.
  C.signalsFor = g => {
    const out = [{ group: 'GPIO', sigs: C.isInputOnly(g) ? ['GPIO_Input', 'GPIO_EXTI'] : ['GPIO_Output', 'GPIO_Input', 'GPIO_EXTI'] }];
    const a = C.adcOf(g);
    if (a) out.push({ group: 'ADC' + a.unit, sigs: [`ADC${a.unit}_CH${a.ch}`] });
    for (const id of C.periphOrder) {
      const p = P[id];
      if (!p || p.fixed || p.multi || p.pinless) continue;
      const sigs = C.isInputOnly(g) ? p.signals.filter(s => INPUT_SIG.test(s)) : p.signals.slice();
      if (sigs.length) out.push({ group: p.title, sigs });
    }
    return out;
  };
  const atten = C.features.adcAtten || [['0', '0 dB (0–0.95 V)'], ['2_5', '2.5 dB (0–1.25 V)'], ['6', '6 dB (0–1.75 V)'], ['12', '12 dB (0–3.1 V)']];
  C.pinParams = sig => {
    if (sig === 'GPIO_Output') return [
      sel('level', 'Initial level', [['0', 'Low'], ['1', 'High']], '0'),
      sel('otype', 'Output type', [['pp', 'Push-pull'], ['od', 'Open drain']], 'pp'),
      sel('pull', 'Pull', [['none', 'No pull'], ['up', 'Pull-up'], ['down', 'Pull-down']], 'none'),
      sel('drive', 'Drive strength', [['0', '~5 mA'], ['1', '~10 mA'], ['2', '~20 mA (default)'], ['3', '~40 mA']], '2'),
    ];
    if (sig === 'GPIO_Input') return [sel('pull', 'Pull', [['none', 'No pull'], ['up', 'Pull-up'], ['down', 'Pull-down']], 'none')];
    if (sig === 'GPIO_EXTI') return [
      sel('edge', 'Interrupt trigger', [['pos', 'Rising edge'], ['neg', 'Falling edge'], ['any', 'Any edge'], ['low', 'Low level'], ['high', 'High level']], 'neg'),
      sel('pull', 'Pull', [['none', 'No pull'], ['up', 'Pull-up'], ['down', 'Pull-down']], 'up'),
    ];
    if (/^ADC\d_CH/.test(sig)) return [sel('atten', 'Attenuation (range)', atten, '12')];
    if (/^LEDC_CH/.test(sig)) return [
      sel('timer', 'Timer', range((P.LEDC && P.LEDC.timers) || 4).map(t => [String(t), 'Timer ' + t]), '0'),
      num('duty', 'Initial duty (%)', 0, 0, 100),
      bool('invert', 'Invert output', false),
    ];
    return [];
  };
  C.parts.forEach(p => { p.chip = C.target; });
  CHIPS[C.target] = C;
  if (!CHIP) CHIP = C;
  return C;
}

function setChip(target) { CHIP = CHIPS[target] || CHIPS.esp32s3 || Object.values(CHIPS)[0]; return CHIP; }

if (typeof module !== 'undefined') module.exports = { CHIPS, defineChip, setChip, PF };
