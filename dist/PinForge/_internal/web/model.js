// Configuration model: default state, reserved pins, validation.
'use strict';

const MODEL = {};

MODEL.FILE_VERSION = 1;

MODEL.defaultState = (target) => {
  const C = target ? (CHIPS[target] || CHIP) : CHIP;
  const firstPart = (typeof PARTS !== 'undefined' && PARTS.find(p => p.chip === C.target && p.group === 'Board')) || null;
  return {
    version: MODEL.FILE_VERSION,
    chip: C.target,
    part: firstPart ? firstPart.id : C.target,   // chip / module / board id from PARTS
    project: {
      name: 'my_project', outDir: '', example: true, resetSdkconfig: true,
      toolchain: 'idf',            // 'idf' = ESP-IDF (idf.py), 'pio' = PlatformIO with framework = espidf
      pioEnv: (C.pio && C.pio.env) || C.target, pioBoard: (firstPart && firstPart.pioBoard) || (C.pio && C.pio.board) || '',
      folder: '',                  // existing project folder name (set by Open Project); '' = use name
      srcDir: '',                  // existing project's source dir; '' = main/ (IDF) or src/ (PlatformIO)
    },
    sys: Object.assign({ tick: '1000', logLevel: 'info' }, C.sysDefaults, firstPart ? firstPart.sys : {}),
    pins: {},    // gpio -> { sig, label, params }
    periph: {},  // periph id -> params
  };
};

// GPIOs a module/board does not bring out (PART_PINS from part_pins.js, optional).
MODEL.partPins = part => {
  if (!part) return null;
  if (typeof PART_PINS !== 'undefined' && PART_PINS[part]) return PART_PINS[part];
  for (const t in CHIPS) if (CHIPS[t].partPins[part]) return CHIPS[t].partPins[part];
  return null;
};
// Pins the system configuration (and the chosen module/board) takes away from the user.
MODEL.reserved = (sys, part) => {
  const r = {};
  const pp = MODEL.partPins(part);
  if (pp && pp.unavailable) for (const g in pp.unavailable) r[g] = pp.unavailable[g];
  const sp = CHIP.sysPins;
  sp.flash.forEach(g => r[g] = 'SPI flash/PSRAM bus');
  if (sp.psramCs !== null && sys.psram !== 'none' && !r[sp.psramCs]) r[sp.psramCs] = 'PSRAM chip select';   // free when there is no PSRAM
  if (sp.octal && (sys.flashMode === 'opi' || sys.psram === 'octal')) sp.octal.forEach(g => r[g] = 'Octal flash/PSRAM (SPIIO4–7, DQS)');
  if (sp.usb && (sys.usb === 'serial_jtag' || sys.usb === 'otg')) { r[sp.usb[0]] = 'USB D−'; r[sp.usb[1]] = 'USB D+'; }
  if (sp.jtag && sys.jtag === 'pads') for (const k in sp.jtag) r[sp.jtag[k]] = 'JTAG ' + k;
  if (sys.console === 'uart0' && sp.uart0.length) { r[sp.uart0[0]] = 'UART0 TX (console)'; r[sp.uart0[1]] = 'UART0 RX (console)'; }
  if (sp.xtal32k && sys.rtcClk === 'ext_crys') { r[sp.xtal32k[0]] = '32.768 kHz crystal XTAL_32K_P'; r[sp.xtal32k[1]] = '32.768 kHz crystal XTAL_32K_N'; }
  if (sp.xtal32k && sys.rtcClk === 'ext_osc') (sp.extOsc || [sp.xtal32k[0]]).forEach(g => r[g] = '32 kHz external oscillator');
  return r;
};

MODEL.periphPins = (state, id) => {
  const out = {};
  for (const g in state.pins) {
    const s = state.pins[g].sig;
    if (CHIP.periphOfSignal(s) === id) out[s.slice(s.lastIndexOf('_') + 1)] = +g;
  }
  return out;
};

MODEL.gpioOfSignal = (state, sig) => {
  for (const g in state.pins) if (state.pins[g].sig === sig) return +g;
  return null;
};

MODEL.params = (state, id) => {
  const p = CHIP.periphs[id];
  const cur = state.periph[id] || {};
  const out = {};
  (p ? p.params : []).forEach(d => out[d.key] = (cur[d.key] !== undefined ? cur[d.key] : d.def));
  return out;
};

MODEL.pinParams = (state, g) => {
  const pin = state.pins[g];
  if (!pin) return {};
  const out = {};
  CHIP.pinParams(pin.sig).forEach(d => out[d.key] = (pin.params && pin.params[d.key] !== undefined ? pin.params[d.key] : d.def));
  return out;
};

MODEL.enabled = (state, id) => {
  if (id === 'GPTIMER') { const p = MODEL.params(state, id); return [0, 1, 2, 3].some(t => p[`t${t}_en`]); }
  if (id === 'UART0' && state.sys.console === 'uart0') return true;
  return Object.keys(MODEL.periphPins(state, id)).length > 0;
};

MODEL.cIdent = s => {
  let r = String(s || '').trim().replace(/[^A-Za-z0-9_]/g, '_');
  if (/^[0-9]/.test(r)) r = '_' + r;
  return r;
};

// Returns [{level:'error'|'warn'|'info', msg, gpio?, periph?}]
MODEL.issues = state => {
  const out = [];
  const res = MODEL.reserved(state.sys, state.part);
  const labels = {};
  for (const gs in state.pins) {
    const g = +gs, pin = state.pins[gs];
    if (res[g]) out.push({ level: 'error', gpio: g, msg: `GPIO${g} is assigned to ${pin.sig} but is reserved for ${res[g]}` });
    if (CHIP.strapping[g]) out.push({ level: 'warn', gpio: g, msg: `GPIO${g}: ${CHIP.strapping[g]}. Make sure external circuitry does not change the level at reset.` });
    if (CHIP.target === 'esp32s3' && (g === 47 || g === 48)) if (state.sys.psram === 'octal') out.push({ level: 'info', gpio: g, msg: `GPIO${g} runs at VDD_SPI voltage — on R8V/R16V (1.8 V PSRAM) parts it is a 1.8 V pin.` });
    if (CHIP.noPull.includes(g) && ['up', 'down'].includes(MODEL.pinParams(state, g).pull)) out.push({ level: 'warn', gpio: g, msg: `GPIO${g} has no internal pull resistors — use an external pull-${MODEL.pinParams(state, g).pull} or set Pull to none` });
    if (CHIP.i2sMclkPins && /^I2S\d_MCLK$/.test(pin.sig) && !CHIP.i2sMclkPins.includes(g)) out.push({ level: 'error', gpio: g, msg: `${pin.sig} can only be output on GPIO${CHIP.i2sMclkPins.join('/')} on ${CHIP.name}` });
    if (CHIP.pinNotes[g]) out.push({ level: 'info', gpio: g, msg: `GPIO${g}: ${CHIP.pinNotes[g]}` });
    { const pp = MODEL.partPins(state.part); if (pp && pp.onboard && pp.onboard[g]) out.push({ level: 'info', gpio: g, msg: `GPIO${g} (${pin.sig}) is wired on the board to: ${pp.onboard[g]}` }); }
    if (CHIP.isInputOnly(g) && /^(GPIO_Output|.*_(TX|RTS|MOSI|SCLK|CS\d|SCL|SDA|BCLK|WS|DOUT|MCLK|CLKOUT|BUS_OFF)|LEDC_CH\d+|RMT_TX\d)$/.test(pin.sig)) out.push({ level: 'error', gpio: g, msg: `GPIO${g} is input-only — it cannot drive ${pin.sig}` });
    if (CHIP.sysPins.usb && CHIP.sysPins.usb.includes(g) && state.sys.usb === 'gpio') out.push({ level: 'info', gpio: g, msg: `GPIO${g} is used as plain GPIO — ${(CHIP.sysOptions.usb || []).some(o => o[0] === "serial_jtag") ? "USB Serial/JTAG (flashing/console over USB)" : "native USB (OTG / USB CDC console)"} is disabled.` });
    if (pin.label) {
      const id = MODEL.cIdent(pin.label).toUpperCase();
      if (labels[id] !== undefined) out.push({ level: 'error', gpio: g, msg: `Label "${pin.label}" is used on GPIO${labels[id]} and GPIO${g}` });
      labels[id] = g;
    }
  }
  const need = (id, sigs, any) => {
    if (!MODEL.enabled(state, id)) return;
    const pins = MODEL.periphPins(state, id);
    sigs.forEach(s => { if (pins[s] === undefined) out.push({ level: 'error', periph: id, msg: `${id}: ${s} pin is not assigned` }); });
    if (any && !any.some(s => pins[s] !== undefined)) out.push({ level: 'error', periph: id, msg: `${id}: needs at least one of ${any.join(' / ')}` });
  };
  const ofKind = k => Object.keys(CHIP.periphs).filter(id => CHIP.periphs[id].kind === k);
  ofKind('uart').forEach(id => { if (id !== 'UART0' || state.sys.console !== 'uart0') need(id, [], ['TX', 'RX']); });
  ofKind('i2c').forEach(id => need(id, ['SDA', 'SCL']));
  ofKind('spi').forEach(id => need(id, ['SCLK'], ['MOSI', 'MISO']));
  ofKind('twai').forEach(id => need(id, ['TX', 'RX']));
  ofKind('i2s').forEach(id => need(id, ['BCLK', 'WS'], ['DOUT', 'DIN']));

  ofKind('uart').forEach(id => {
    if (!MODEL.enabled(state, id)) return;
    const p = MODEL.params(state, id), pins = MODEL.periphPins(state, id);
    if ((p.flow === 'rts_cts' || p.flow === 'rts') && pins.RTS === undefined) out.push({ level: 'error', periph: id, msg: `${id}: RTS flow control enabled but no RTS pin` });
    if ((p.flow === 'rts_cts' || p.flow === 'cts') && pins.CTS === undefined) out.push({ level: 'error', periph: id, msg: `${id}: CTS flow control enabled but no CTS pin` });
  });
  ofKind('spi').forEach(id => {
    if (!MODEL.enabled(state, id)) return;
    const p = MODEL.params(state, id), pins = MODEL.periphPins(state, id);
    const io = CHIP.spi2IomuxPins;
    const iomux = id === 'SPI2' && ['SCLK', 'MOSI', 'MISO'].every(s => pins[s] === undefined || pins[s] === CHIP.spi2IomuxPins[s]);
    [0, 1, 2].forEach(c => {
      if (pins['CS' + c] !== undefined && +p[`cs${c}_hz`] > 40000000 && !iomux)
        out.push({ level: 'warn', periph: id, msg: `${id} CS${c}: ${+p[`cs${c}_hz`] / 1e6} MHz through the GPIO matrix may be unreliable — use SPI2 IO MUX pins (SCLK ${io.SCLK}, MOSI ${io.MOSI}, MISO ${io.MISO})` });
    });
    if (!['CS0', 'CS1', 'CS2'].some(c => pins[c] !== undefined)) out.push({ level: 'info', periph: id, msg: `${id}: bus is initialized but no CS pin — no device handle will be created` });
  });
  if (MODEL.enabled(state, 'ADC2')) out.push({ level: 'warn', periph: 'ADC2', msg: 'ADC2 is shared with the Wi-Fi driver — reads can fail while Wi-Fi is active. Prefer ADC1 (' + Object.values(CHIP.adc[1] || {}).map(g => 'GPIO' + g).join(', ') + ').' });
  if (state.sys.console === 'uart0') {
    Object.keys(state.pins).forEach(g => {
      if (/^UART0_/.test(state.pins[g].sig)) out.push({ level: 'error', gpio: +g, msg: `GPIO${g}: ${state.pins[g].sig} is assigned, but UART0 is the log console (GPIO${CHIP.sysPins.uart0.join('/')}) — no code is generated for it. Switch the console to another output or use another UART.` });
    });
  }
  if (CHIP.sysPins.usb && state.sys.console === 'usb_serial_jtag' && state.sys.usb !== 'serial_jtag')
    out.push({ level: 'error', msg: 'Console is set to USB Serial/JTAG, but the USB pins are not in Serial/JTAG mode (System → USB).' });
  if (state.sys.console === 'usb_cdc' && state.sys.usb === 'gpio')
    out.push({ level: 'error', msg: 'Console is set to USB CDC, but the USB pins are freed as GPIO (System → USB).' });
  if (CHIP.sysPins.usb && state.sys.jtag === 'usb' && state.sys.usb !== 'serial_jtag')
    out.push({ level: 'warn', msg: 'JTAG debugging is set to USB, but USB is not in Serial/JTAG mode — no JTAG debugging available.' });
  {
    const pins = MODEL.periphPins(state, 'LEDC'), p = MODEL.params(state, 'LEDC');
    const used = new Set(Object.values(pins).map(g => MODEL.pinParams(state, g).timer));
    used.forEach(t => {
      const f = +p[`t${t}_freq`], r = +p[`t${t}_res`];
      const clk = CHIP.features.ledcClkHz;
      if (f * Math.pow(2, r) > clk) out.push({ level: 'error', periph: 'LEDC', msg: `LEDC timer ${t}: ${f} Hz × 2^${r} exceeds the ${clk / 1e6} MHz source clock — lower the frequency or resolution (max ${Math.floor(Math.log2(clk / f))} bit at ${f} Hz)` });
    });
  }
  if (CHIP.sysPins.octal && state.sys.psram === 'octal' && state.sys.flashMode !== 'opi') out.push({ level: 'info', msg: `Octal PSRAM selected: GPIO${CHIP.sysPins.octal[0]}–${CHIP.sysPins.octal[CHIP.sysPins.octal.length - 1]} are reserved.` });
  ofKind('i2c').forEach(id => {
    if (!MODEL.enabled(state, id)) return;
    const p = MODEL.params(state, id);
    String(p.devices || '').split(',').map(s => s.trim()).filter(Boolean).forEach(d => {
      const m = d.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(0x[0-9a-fA-F]+|\d+)$/);
      if (!m) out.push({ level: 'error', periph: id, msg: `${id}: device entry "${d}" should look like name:0x68` });
      else if (parseInt(m[2]) > 0x7f) out.push({ level: 'error', periph: id, msg: `${id}: address ${m[2]} is not a 7-bit address` });
    });
  });
  // RMT: every channel takes `mem` symbols from a shared memory (ESP32/S2 channels are also shared TX/RX)
  const R = CHIP.periphs.RMT;
  if (R && R.maxMem && MODEL.enabled(state, 'RMT')) {
    const n = Object.keys(MODEL.periphPins(state, 'RMT')).length, mem = +MODEL.params(state, 'RMT').mem;
    if (n * mem > R.maxMem) out.push({ level: 'error', periph: 'RMT', msg: `RMT: ${n} channels × ${mem} symbols exceeds the ${R.maxMem}-symbol RMT memory (max ${Math.floor(R.maxMem / mem)} channels at this block size)` });
  }
  return out;
};

if (typeof module !== 'undefined') module.exports = { MODEL };
