// PinForge — UI
'use strict';

const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const STORE_KEY = 'esp32configurator.state.v1';

let S = MODEL.defaultState();   // replaced by the autosaved state in init()
let selection = { kind: 'periph', id: 'SYS' };
let activeTab = 'pinout';
let server = null;       // /api/ping result when served by server.py
let codeFile = 'main/main.c';
let lastBuildLog = '';
const undoStack = [], redoStack = [];

// ---------------------------------------------------------------- state
function loadLocal() {
  try { const t = localStorage.getItem(STORE_KEY); return t ? normalize(JSON.parse(t)) : null; } catch (e) { return null; }
}
function saveLocal() { try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) { /* storage unavailable */ } }
// Validate everything that comes from a file or localStorage: unknown values fall back to defaults.
function normalize(o) {
  if (!o || typeof o !== 'object') return MODEL.defaultState();
  useChip(CHIPS[o.chip] ? o.chip : 'esp32s3');   // pins/params below are validated against this chip
  const d = MODEL.defaultState();
  const out = { ...d, project: { ...d.project }, sys: { ...d.sys }, pins: {}, periph: {} };
  const pj = o.project || {};
  if (typeof pj.name === 'string') out.project.name = MODEL.cIdent(pj.name) || d.project.name;
  if (typeof pj.outDir === 'string') out.project.outDir = pj.outDir;
  out.part = typeof o.part === 'string' && PARTS.byId[o.part] && PARTS.byId[o.part].chip === CHIP.target ? o.part : CHIP.target;   // older files: bare chip, no pin limits
  if (pj.toolchain === 'idf' || pj.toolchain === 'pio') out.project.toolchain = pj.toolchain;
  ['pioEnv', 'pioBoard', 'folder', 'srcDir'].forEach(k => { if (typeof pj[k] === 'string' && /^[\w.\-]*$/.test(pj[k])) out.project[k] = pj[k]; });
  if (!out.project.pioEnv) out.project.pioEnv = d.project.pioEnv;
  if (!out.project.pioBoard) out.project.pioBoard = d.project.pioBoard;
  ['example', 'resetSdkconfig'].forEach(k => { if (typeof pj[k] === 'boolean') out.project[k] = pj[k]; });
  const allDefs = [...SYS_DEFS.clock, ...SYS_DEFS.memory, ...SYS_DEFS.debug];
  out.chip = CHIP.target;
  allDefs.forEach(def => {
    const v = o.sys && o.sys[def.key];
    if (def.options.some(([k]) => k === v)) out.sys[def.key] = v;
  });
  for (const g in (o.pins || {})) {
    const p = o.pins[g];
    if (!CHIP.pinByGpio[g] || !p || typeof p.sig !== 'string' || !CHIP.periphOfSignal(p.sig)) continue;
    const a = CHIP.adcOf(+g);
    if (/^ADC/.test(p.sig) && !(a && p.sig === `ADC${a.unit}_CH${a.ch}`)) continue;
    out.pins[g] = { sig: p.sig, label: cleanLabel(p.label), params: {} };
    CHIP.pinParams(p.sig).forEach(def => { const v = p.params && p.params[def.key]; if (validParam(def, v)) out.pins[g].params[def.key] = v; });
  }
  for (const id in (o.periph || {})) {
    const P = CHIP.periphs[id]; if (!P || !o.periph[id]) continue;
    out.periph[id] = {};
    P.params.forEach(def => { const v = o.periph[id][def.key]; if (validParam(def, v)) out.periph[id][def.key] = v; });
  }
  return out;
}
function validParam(def, v) {
  if (v === undefined || v === null) return false;
  if (def.type === 'select') return def.options.some(([k]) => String(k) === String(v));
  if (def.type === 'bool') return typeof v === 'boolean';
  if (def.type === 'number') return typeof v === 'number' && isFinite(v);
  return typeof v === 'string';
}
// Labels become C identifiers (#define LABEL_PIN), so restrict them like CubeMX does.
function cleanLabel(l) { return typeof l === 'string' ? l.trim().replace(/[^A-Za-z0-9_]/g, '_').slice(0, 40) : ''; }
function commit(fn, opts = {}) {
  undoStack.push(JSON.stringify(S));
  if (undoStack.length > 150) undoStack.shift();
  redoStack.length = 0;
  fn();
  saveLocal();
  if (!opts.quiet) renderAll();
}
function undo() { if (!undoStack.length) return; redoStack.push(JSON.stringify(S)); S = JSON.parse(undoStack.pop()); useChip(S.chip); saveLocal(); renderAll(); toast('Undo'); }
function redo() { if (!redoStack.length) return; undoStack.push(JSON.stringify(S)); S = JSON.parse(redoStack.pop()); useChip(S.chip); saveLocal(); renderAll(); toast('Redo'); }

// ---------------------------------------------------------------- helpers
function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => t.hidden = true, ms);
}
const desktop = () => !!(window.pywebview && window.pywebview.api && typeof window.pywebview.api.save_file === 'function');
async function native(fn, ...args) {
  try { return await window.pywebview.api[fn](...args); } catch (e) { toast(`${fn} failed: ${e && e.message ? e.message : e}`, 5000); return null; }
}
async function download(name, data, type = 'application/octet-stream') {
  if (desktop()) {
    let content = data, b64 = false;
    if (data instanceof Blob) {
      const bytes = new Uint8Array(await data.arrayBuffer());
      let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      content = btoa(bin); b64 = true;
    }
    const p = await native('save_file', name, content, b64);
    if (p) toast('Saved ' + p);
    return p;
  }
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 500);
}
async function api(path, body) {
  const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  const j = await r.json().catch(() => ({ ok: false, error: 'Bad response from server' }));
  if (!j.ok) throw new Error(j.error || 'Request failed');
  return j;
}
const reserved = () => MODEL.reserved(S.sys, S.part);
const onboard = g => { const pp = MODEL.partPins(S.part); return (pp && pp.onboard && pp.onboard[g]) || ''; };
const shortSig = s => s;
function sigOwner(sig) { return MODEL.gpioOfSignal(S, sig); }
function joinPath(a, b) { if (!a) return b; const sep = a.includes('\\') ? '\\' : '/'; return a.replace(/[\\/]+$/, '') + sep + b; }
function projectDir() { return S.project.outDir ? joinPath(S.project.outDir, S.project.folder || MODEL.cIdent(S.project.name) || 'my_project') : ''; }
const TOOLCHAINS = { idf: 'ESP-IDF (idf.py, CMake)', pio: 'PlatformIO (framework = espidf)' };

// Preferred free pins when auto-assigning (strapping / special pins last)
function freePin(prefer) {
  const res = reserved();
  const ok = g => g !== undefined && !S.pins[g] && !res[g];
  if (ok(prefer)) return prefer;
  return (CHIP.preferred || CHIP.gpios).find(ok) ?? CHIP.gpios.find(g => ok(g) && !CHIP.isInputOnly(g));
}

// ---------------------------------------------------------------- pin ops
function assign(g, sig) {
  commit(() => {
    const old = S.pins[g];
    if (!sig) { delete S.pins[g]; return; }
    const pid = CHIP.periphOfSignal(sig);
    let moved = null;
    if (pid !== 'GPIO') {
      const prev = sigOwner(sig);
      if (prev !== null && prev !== g) { moved = S.pins[prev]; delete S.pins[prev]; toast(`${sig} moved from GPIO${prev} to GPIO${g}`); }
    }
    // a moved signal keeps its label and settings; otherwise keep this pin's label
    if (moved) S.pins[g] = { sig, label: moved.label || (old ? old.label : ''), params: moved.params || {} };
    else S.pins[g] = { sig, label: old ? old.label : '', params: old && old.sig === sig ? old.params : {} };
  });
}
function setLabel(g, label) {
  const l = cleanLabel(label);
  if (l !== label.trim()) toast(`Labels are C identifiers — saved as "${l}"`);
  commit(() => { if (S.pins[g]) S.pins[g].label = l; });
}
function setPinParam(g, key, val) {
  commit(() => { const p = S.pins[g]; if (!p) return; p.params = p.params || {}; p.params[key] = val; });
}
function setParam(id, key, val) {
  commit(() => { S.periph[id] = S.periph[id] || {}; S.periph[id][key] = val; });
}
function setSys(key, val) { commit(() => { S.sys[key] = val; }); }

function enablePeriph(id) {
  const p = CHIP.periphs[id];
  if (id === 'GPTIMER') { setParam(id, 't0_en', true); return; }
  let msg = '', placed = 0;
  commit(() => {
    const res = reserved();
    const put = (sig, g) => { if (g !== undefined) S.pins[g] = { sig, label: '', params: {} }; };
    if (p.fixed) {
      const sig = p.signals.find(s => !S.pins[p.fixed[s]] && !res[p.fixed[s]]);
      if (sig) { put(sig, p.fixed[sig]); placed++; } else msg = `No free ${id} channel pins`;
      return;
    }
    const defs = p.defaults || {};
    let keys = Object.keys(defs);
    if (!keys.length) {  // LEDC / RMT: next unused channel
      const s = p.signals.find(x => sigOwner(x) === null);
      keys = s ? [s.slice(s.lastIndexOf('_') + 1)] : [];
    }
    keys.forEach(k => {
      const sig = p.signals.find(s => s.endsWith('_' + k));
      if (!sig || sigOwner(sig) !== null) return;
      const g = freePin(defs[k]);
      if (g === undefined) { msg = 'No free pins left'; return; }
      put(sig, g); placed++;
    });
  });
  toast(msg || (placed ? `${id}: ${placed} pin${placed > 1 ? 's' : ''} assigned — adjust them in the table or on the chip` : `${id}: all its signals already have pins`));
}
function disablePeriph(id) {
  commit(() => {
    if (id === 'GPTIMER') { range(CHIP.periphs.GPTIMER.count).forEach(t => { S.periph.GPTIMER = S.periph.GPTIMER || {}; S.periph.GPTIMER[`t${t}_en`] = false; }); return; }
    for (const g in S.pins) if (CHIP.periphOfSignal(S.pins[g].sig) === id) delete S.pins[g];
  });
}

// ---------------------------------------------------------------- status
let issuesCache = [];
function pinStatus(g) {
  if (reserved()[g]) return S.pins[g] ? 'err' : 'res';
  if (!S.pins[g]) return 'free';
  const lv = issuesCache.filter(i => i.gpio === g).map(i => i.level);
  const pid = CHIP.periphOfSignal(S.pins[g].sig);
  const plv = issuesCache.filter(i => i.periph === pid).map(i => i.level);
  if (lv.includes('error') || plv.includes('error')) return 'err';
  if (lv.includes('warn')) return 'warn';
  return 'ok';
}
function periphStatus(id) {
  if (id === 'SYS') return issuesCache.some(i => !i.gpio && !i.periph && i.level === 'error') ? 'err' : 'sys';
  if (id === 'UART0' && S.sys.console === 'uart0') return 'sys';
  if (!MODEL.enabled(S, id)) return '';
  const lv = issuesCache.filter(i => i.periph === id).map(i => i.level);
  return lv.includes('error') ? 'err' : lv.includes('warn') ? 'warn' : 'on';
}

// ---------------------------------------------------------------- render: tree
function renderTree() {
  const el = $('#tree'); el.innerHTML = '';
  const cats = { 'System Core': ['SYS', 'GPIO'], Analog: [], Timers: [], Connectivity: [], Multimedia: [] };
  CHIP.periphOrder.forEach(id => { const p = CHIP.periphs[id]; if (p && id !== 'GPIO') cats[p.cat].push(id); });
  for (const c in cats) {
    el.appendChild(h(`<h4>${c}</h4>`));
    cats[c].forEach(id => {
      const title = id === 'SYS' ? 'SYS (flash, USB, debug)' : CHIP.periphs[id].title;
      const st = periphStatus(id);
      let count = '';
      if (id === 'GPIO') { const n = Object.values(S.pins).filter(p => p.sig.startsWith('GPIO_')).length; count = n ? n : ''; }
      else if (id !== 'SYS' && id !== 'GPTIMER') { const n = Object.keys(MODEL.periphPins(S, id)).length; count = n ? n + ' pin' + (n > 1 ? 's' : '') : ''; }
      const it = h(`<div class="item ${selection.kind === 'periph' && selection.id === id ? 'sel' : ''}"><span class="dot ${st}"></span>${esc(title)}<small>${count}</small></div>`);
      it.onclick = () => { selection = { kind: 'periph', id }; renderTree(); renderConfig(); renderChip(); };
      el.appendChild(it);
    });
  }
}

// ---------------------------------------------------------------- forms
function formFor(defs, values, onChange) {
  const f = h('<div class="form"></div>');
  defs.forEach(d => {
    const id = 'f_' + Math.random().toString(36).slice(2);
    f.appendChild(h(`<label for="${id}">${esc(d.label)}</label>`));
    let inp;
    const v = values[d.key];
    if (d.type === 'select') {
      inp = h(`<select id="${id}">${d.options.map(([k, l]) => `<option value="${esc(k)}" ${String(v) === String(k) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`);
      inp.onchange = () => onChange(d.key, inp.value);
    } else if (d.type === 'bool') {
      inp = h(`<input id="${id}" type="checkbox" ${v ? 'checked' : ''}>`);
      inp.onchange = () => onChange(d.key, inp.checked);
    } else if (d.type === 'number') {
      inp = h(`<input id="${id}" type="number" value="${esc(v)}" ${d.min !== undefined ? `min="${d.min}"` : ''} ${d.max !== undefined ? `max="${d.max}"` : ''}>`);
      inp.onchange = () => {
        let n = Number(inp.value);
        if (inp.value.trim() === '' || !isFinite(n)) n = d.def;
        n = Math.round(n);
        if (d.min !== undefined) n = Math.max(d.min, n);
        if (d.max !== undefined) n = Math.min(d.max, n);
        onChange(d.key, n);
      };
    } else {
      inp = h(`<input id="${id}" value="${esc(v)}" spellcheck="false">`);
      inp.onchange = () => onChange(d.key, inp.value);
    }
    f.appendChild(inp);
    if (d.help) f.appendChild(h(`<div class="help">${esc(d.help)}</div>`));
  });
  return f;
}

let SYS_DEFS = null;
// System settings rows; the options come from the current chip (CHIP.sysOptions).
function buildSysDefs() {
  const o = CHIP.sysOptions, sp = CHIP.sysPins;
  const S_ = (key, label) => ({ key, label, type: 'select', options: o[key] || [] });
  SYS_DEFS = {
    clock: [S_('cpu', 'CPU frequency'), S_('rtcClk', 'RTC slow clock'),
      { key: 'tick', label: 'FreeRTOS tick rate', type: 'select', options: [['100', '100 Hz'], ['1000', '1000 Hz']] }],
    memory: [S_('flashMode', 'Flash mode'), S_('flashFreq', 'Flash frequency'), S_('flashSize', 'Flash size'),
      S_('psram', 'PSRAM'), S_('psramFreq', 'PSRAM frequency')].filter(d => d.options.length && !(d.key === 'psramFreq' && o.psram.length < 2)),
    debug: [S_('usb', sp.usb ? `USB pins (GPIO${sp.usb[0]}/${sp.usb[1]})` : 'USB'), S_('console', 'Console / logs'), S_('jtag', 'JTAG debug'),
      { key: 'logLevel', label: 'Log level', type: 'select', options: ['none', 'error', 'warn', 'info', 'debug', 'verbose'].map(x => [x, x[0].toUpperCase() + x.slice(1)]) }]
      .filter(d => d.options.length > 1),
  };
}
function useChip(target) { if (!CHIP || CHIP.target !== target || !SYS_DEFS) { setChip(target); buildSysDefs(); } return CHIP; }

function sysPanel(container) {
  container.appendChild(h('<h3>Debug &amp; USB</h3>'));
  container.appendChild(formFor(SYS_DEFS.debug, S.sys, setSys));
  container.appendChild(h('<h3>Flash &amp; PSRAM</h3>'));
  container.appendChild(formFor(SYS_DEFS.memory, S.sys, setSys));
  container.appendChild(h('<h3>Clocks</h3>'));
  container.appendChild(formFor(SYS_DEFS.clock, S.sys, setSys));
  const res = reserved();
  const rows = Object.keys(res).map(Number).sort((a, b) => a - b).map(g => `<tr><td>GPIO${g}</td><td>${esc(res[g])}</td></tr>`).join('');
  container.appendChild(h('<h3>Pins reserved by system settings</h3>'));
  container.appendChild(h(`<table class="grid"><tr><th>GPIO</th><th>Used for</th></tr>${rows}</table>`));
}

// ---------------------------------------------------------------- render: config panel
function gpioSelect(sig, current, allowed) {
  const res = reserved();
  const opts = ['<option value="">— not used —</option>'];
  (allowed || CHIP.gpios).forEach(g => {
    const p = S.pins[g];
    let tag = '';
    if (res[g]) tag = ' (reserved)';
    else if (p && g !== current) tag = ` (${p.sig})`;
    else if (CHIP.strapping[g]) tag = ' (strapping)';
    opts.push(`<option value="${g}" ${g === current ? 'selected' : ''} ${res[g] ? 'disabled' : ''}>GPIO${g}${esc(tag)}</option>`);
  });
  const s = h(`<select>${opts.join('')}</select>`);
  s.onchange = () => {
    const v = s.value === '' ? null : +s.value;
    commit(() => {
      const src = current !== null && current !== undefined ? S.pins[current] : null;
      if (src) delete S.pins[current];
      if (v !== null) {
        const old = S.pins[v];
        if (old && old.sig !== sig) toast(`GPIO${v} was ${old.sig} — replaced`);
        S.pins[v] = { sig, label: src ? src.label : '', params: src ? src.params : {} };  // label/settings move with the signal
      }
    });
  };
  return s;
}

function labelInput(g) {
  const i = h(`<input placeholder="label" value="${esc(S.pins[g] ? S.pins[g].label : '')}" spellcheck="false">`);
  i.onchange = () => setLabel(g, i.value);
  return i;
}

function renderConfig() {
  const el = $('#config'); el.innerHTML = '';
  if (selection.kind === 'pin') return renderPinConfig(el, selection.gpio, selection.pinNo);
  const id = selection.id;
  if (id === 'SYS') {
    el.appendChild(h('<h2>System</h2>'));
    el.appendChild(h('<div class="sub">Flash, PSRAM, USB, console and debug — these decide which pins are reserved.</div>'));
    sysPanel(el);
    return;
  }
  const P = CHIP.periphs[id];
  const st = periphStatus(id);
  el.appendChild(h(`<h2>${esc(P.title)}</h2>`));
  el.appendChild(h(`<div class="sub">${esc(P.cat)} · ${st === 'sys' ? 'used by system console' : st ? 'enabled' : 'disabled'}</div>`));
  issuesCache.filter(i => i.periph === id).forEach(i => el.appendChild(h(`<div class="note ${i.level === 'error' ? 'err' : i.level === 'warn' ? 'warn' : ''}">${esc(i.msg)}</div>`)));

  if (id === 'GPIO') return renderGpioPanel(el);
  if (id === 'UART0' && S.sys.console === 'uart0') {
    el.appendChild(h(`<div class="note">UART0 is used as the log console on GPIO${CHIP.sysPins.uart0.join('/')}. Switch the console to another output in SYS to use UART0 for your own data.</div>`));
    const b = h('<button>Open SYS settings</button>'); b.onclick = () => { selection = { kind: 'periph', id: 'SYS' }; renderAll(); };
    el.appendChild(b); return;
  }

  el.appendChild(h('<h3>Mode</h3>'));
  const row = h('<div class="btnrow"></div>');
  const en = MODEL.enabled(S, id);
  const be = h(`<button class="primary">${en ? 'Add default pins' : 'Enable'}</button>`); be.onclick = () => enablePeriph(id);
  const bd = h('<button class="danger">Disable</button>'); bd.disabled = !en; bd.onclick = () => disablePeriph(id);
  if (!(en && (P.fixed || id === 'GPTIMER'))) row.appendChild(be);
  row.appendChild(bd); el.appendChild(row);

  if (!P.pinless) {
    el.appendChild(h('<h3>Pins</h3>'));
    const t = h('<table class="grid"><tr><th>Signal</th><th>GPIO</th><th>Label</th></tr></table>');
    P.signals.forEach(sig => {
      const g = sigOwner(sig);
      const tr = h(`<tr><td>${esc(sig)}</td><td></td><td></td></tr>`);
      tr.children[1].appendChild(gpioSelect(sig, g, P.fixed ? [P.fixed[sig]] : null));
      if (g !== null) tr.children[2].appendChild(labelInput(g));
      t.appendChild(tr);
    });
    el.appendChild(t);
    if (id === 'SPI2' && CHIP.spi2IomuxPins.SCLK !== undefined) { const io = CHIP.spi2IomuxPins; el.appendChild(h(`<div class="note">SPI2 IO MUX pins (fastest): SCLK ${io.SCLK}, MOSI ${io.MOSI}, MISO ${io.MISO}, CS0 ${io.CS0}. Any other GPIO goes through the GPIO matrix.</div>`)); }
  }

  // per-channel pin parameters
  if (id === 'LEDC' || id === 'ADC1' || id === 'ADC2') {
    const pins = MODEL.periphPins(S, id);
    const keys = Object.keys(pins).sort();
    if (keys.length) {
      el.appendChild(h(`<h3>${id === 'LEDC' ? 'Channels' : 'Channel settings'}</h3>`));
      keys.forEach(k => {
        const g = pins[k];
        el.appendChild(h(`<div style="font-weight:600;margin:8px 0 4px">${esc(S.pins[g].sig)} · GPIO${g}${S.pins[g].label ? ' · ' + esc(S.pins[g].label) : ''}</div>`));
        el.appendChild(formFor(CHIP.pinParams(S.pins[g].sig), MODEL.pinParams(S, g), (key, v) => setPinParam(g, key, v)));
      });
    }
  }

  if (P.params.length) {
    el.appendChild(h('<h3>Parameter settings</h3>'));
    let defs = P.params;
    if (id === 'SPI2' || id === 'SPI3') {
      const pins = MODEL.periphPins(S, id);
      defs = defs.filter(d => !/^cs\d_/.test(d.key) || pins['CS' + d.key[2]] !== undefined);
    }
    if (id === 'LEDC') {
      const used = new Set(Object.values(MODEL.periphPins(S, id)).map(g => MODEL.pinParams(S, g).timer));
      defs = defs.filter(d => used.has(d.key[1]));
      if (!defs.length) el.appendChild(h('<div class="empty">Add a channel to configure its timer.</div>'));
    }
    if (id === 'GPTIMER') {
      const p = MODEL.params(S, id);
      defs = defs.filter(d => d.key.endsWith('_en') || p[`t${d.key[1]}_en`]);
    }
    el.appendChild(formFor(defs, MODEL.params(S, id), (k, v) => setParam(id, k, v)));
  }
}

function renderGpioPanel(el) {
  const gp = Object.keys(S.pins).map(Number).filter(g => S.pins[g].sig.startsWith('GPIO_')).sort((a, b) => a - b);
  el.appendChild(h('<h3>Add GPIO</h3>'));
  const row = h('<div class="btnrow"></div>');
  const res = reserved();
  const free = CHIP.gpios.filter(g => !S.pins[g] && !res[g]);
  const s = h(`<select>${free.map(g => `<option value="${g}">GPIO${g}${CHIP.strapping[g] ? ' (strapping)' : ''}</option>`).join('')}</select>`);
  const m = h('<select><option value="GPIO_Output">Output</option><option value="GPIO_Input">Input</option><option value="GPIO_EXTI">Interrupt (EXTI)</option></select>');
  const b = h('<button class="primary">Add</button>');
  b.onclick = () => { if (s.value !== '') assign(+s.value, m.value); };
  row.append(s, m, b); el.appendChild(row);

  el.appendChild(h('<h3>Configured GPIOs</h3>'));
  if (!gp.length) { el.appendChild(h('<div class="empty">No GPIOs yet. Click a pin on the chip or add one above.</div>')); return; }
  const t = h('<table class="grid"><tr><th>Pin</th><th>Mode</th><th>Label</th><th></th></tr></table>');
  gp.forEach(g => {
    const tr = h(`<tr class="click"><td><b>GPIO${g}</b></td><td></td><td></td><td></td></tr>`);
    const ms = h(`<select>${[['GPIO_Output', 'Output'], ['GPIO_Input', 'Input'], ['GPIO_EXTI', 'EXTI']].map(([k, l]) => `<option value="${k}" ${S.pins[g].sig === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`);
    ms.onchange = () => assign(g, ms.value);
    tr.children[1].appendChild(ms);
    tr.children[2].appendChild(labelInput(g));
    const ed = h('<button title="Pin settings">⚙</button>');
    ed.onclick = () => { selection = { kind: 'pin', gpio: g }; renderAll(); };
    tr.children[3].appendChild(ed);
    t.appendChild(tr);
  });
  el.appendChild(t);
  el.appendChild(h('<div class="note">Use ⚙ or click the pin on the chip for pull-ups, drive strength, initial level and interrupt edge.</div>'));
}

function renderPinConfig(el, g, pinNo) {
  const pinRow = g !== undefined && g !== null ? CHIP.pinByGpio[g] : CHIP.pins.find(p => p[0] === pinNo);
  if (!pinRow) return;
  if (pinRow[2] === null) {
    el.appendChild(h(`<h2>${esc(pinRow[1])}</h2>`));
    el.appendChild(h(`<div class="sub">Pin ${pinRow[0]} · ${{ pwr: 'Power', rf: 'RF input', ctl: 'Chip enable (active high, needs RC delay)', xtal: '40 MHz crystal' }[pinRow[3]] || ''}</div>`));
    el.appendChild(h('<div class="note">This pin has a fixed function and cannot be configured.</div>'));
    return;
  }
  const res = reserved()[g], pin = S.pins[g];
  const adc = CHIP.adcOf(g), touch = CHIP.touchOf(g), rtc = CHIP.rtcOf(g);
  el.appendChild(h(`<h2>GPIO${g}</h2>`));
  el.appendChild(h(`<div class="sub">Pin ${pinRow[0]} · ${esc(pinRow[1])}</div>`));
  const kv = [
    ['RTC GPIO', rtc !== null ? 'RTC_GPIO' + rtc : '—'],
    ['ADC', adc ? `ADC${adc.unit}_CH${adc.ch}` : '—'],
    ['Touch', touch ? 'TOUCH' + touch : '—'],
    ['IO MUX', CHIP.iomux[g] || 'GPIO matrix only'],
    ['Default drive', CHIP.driveDefault[g] || '20 mA'],
  ];
  el.appendChild(h(`<div class="kv">${kv.map(([k, v]) => `<b>${k}</b><span>${esc(v)}</span>`).join('')}</div>`));
  if (CHIP.strapping[g]) el.appendChild(h(`<div class="note warn">${esc(CHIP.strapping[g])}</div>`));
  if (onboard(g)) el.appendChild(h(`<div class="note">On ${esc(partName(S.part))}: ${esc(onboard(g))}</div>`));
  if (res) {
    el.appendChild(h(`<div class="note ${pin ? 'err' : ''}">Reserved: ${esc(res)}. Change this in SYS settings to free the pin.</div>`));
    if (!pin) return;
  }
  issuesCache.filter(i => i.gpio === g && !CHIP.strapping[g] || (i.gpio === g && !/Strapping/.test(i.msg))).forEach(i => el.appendChild(h(`<div class="note ${i.level === 'error' ? 'err' : i.level === 'warn' ? 'warn' : ''}">${esc(i.msg)}</div>`)));

  el.appendChild(h('<h3>Signal</h3>'));
  const groups = CHIP.signalsFor(g);
  const s = h(`<select><option value="">— Reset state —</option>${groups.map(gr => `<optgroup label="${esc(gr.group)}">${gr.sigs.map(sig => {
    const o = sig.startsWith('GPIO_') ? null : sigOwner(sig);
    return `<option value="${sig}" ${pin && pin.sig === sig ? 'selected' : ''}>${sig}${o !== null && o !== g ? ` (on GPIO${o})` : ''}</option>`;
  }).join('')}</optgroup>`).join('')}</select>`);
  s.onchange = () => assign(g, s.value || null);
  el.appendChild(s);
  if (!pin) return;
  const pid = CHIP.periphOfSignal(pin.sig);
  if (pid && pid !== 'GPIO') {
    const go = h(`<button style="margin-left:6px">Open ${esc(pid)} settings</button>`);
    go.onclick = () => { selection = { kind: 'periph', id: pid }; renderAll(); };
    el.appendChild(go);
  }
  el.appendChild(h('<h3>User label</h3>'));
  const li = labelInput(g); li.style.width = '100%'; el.appendChild(li);
  el.appendChild(h('<div class="help" style="color:var(--muted);font-size:11px;margin-top:3px">Generates <code>#define LABEL_PIN GPIO_NUM_x</code> in board_pins.h</div>'));
  const defs = CHIP.pinParams(pin.sig);
  if (defs.length) {
    el.appendChild(h('<h3>Pin settings</h3>'));
    el.appendChild(formFor(defs, MODEL.pinParams(S, g), (k, v) => setPinParam(g, k, v)));
  }
}

// ---------------------------------------------------------------- render: chip
const VB0 = { x: 0, y: 0, w: 1100, h: 1100 };
let vb = { ...VB0 };
const BODY = { a: 300, b: 800 };
function pinGeom(no) {
  const n = CHIP.pins.length / 4;
  const i = (no - 1) % n, side = Math.floor((no - 1) / n); // 0 left,1 bottom,2 right,3 top
  const pitch = (BODY.b - BODY.a) / (n + 1), L = 80, W = Math.min(24, pitch * 0.72);
  const off = BODY.a + pitch * (i + 1);
  if (side === 0) return { side, x: BODY.a - L, y: off - W / 2, w: L, h: W, cx: BODY.a - L / 2, cy: off };
  if (side === 1) return { side, x: off - W / 2, y: BODY.b, w: W, h: L, cx: off, cy: BODY.b + L / 2 };
  if (side === 2) { const o = BODY.b - pitch * (i + 1); return { side, x: BODY.b, y: o - W / 2, w: L, h: W, cx: BODY.b + L / 2, cy: o }; }
  const o = BODY.b - pitch * (i + 1);
  return { side, x: o - W / 2, y: BODY.a - L, w: W, h: L, cx: o, cy: BODY.a - L / 2 };
}
const FILL = { free: 'var(--pin-free)', ok: 'var(--pin-ok)', warn: 'var(--pin-warn)', err: 'var(--pin-err)', res: 'var(--pin-res)', pwr: 'var(--pin-pwr)' };

function renderChip() {
  const svg = $('#chip');
  const q = $('#pinSearch').value.trim().toLowerCase();
  const res = reserved();
  let out = `<rect x="${BODY.a}" y="${BODY.a}" width="${BODY.b - BODY.a}" height="${BODY.b - BODY.a}" rx="14" fill="var(--body)"/>` +
    `<circle cx="${BODY.a + 22}" cy="${BODY.a + 22}" r="7" fill="var(--body-text)" opacity=".6"/>` +
    `<text class="bodytext" x="550" y="530" font-size="40" font-weight="700">${CHIP.name}</text>` +
    `<text class="bodytext" x="550" y="568" font-size="18">${CHIP.pkg}</text>` +
    `<text class="bodytext" x="550" y="600" font-size="14" opacity=".7">${esc(CHIP.core || '')}</text>`;
  const selG = selection.kind === 'pin' ? selection.gpio : null;
  const periphSel = selection.kind === 'periph' ? selection.id : null;
  CHIP.pins.forEach(([no, name, g, kind]) => {
    const G = pinGeom(no);
    const st = g === null ? 'pwr' : pinStatus(g);
    const pin = g !== null ? S.pins[g] : null;
    let label = '', usr = false;
    if (pin) { label = pin.label ? `${pin.label}` : pin.sig; usr = !!pin.label; if (pin.label) label += ` · ${pin.sig}`; }
    else if (g !== null && res[g]) label = res[g].replace(' (console)', '').replace('SPI flash/PSRAM bus', 'FLASH').replace(/Octal flash\/PSRAM.*/, 'OCTAL SPI');
    const hay = `${name} gpio${g} ${pin ? pin.sig + ' ' + pin.label : ''} ${label}`.toLowerCase();
    let cls = 'pin';
    if ((selG !== null && selG === g) || (selection.kind === 'pin' && selection.pinNo === no)) cls += ' sel';
    if (q && hay.includes(q)) cls += ' hit';
    if (q && !hay.includes(q)) cls += ' dim';
    if (periphSel && periphSel !== 'SYS' && pin && CHIP.periphOfSignal(pin.sig) === periphSel) cls += ' hit';
    const vert = G.side === 1 || G.side === 3;
    const nameTxt = name.length > 10 ? name.slice(0, 10) : name;
    const nameEl = vert
      ? `<text class="pname" transform="translate(${G.cx + 3.5},${G.cy}) rotate(-90)" text-anchor="middle">${nameTxt}</text>`
      : `<text class="pname" x="${G.cx}" y="${G.cy + 3.5}" text-anchor="middle">${nameTxt}</text>`;
    let lab = '';
    if (label) {
      const L = esc(label.length > 26 ? label.slice(0, 25) + '…' : label);
      const c = `plabel${usr ? ' usr' : ''}`;
      if (G.side === 0) lab = `<text class="${c}" x="${G.x - 8}" y="${G.cy + 4.5}" text-anchor="end">${L}</text>`;
      if (G.side === 2) lab = `<text class="${c}" x="${G.x + G.w + 8}" y="${G.cy + 4.5}">${L}</text>`;
      if (G.side === 3) lab = `<text class="${c}" transform="translate(${G.cx + 4.5},${G.y - 8}) rotate(-90)">${L}</text>`;
      if (G.side === 1) lab = `<text class="${c}" transform="translate(${G.cx + 4.5},${G.y + G.h + 8}) rotate(-90)" text-anchor="end">${L}</text>`;
    }
    const numPos = G.side === 0 ? [BODY.a + 12, G.cy + 3.5] : G.side === 2 ? [BODY.b - 12, G.cy + 3.5] : G.side === 1 ? [G.cx, BODY.b - 8] : [G.cx, BODY.a + 15];
    out += `<g class="${cls}" data-no="${no}"><title>${esc(`Pin ${no} · ${name}${g !== null ? ' · GPIO' + g : ''}${pin ? ' · ' + pin.sig : ''}${g !== null && res[g] ? ' · reserved: ' + res[g] : ''}${g !== null && onboard(g) ? ' · on board: ' + onboard(g) : ''}`)}</title>` +
      `<rect x="${G.x}" y="${G.y}" width="${G.w}" height="${G.h}" rx="3" fill="${FILL[st]}"/>${nameEl}</g>` + lab +
      `<text class="pnum" x="${numPos[0]}" y="${numPos[1]}" text-anchor="middle">${no}</text>`;
  });
  svg.innerHTML = out;
  svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
}

// zoom & pan
(function setupPanZoom() {
  const wrap = $('#svgwrap'), svg = $('#chip');
  let drag = null;
  wrap.addEventListener('wheel', e => {
    e.preventDefault();
    const k = e.deltaY > 0 ? 1.12 : 1 / 1.12;
    const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());   // cursor in viewBox units
    zoomAt(k, (p.x - vb.x) / vb.w, (p.y - vb.y) / vb.h);
  }, { passive: false });
  wrap.addEventListener('pointerdown', e => { if (e.button !== 0) return; drag = { x: e.clientX, y: e.clientY, vb: { ...vb }, moved: false }; });
  window.addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) { drag.moved = true; wrap.classList.add('drag'); }
    if (!drag.moved) return;
    const r = svg.getBoundingClientRect();
    const s = Math.max(drag.vb.w / r.width, drag.vb.h / r.height);
    vb.x = drag.vb.x - dx * s; vb.y = drag.vb.y - dy * s;
    svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
  });
  window.addEventListener('pointerup', e => {
    if (!drag) return;
    const moved = drag.moved; drag = null; wrap.classList.remove('drag');
    if (moved) return;
    const g = e.target.closest && e.target.closest('.pin');
    if (g) onPinClick(+g.dataset.no, e);
  });
  wrap.addEventListener('contextmenu', e => { const g = e.target.closest('.pin'); if (g) { e.preventDefault(); onPinClick(+g.dataset.no, e); } });
  $('#zoomIn').onclick = () => zoomAt(1 / 1.25, .5, .5);
  $('#zoomOut').onclick = () => zoomAt(1.25, .5, .5);
  $('#zoomFit').onclick = () => { vb = { ...VB0 }; renderChip(); };
  function zoomAt(k, fx, fy) {
    const nw = Math.min(2200, Math.max(220, vb.w * k)), nh = nw;
    vb.x += (vb.w - nw) * fx; vb.y += (vb.h - nh) * fy; vb.w = nw; vb.h = nh;
    svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
  }
})();

// ---------------------------------------------------------------- pin popup menu
function onPinClick(no, ev) {
  const row = CHIP.pins.find(p => p[0] === no);
  const g = row[2];
  selection = g === null ? { kind: 'pin', gpio: null, pinNo: no } : { kind: 'pin', gpio: g, pinNo: no };
  renderTree(); renderConfig(); renderChip();
  if (g === null) { closeMenu(); return; }
  openMenu(g, ev.clientX, ev.clientY);
}
function closeMenu() { $('#pinMenu').hidden = true; }
function openMenu(g, x, y) {
  const m = $('#pinMenu');
  const res = reserved()[g], pin = S.pins[g];
  m.innerHTML = '';
  const head = h(`<div class="mhead"><b>GPIO${g} · pin ${CHIP.pinByGpio[g][0]}</b><input placeholder="Filter signals…" spellcheck="false"></div>`);
  const body = h('<div class="mbody"></div>');
  m.append(head, body);
  const filter = head.querySelector('input');
  const build = () => {
    const f = filter.value.trim().toLowerCase();
    body.innerHTML = '';
    if (res) {
      body.appendChild(h(`<div class="mi taken">Reserved: ${esc(res)}</div>`));
      const go = h('<div class="mi">Open SYS settings…</div>');
      go.onclick = () => { closeMenu(); selection = { kind: 'periph', id: 'SYS' }; renderAll(); };
      body.appendChild(go);
      if (!pin) return;
    }
    if (pin) {
      const r = h('<div class="mi">Reset state</div>'); r.onclick = () => { closeMenu(); assign(g, null); }; body.appendChild(r);
      const l = h('<div class="mi">Enter user label…</div>');
      l.onclick = () => { closeMenu(); const v = prompt(`Label for GPIO${g}`, pin.label || ''); if (v !== null) setLabel(g, v); };
      body.appendChild(l);
      body.appendChild(h('<div class="msep"></div>'));
    }
    CHIP.signalsFor(g).forEach(gr => {
      const sigs = gr.sigs.filter(s => !f || s.toLowerCase().includes(f) || gr.group.toLowerCase().includes(f));
      if (!sigs.length) return;
      body.appendChild(h(`<div class="mgroup">${esc(gr.group)}</div>`));
      sigs.forEach(sig => {
        const o = sig.startsWith('GPIO_') ? null : sigOwner(sig);
        const it = h(`<div class="mi ${pin && pin.sig === sig ? 'cur' : ''} ${o !== null && o !== g ? 'taken' : ''}" data-sig="${sig}"><span>${sig}</span>${o !== null && o !== g ? `<small>GPIO${o}</small>` : ''}</div>`);
        it.onclick = () => { closeMenu(); assign(g, sig); };
        body.appendChild(it);
      });
    });
  };
  filter.oninput = build;
  filter.onkeydown = e => { if (e.key === 'Enter') { const first = body.querySelector('.mi[data-sig]:not(.taken)'); if (first) first.click(); } };
  build();
  m.hidden = false;
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(x + 8, innerWidth - r.width - 8) + 'px';
  m.style.top = Math.max(8, Math.min(y + 8, innerHeight - r.height - 8)) + 'px';
  setTimeout(() => filter.focus(), 0);
}
document.addEventListener('pointerdown', e => { if (!$('#pinMenu').hidden && !e.target.closest('#pinMenu') && !e.target.closest('.pin')) closeMenu(); });

// ---------------------------------------------------------------- issues
function renderIssues() {
  const n = { error: 0, warn: 0, info: 0 };
  issuesCache.forEach(i => n[i.level]++);
  $('#issueHead').innerHTML = `<span class="e">● ${n.error} error${n.error === 1 ? '' : 's'}</span><span class="w">● ${n.warn} warning${n.warn === 1 ? '' : 's'}</span><span class="i">● ${n.info} note${n.info === 1 ? '' : 's'}</span><span style="margin-left:auto;color:var(--muted);font-weight:400">${$('#issues').classList.contains('open') ? 'hide ▾' : 'show ▴'}</span>`;
  const list = $('#issueList'); list.innerHTML = '';
  const order = { error: 0, warn: 1, info: 2 };
  [...issuesCache].sort((a, b) => order[a.level] - order[b.level]).forEach(i => {
    const it = h(`<div class="issue ${i.level}"><span class="lv">${i.level.toUpperCase()}</span><span>${esc(i.msg)}</span></div>`);
    it.onclick = () => {
      activateTab('pinout');
      if (i.gpio !== undefined) selection = { kind: 'pin', gpio: i.gpio, pinNo: CHIP.pinByGpio[i.gpio][0] };
      else if (i.periph) selection = { kind: 'periph', id: i.periph };
      else selection = { kind: 'periph', id: 'SYS' };
      renderAll();
    };
    list.appendChild(it);
  });
}
$('#issueHead').onclick = () => { $('#issues').classList.toggle('open'); renderIssues(); };

// ---------------------------------------------------------------- clock view
function renderClock() {
  const el = $('#clockwrap'); el.innerHTML = '';
  const sys = S.sys, F = CHIP.features, O = CHIP.sysOptions;
  const cpu = +sys.cpu;
  const rtcF = F.rtcFreq[sys.rtcClk] || '';
  const used = Object.keys(CHIP.periphs).filter(id => !['GPIO', 'ADC1', 'ADC2'].includes(id) && MODEL.enabled(S, id));
  const box = (x, y, w, title, inner, cls = '') => `<div class="cb ${cls}" style="left:${x}px;top:${y}px;width:${w}px"><b>${title}</b>${inner}</div>`;
  const selHtml = (key, opts) => `<select data-sys="${key}">${(opts || []).map(([k, l]) => `<option value="${k}" ${sys[key] === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const rtcOpts = O.rtcClk || [];
  const rtcBoxes = rtcOpts.map(([k, l], i) => box(20, 370 + i * 70, 260, l.replace(/\s*\(.*\)/, ''), `<div class="f">${F.rtcFreq[k] || ''}</div>`, sys.rtcClk === k ? '' : 'off')).join('');
  const rtcPaths = rtcOpts.map(([k], i) => `<path class="${sys.rtcClk === k ? 'on' : ''}" d="M280 ${395 + i * 70} H340 V455 H420"/>`).join('');
  const html = `<div class="clk">
    <svg viewBox="0 0 1080 660" preserveAspectRatio="none">
      <path class="on" d="M160 85 H220"/><path class="on" d="M360 85 H420"/><path class="on" d="M590 85 H640"/>
      <path class="on" d="M290 112 V175 H640"/><path class="on" d="M780 175 H840"/>
      <path d="M90 112 V265 H640"/><path d="M780 265 H840"/>
      ${rtcPaths}
      <path class="on" d="M590 465 H640"/>
    </svg>
    <div class="ctitle" style="left:20px;top:20px">Main clock</div>
    ${box(20, 50, 140, 'XTAL', `<div class="f">${F.xtalMHz} MHz</div>external crystal`)}
    ${box(220, 50, 140, 'PLL', `<div class="f">${F.pllMHz} MHz</div>SPLL`)}
    ${box(420, 40, 170, 'CPU clock mux', selHtml('cpu', O.cpu), 'mux')}
    ${box(640, 50, 140, 'CPU_CLK', `<div class="f">${cpu} MHz</div>${F.cores > 1 ? F.cores + ' × ' : ''}${esc(F.cpuName)}`)}
    ${box(640, 145, 140, 'APB_CLK', '<div class="f">80 MHz</div>peripheral bus')}
    ${box(840, 120, 220, 'Peripherals', used.length ? used.map(u => `<span class="tag">${u}</span>`).join('') : '<span style="color:var(--muted)">none enabled</span>')}
    ${box(640, 235, 140, 'XTAL_CLK', `<div class="f">${F.xtalMHz} MHz</div>ADC, timers (opt.)`)}
    ${box(840, 240, 220, 'Notes', '<span style="font-size:11px;color:var(--muted)">Drivers pick their default source (APB / XTAL / PLL) via <code>*_CLK_SRC_DEFAULT</code>.</span>')}
    <div class="ctitle" style="left:20px;top:340px">RTC / low-power clock</div>
    ${rtcBoxes}
    ${box(420, 430, 170, 'RTC_SLOW mux', selHtml('rtcClk', rtcOpts), 'mux')}
    ${box(640, 440, 140, 'RTC_SLOW_CLK', `<div class="f">${rtcF}</div>RTC timer, deep sleep`)}
    <div class="ctitle" style="left:840px;top:340px">Memory</div>
    ${box(840, 370, 220, 'SPI flash', selHtml('flashMode', O.flashMode) + selHtml('flashFreq', O.flashFreq) + selHtml('flashSize', O.flashSize), 'mux')}
    ${O.psram && O.psram.length > 1 ? box(840, 530, 220, 'PSRAM', selHtml('psram', O.psram) + selHtml('psramFreq', O.psramFreq), sys.psram === 'none' ? '' : 'mux') : ''}
  </div>`;
  el.innerHTML = html;
  el.querySelectorAll('select[data-sys]').forEach(s => s.onchange = () => setSys(s.dataset.sys, s.value));
  const card = h('<div class="card" style="max-width:1080px;margin:16px auto 0"><h3>System settings</h3></div>');
  const inner = h('<div></div>');
  sysPanel(inner);
  card.appendChild(inner);
  el.appendChild(card);
}

// ---------------------------------------------------------------- project manager
function renderPM() {
  const el = $('#pm'); el.innerHTML = '';
  const c1 = h('<div class="card"><h3>Project</h3></div>');
  const f = h('<div class="form"></div>');
  f.appendChild(h('<label>Project name</label>'));
  const ni = h(`<input value="${esc(S.project.name)}" spellcheck="false">`);
  ni.onchange = () => commit(() => { S.project.name = MODEL.cIdent(ni.value) || 'my_project'; S.project.folder = ''; });
  f.appendChild(ni);
  f.appendChild(h('<label>Toolchain / IDE</label>'));
  const tc = h(`<select>${Object.entries(TOOLCHAINS).map(([k, l]) => `<option value="${k}" ${S.project.toolchain === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`);
  tc.onchange = () => commit(() => { S.project.toolchain = tc.value; S.project.srcDir = ''; });
  f.appendChild(tc);
  f.appendChild(h('<label>Chip / module / board</label>'));
  const ps = h(`<select>${['Board', 'Module', 'Chip'].filter(g => PARTS.some(p => p.group === g && p.chip === CHIP.target)).map(g => `<optgroup label="${g}s">${PARTS.filter(p => p.group === g && p.chip === CHIP.target).map(p => `<option value="${p.id}" ${S.part === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</optgroup>`).join('')}</select>`);
  ps.onchange = () => commit(() => applyPart(S, ps.value));
  f.appendChild(ps);
  f.appendChild(h('<div class="help">Changing it updates flash/PSRAM settings and greys out the GPIOs the part does not bring out.</div>'));
  const pio = S.project.toolchain === 'pio';
  if (pio) {
    f.appendChild(h('<label>PlatformIO board</label>'));
    const bi = h(`<input value="${esc(S.project.pioBoard)}" spellcheck="false">`);
    bi.onchange = () => commit(() => S.project.pioBoard = bi.value.trim().replace(/[^\w.\-]/g, '') || CHIP.pio.board);
    f.appendChild(bi);
    f.appendChild(h('<div class="help">Any ESP32-S3 board ID, e.g. esp32-s3-devkitc-1, esp32-s3-devkitm-1, adafruit_feather_esp32s3. Flash/PSRAM come from the settings in this app.</div>'));
    f.appendChild(h('<label>PlatformIO environment</label>'));
    const ei = h(`<input value="${esc(S.project.pioEnv)}" spellcheck="false">`);
    ei.onchange = () => commit(() => S.project.pioEnv = ei.value.trim().replace(/[^\w.\-]/g, '') || CHIP.pio.env);
    f.appendChild(ei);
  }
  f.appendChild(h('<label>Project location</label>'));
  const pr = h('<div class="pathrow"></div>');
  const li = h(`<input value="${esc(S.project.outDir)}" placeholder="${server ? 'e.g. C:\\Users\\you\\esp' : 'Start server.py to write directly to a folder'}" spellcheck="false" ${server ? '' : 'disabled'}>`);
  li.onchange = () => commit(() => S.project.outDir = li.value.trim());
  const bb = h('<button>Browse…</button>'); bb.disabled = !server; bb.onclick = () => browseFolder();
  pr.append(li, bb); f.appendChild(pr);
  f.appendChild(h('<label>Project folder</label>'));
  f.appendChild(h(`<code style="font-size:12px">${esc(projectDir() || '(download as .zip)')}</code>`));
  c1.appendChild(f);
  if (pio) c1.appendChild(h(`<div class="note">PlatformIO project: sources in <code>${esc(S.project.srcDir || 'src')}/</code>, <code>platformio.ini</code> uses <code>platform = espressif32 @ >=7.1.0</code> (ESP-IDF v6.1). Open the folder in VS Code with the PlatformIO extension, or build here. Settings land in <code>sdkconfig.${esc(S.project.pioEnv)}</code>.${server && server.pio === null ? ' <b>PlatformIO was not found on this PC</b> — install the VS Code PlatformIO extension to build.' : ''}</div>`));
  else c1.appendChild(h(`<div class="note">ESP-IDF project: sources in <code>${esc(S.project.srcDir || 'main')}/</code>. Build with <code>idf.py build</code> or the button below.${server && server.idfProfile === null ? ' <b>ESP-IDF profile not found</b> — set ESP_IDF_PROFILE to build here.' : ''}</div>`));
  el.appendChild(c1);

  const c2 = h('<div class="card"><h3>Code generator</h3></div>');
  c2.appendChild(formFor([
    { key: 'example', label: 'Add example code in main loop (blink / ADC print)', type: 'bool' },
    { key: 'resetSdkconfig', label: `Apply system settings on generate (moves existing ${S.project.toolchain === 'pio' ? 'sdkconfig.' + S.project.pioEnv : 'sdkconfig'} to .old)`, type: 'bool' },
  ], S.project, (k, v) => commit(() => S.project[k] = v)));
  c2.appendChild(h(`<div class="note">Write your code between <code>/* USER CODE BEGIN … */</code> and <code>/* USER CODE END … */</code>. ${server ? 'When you regenerate into the same folder, those sections are kept.' : 'Run server.py so regeneration can merge into an existing folder and keep those sections.'}</div>`));
  const row = h('<div class="btnrow"></div>');
  const g = h('<button class="primary">Generate Code</button>'); g.onclick = generate;
  const z = h('<button>Download .zip</button>'); z.onclick = () => { const r = CODEGEN.generate(S); downloadZip(r.name, r.files); };
  const b = h(`<button>${building ? 'Building…' : pio ? 'Build (pio run)' : 'Build (idf.py build)'}</button>`); b.disabled = building || !server || !S.project.outDir; b.onclick = build;
  row.append(g, z, b);
  if (desktop()) {
    const o = h('<button>Open project folder</button>');
    o.onclick = async () => { if (!(await native('open_folder', projectDir()))) toast('Folder does not exist yet — generate first'); };
    row.appendChild(o);
  }
  c2.appendChild(row);
  el.appendChild(c2);

  const r = CODEGEN.generate(S);
  const c3 = h('<div class="card"><h3>Generated files</h3></div>');
  c3.appendChild(h(`<div class="tree-files">${esc(r.name)}/\n${Object.keys(r.files).sort().map(p => '  ' + p).join('\n')}</div>`));
  el.appendChild(c3);

  if (lastBuildLog) {
    const c4 = h('<div class="card"><h3>Build output</h3></div>');
    c4.appendChild(h(`<div class="buildlog">${esc(lastBuildLog)}</div>`));
    el.appendChild(c4);
    const bl = c4.querySelector('.buildlog'); bl.scrollTop = bl.scrollHeight;
  }
}

async function browseFolder(start, onPick, title) {
  onPick = onPick || (p => commit(() => { S.project.outDir = p; S.project.folder = ''; }));
  if (desktop()) {
    const p = await native('choose_folder', start || S.project.outDir || (server && server.home) || '');
    if (p) onPick(p);
    return;
  }
  const modal = $('#modal'), box = $('#modalBox');
  let cur = start !== undefined ? start : (S.project.outDir || (server && server.home) || '');
  const show = async path => {
    let d;
    try { d = await api('/api/listdir', { path }); } catch (e) { toast(e.message); if (path !== '') return show(''); return; }
    cur = d.path;
    box.innerHTML = '';
    box.appendChild(h(`<h3>${esc(title || 'Choose project location')}</h3>`));
    const pi = h(`<input value="${esc(d.path)}" spellcheck="false">`);
    pi.onchange = () => show(pi.value);
    box.appendChild(pi);
    const list = h('<div class="dirlist"></div>');
    if (d.path) { const up = h('<div>⬑ ..</div>'); up.onclick = () => show(d.parent || ''); list.appendChild(up); }
    d.dirs.forEach(n => { const it = h(`<div>📁 ${esc(n)}</div>`); it.onclick = () => show(d.path ? joinPath(d.path, n) : n); list.appendChild(it); });
    box.appendChild(list);
    if (d.hasCfg && d.hasCfg.length) box.appendChild(h(`<div class="note">This folder contains ${esc(d.hasCfg.join(', '))} — it looks like a generated project. Pick its parent folder as location.</div>`));
    const nf = h('<div class="pathrow"><input placeholder="New folder name"><button>Create</button></div>');
    nf.querySelector('button').onclick = () => { const n = nf.querySelector('input').value.trim(); if (n) show(joinPath(cur, n)); };
    box.appendChild(nf);
    const row = h('<div class="btnrow" style="justify-content:flex-end"></div>');
    const cancel = h('<button>Cancel</button>'); cancel.onclick = () => modal.hidden = true;
    const ok = h('<button class="primary">Use this folder</button>'); ok.disabled = !d.path;
    ok.onclick = () => { modal.hidden = true; onPick(cur); };
    row.append(cancel, ok); box.appendChild(row);
  };
  modal.hidden = false;
  await show(cur);
}
$('#modal').addEventListener('pointerdown', e => { if (e.target.id === 'modal') $('#modal').hidden = true; });

// ---------------------------------------------------------------- code preview
const KW = /\b(void|int|bool|char|const|static|return|if|else|while|for|struct|typedef|extern|include|define|pragma|ifdef|endif|true|false|NULL|uint32_t|uint64_t|esp_err_t|BaseType_t|IRAM_ATTR|set|project|idf_component_register|cmake_minimum_required|list)\b/;
function highlight(text, file) {
  const isC = /\.(c|h)$/.test(file);
  const hashComment = /(CMakeLists\.txt|sdkconfig|\.gitignore)/.test(file);
  let inBlock = false, inUser = 0;
  return text.split('\n').map(line => {
    let cls = 'ln';
    if (/^\s*(\/\*|#)\s*USER CODE END\b/.test(line)) inUser = Math.max(0, inUser - 1);
    if (inUser) cls += ' user';
    if (/^\s*(\/\*|#)\s*USER CODE BEGIN\b/.test(line)) inUser++;
    let html = '';
    if (isC) {
      let rest = line;
      if (inBlock) {
        const e = rest.indexOf('*/');
        if (e < 0) return `<span class="${cls}"><span class="c">${esc(rest)}</span></span>`;
        html += `<span class="c">${esc(rest.slice(0, e + 2))}</span>`; rest = rest.slice(e + 2); inBlock = false;
      }
      const re = /(\/\*.*?\*\/|\/\/.*$)|(\/\*.*$)|("(?:[^"\\]|\\.)*")|(\b(?:0x[0-9a-fA-F]+|\d+)(?:ULL|U)?\b)|([A-Za-z_]\w*)/g;
      let last = 0, m;
      while ((m = re.exec(rest))) {
        html += esc(rest.slice(last, m.index));
        if (m[1]) html += `<span class="c">${esc(m[1])}</span>`;
        else if (m[2]) { html += `<span class="c">${esc(m[2])}</span>`; inBlock = true; }
        else if (m[3]) html += `<span class="s">${esc(m[3])}</span>`;
        else if (m[4]) html += `<span class="n">${esc(m[4])}</span>`;
        else html += KW.test(m[5]) && m[5].length === (m[5].match(KW) || [''])[0].length ? `<span class="k">${m[5]}</span>` : esc(m[5]);
        last = re.lastIndex;
      }
      html += esc(rest.slice(last));
    } else if ((hashComment && /^\s*#/.test(line)) || (/\.ini$/.test(file) && /^\s*;/.test(line))) html = `<span class="c">${esc(line)}</span>`;
    else html = esc(line).replace(/(CONFIG_\w+)/g, '<span class="k">$1</span>');
    return `<span class="${cls}">${html || ' '}</span>`;
  }).join('');
}
let lastFiles = {};
function renderCode() {
  const r = CODEGEN.generate(S);
  lastFiles = r.files;
  const names = Object.keys(r.files).sort((a, b) => (a.includes('/') ? 0 : 1) - (b.includes('/') ? 0 : 1) || a.localeCompare(b));
  if (!r.files[codeFile]) codeFile = names.find(n => n.endsWith('/main.c')) || names[0];
  const fl = $('#filelist'); fl.innerHTML = '';
  names.forEach(n => {
    const it = h(`<div class="f ${n === codeFile ? 'sel' : ''}">${esc(n)}</div>`);
    it.onclick = () => { codeFile = n; renderCode(); };
    fl.appendChild(it);
  });
  $('#codeName').textContent = `${r.name}/${codeFile}`;
  $('#codeView').innerHTML = highlight(r.files[codeFile], codeFile);
}
$('#btnCopy').onclick = async () => {
  try { await navigator.clipboard.writeText(lastFiles[codeFile] || ''); toast('Copied ' + codeFile); } catch (e) { toast('Copy failed — select the text manually'); }
};
$('#btnZip').onclick = () => { const r = CODEGEN.generate(S); downloadZip(r.name, r.files); };

// ---------------------------------------------------------------- report
function renderReport() {
  const el = $('#report'); el.innerHTML = '';
  const res = reserved();
  const used = Object.keys(S.pins).length;
  const free = CHIP.gpios.filter(g => !S.pins[g] && !res[g]).length;
  const en = CHIP.periphOrder.filter(id => id !== 'SYS' && id !== 'GPIO' && MODEL.enabled(S, id));
  const c1 = h('<div class="card"></div>');
  c1.appendChild(h(`<h3>${esc(S.project.name)} — ${CHIP.name} ${CHIP.pkg}</h3>`));
  c1.appendChild(h(`<div class="sum"><div class="stat"><b>${used}</b>pins assigned</div><div class="stat"><b>${free}</b>GPIOs free</div><div class="stat"><b>${Object.keys(res).length}</b>reserved</div><div class="stat"><b>${en.length}</b>peripherals</div><div class="stat"><b>${esc(S.sys.cpu)} MHz</b>CPU</div></div>`));
  const row = h('<div class="btnrow" style="margin-top:12px"></div>');
  const csv = h('<button>Export pinout CSV</button>'); csv.onclick = exportCsv;
  const pr = h('<button>Print</button>'); pr.onclick = () => print();
  row.append(csv, pr); c1.appendChild(row);
  el.appendChild(c1);

  const c2 = h('<div class="card"><h3>Peripherals</h3></div>');
  if (!en.length) c2.appendChild(h('<div class="empty">No peripherals enabled.</div>'));
  else {
    const t = h('<table class="grid"><tr><th>Peripheral</th><th>Pins</th><th>Settings</th></tr></table>');
    en.forEach(id => {
      const pins = MODEL.periphPins(S, id);
      const p = MODEL.params(S, id);
      const brief = CHIP.periphs[id].params.filter(d => !/^(t\d|cs\d)_/.test(d.key)).slice(0, 4).map(d => `${d.label}: ${d.type === 'select' ? (d.options.find(o => String(o[0]) === String(p[d.key])) || [, p[d.key]])[1] : p[d.key]}`).join(' · ');
      t.appendChild(h(`<tr><td><b>${id}</b></td><td>${Object.entries(pins).map(([k, g]) => `${k}=GPIO${g}`).join(', ') || (id === 'UART0' ? 'console ' + CHIP.sysPins.uart0.join('/') : '—')}</td><td>${esc(brief)}</td></tr>`));
    });
    c2.appendChild(t);
  }
  el.appendChild(c2);

  const c3 = h('<div class="card"><h3>Pinout</h3></div>');
  const t = h('<table class="grid"><tr><th>Pin</th><th>Name</th><th>GPIO</th><th>Signal</th><th>Label</th><th>Settings / notes</th></tr></table>');
  pinRows().forEach(r => t.appendChild(h(`<tr><td>${r.no}</td><td>${esc(r.name)}</td><td>${r.gpio}</td><td>${esc(r.sig)}</td><td>${esc(r.label)}</td><td>${esc(r.notes)}</td></tr>`)));
  c3.appendChild(t);
  el.appendChild(c3);
}
function pinRows() {
  const res = reserved();
  return CHIP.pins.map(([no, name, g, kind]) => {
    const pin = g !== null ? S.pins[g] : null;
    let notes = [];
    if (pin) { const pp = MODEL.pinParams(S, g); notes = Object.entries(pp).map(([k, v]) => `${k}=${v}`); }
    if (g !== null && res[g]) notes.unshift('reserved: ' + res[g]);
    if (g !== null && CHIP.strapping[g]) notes.push('strapping');
    return { no, name, gpio: g === null ? '' : g, sig: pin ? pin.sig : (g === null ? ({ pwr: 'Power', rf: 'RF', ctl: 'CHIP_PU', xtal: 'XTAL 40 MHz' }[kind]) : ''), label: pin ? pin.label : '', notes: notes.join('; ') };
  });
}
function exportCsv() {
  const q = v => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v);
  const lines = ['Pin,Name,GPIO,Signal,Label,Notes', ...pinRows().map(r => [r.no, r.name, r.gpio, r.sig, r.label, r.notes].map(q).join(','))];
  download(`${S.project.name}_pinout.csv`, lines.join('\r\n'), 'text/csv');
}

// ---------------------------------------------------------------- zip (store only)
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function makeZip(entries) {
  const enc = new TextEncoder(), parts = [], central = [];
  let offset = 0;
  const d = new Date();
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  entries.forEach(([name, text]) => {
    const nb = enc.encode(name), db = enc.encode(text), crc = crc32(db);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
    lh.setUint16(10, time, true); lh.setUint16(12, date, true); lh.setUint32(14, crc, true);
    lh.setUint32(18, db.length, true); lh.setUint32(22, db.length, true); lh.setUint16(26, nb.length, true); lh.setUint16(28, 0, true);
    parts.push(lh.buffer, nb, db);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
    ch.setUint16(12, time, true); ch.setUint16(14, date, true); ch.setUint32(16, crc, true); ch.setUint32(20, db.length, true); ch.setUint32(24, db.length, true);
    ch.setUint16(28, nb.length, true); ch.setUint32(42, offset, true);
    central.push(ch.buffer, nb);
    offset += 30 + nb.length + db.length;
  });
  const csize = central.reduce((a, b) => a + b.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
  end.setUint32(12, csize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}
async function downloadZip(name, files) {
  await download(`${name}.zip`, makeZip(Object.entries(files).map(([p, t]) => [`${name}/${p}`, t])));
  if (!desktop()) toast(`Downloaded ${name}.zip`);
}

// ---------------------------------------------------------------- generate / build
async function generate() {
  const errs = MODEL.issues(S).filter(i => i.level === 'error');
  if (errs.length && !confirm(`There ${errs.length === 1 ? 'is 1 error' : `are ${errs.length} errors`} in the configuration:\n\n${errs.slice(0, 6).map(e => '• ' + e.msg).join('\n')}\n\nGenerate anyway?`)) return;
  const r = CODEGEN.generate(S);
  if (!server) { downloadZip(r.name, r.files); return; }
  if (!S.project.outDir) { activateTab('project'); toast('Choose a project location first'); browseFolder(); return; }
  try {
    const j = await api('/api/generate', { outDir: projectDir(), files: r.files, resetSdkconfig: !!S.project.resetSdkconfig, toolchain: S.project.toolchain, pioEnv: S.project.pioEnv });
    const bak = j.backedUp && j.backedUp.length ? `. Your own files were backed up first (.bak): ${j.backedUp.join(', ')}` : '';
    toast(`Generated in ${j.outDir}: ${j.written.length} written, ${j.unchanged.length} unchanged${j.merged.length ? `, user code kept in ${j.merged.length}` : ''}${j.sdkconfigReset ? ', sdkconfig reset' : ''}${bak}`, bak ? 9000 : 5000);
  } catch (e) { toast('Generate failed: ' + e.message, 5000); }
}
let building = false;
async function build() {
  if (building) return;
  building = true;
  activateTab('project');
  lastBuildLog = `Building ${projectDir()} … (first build takes a few minutes)`;
  renderPM();
  try {
    const r = await fetch('/api/build', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ outDir: projectDir(), toolchain: S.project.toolchain, pioEnv: S.project.pioEnv }) });
    const j = await r.json();
    if (j.log !== undefined) { lastBuildLog = j.log; toast(j.returncode === 0 ? 'Build succeeded' : 'Build failed — see output', 4000); }
    else { lastBuildLog = 'Build error: ' + (j.error || 'unknown'); toast(lastBuildLog, 5000); }
  } catch (e) { lastBuildLog = 'Build error: ' + e.message; toast(e.message); }
  building = false;
  renderPM();
}

// ---------------------------------------------------------------- tabs, top bar
function activateTab(t) {
  activeTab = t;
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === t));
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + t));
  closeMenu();
  renderActive();
}
document.querySelectorAll('.tab').forEach(b => b.onclick = () => activateTab(b.dataset.tab));

function renderActive() {
  if (activeTab === 'pinout') { renderTree(); renderConfig(); renderChip(); }
  if (activeTab === 'clock') renderClock();
  if (activeTab === 'project') renderPM();
  if (activeTab === 'code') renderCode();
  if (activeTab === 'report') renderReport();
}
function renderAll() {
  useChip(S.chip || 'esp32s3');
  issuesCache = MODEL.issues(S);
  $('#projName').value = S.project.name;
  $('#chipBadge').textContent = `${partName(S.part)} · ${TOOL_SHORT[S.project.toolchain] || ''}`;
  $('#btnUndo').disabled = !undoStack.length; $('#btnRedo').disabled = !redoStack.length;
  renderIssues();
  renderActive();
}


$('#projName').onchange = e => commit(() => { S.project.name = MODEL.cIdent(e.target.value) || 'my_project'; S.project.folder = ''; });
$('#btnNew').onclick = () => { showWelcome(); wGo('start'); };
$('#btnSave').onclick = async () => {
  const name = `${S.project.name}.esp32cfg`;
  const r = await download(name, JSON.stringify(S, null, 2), 'application/json');
  if (!desktop()) toast('Saved ' + name);
  return r;
};
function openConfigText(text, name) {
  try {
    const o = JSON.parse(text);
    if (o.chip && !CHIPS[o.chip]) throw new Error(`file is for ${o.chip}, which this version does not support`);
    commit(() => { S = normalize(o); selection = { kind: 'periph', id: 'SYS' }; });
    toast('Opened ' + name);
  } catch (err) { toast('Could not open: ' + err.message); }
}
// Open an existing ESP-IDF or PlatformIO project folder (like CubeMX "Load Project")
async function openProject() {
  if (!server) { toast('Opening project folders needs the desktop app or server.py'); return; }
  browseFolder(S.project.outDir ? projectDir() : '', async path => {
    let j;
    try { j = await api('/api/openproject', { path }); } catch (e) { toast('Could not open: ' + e.message, 5000); return; }
    if (j.type === 'unknown' && !j.cfg) { toast(`${j.path} is not an ESP-IDF or PlatformIO project (no CMakeLists.txt / platformio.ini)`, 6000); return; }
    const where = p => {
      p.outDir = j.parent; p.folder = j.name;
      if (j.type === 'pio' || j.type === 'idf') p.toolchain = j.type;
      const defSrc = p.toolchain === 'pio' ? 'src' : 'main';
      p.srcDir = j.srcDir && j.srcDir !== defSrc ? j.srcDir : '';
      if (j.pioEnvs && j.pioEnvs.length) p.pioEnv = j.pioEnvs.includes(p.pioEnv) ? p.pioEnv : j.pioEnvs[0];
    };
    const kind = { pio: 'PlatformIO', idf: 'ESP-IDF', unknown: 'unknown-type' }[j.type];
    if (j.cfg) {
      let o; try { o = JSON.parse(j.cfg); } catch (e) { toast('The .esp32cfg in this folder is not valid JSON'); return; }
      commit(() => { S = normalize(o); where(S.project); selection = { kind: 'periph', id: 'SYS' }; });
      toast(`Opened ${kind} project ${j.name}`);
      return;
    }
    const src = j.existingSources || [];
    if (!confirm(`${j.name} is a ${kind} project without a PinForge file.\n\nStart a new configuration for it?` +
      (src.length ? `\n\nExisting sources: ${src.slice(0, 8).join(', ')}${src.length > 8 ? ' …' : ''}\nFiles you wrote (without USER CODE sections) are backed up as .bak before generated files replace them.` : ''))) return;
    commit(() => {
      const keep = S.project.example;
      S = MODEL.defaultState(); S.project.name = MODEL.cIdent(j.name) || 'my_project'; S.project.example = keep;
      where(S.project); selection = { kind: 'periph', id: 'SYS' };
    });
    toast(`New configuration for ${kind} project ${j.name}`);
  }, 'Open ESP-IDF or PlatformIO project folder');
}
$('#btnOpenProject').onclick = openProject;
$('#btnOpen').onclick = async () => {
  if (desktop()) { const r = await native('open_cfg'); if (r) openConfigText(r.content, r.name); return; }
  $('#fileOpen').click();
};
$('#fileOpen').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  openConfigText(await f.text(), f.name);
  e.target.value = '';
};
$('#btnUndo').onclick = undo; $('#btnRedo').onclick = redo;
$('#btnGenerate').onclick = generate;
$('#pinSearch').oninput = renderChip;
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { closeMenu(); $('#modal').hidden = true; }
  const typing = /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName);
  if (!(e.ctrlKey || e.metaKey)) return;
  const k = e.key.toLowerCase();
  // blur first so a field being edited commits its value (fields commit on 'change')
  if (k === 's') { e.preventDefault(); document.activeElement && document.activeElement.blur(); $('#btnSave').click(); }
  else if (k === 'o') { e.preventDefault(); document.activeElement && document.activeElement.blur(); $('#btnOpen').click(); }
  else if (k === 'z' && !typing) { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  else if (k === 'y' && !typing) { e.preventDefault(); redo(); }
});

// ---------------------------------------------------------------- start screen
// Shown on every launch: 1) toolchain  2) new project / open folder  3) chip, module or board.
const TOOL_SHORT = { idf: 'ESP-IDF', pio: 'PlatformIO' };
const W = { step: 'tool', tool: 'idf', family: 'esp32s3', part: '', filter: '', name: 'my_project', outDir: '', opened: null, cfg: null, last: null };
const partName = id => (PARTS.byId[id] || {}).name || 'ESP32-S3';
function applyPart(st, id) {
  const p = PARTS.byId[id]; if (!p) return;
  st.part = id;
  Object.assign(st.sys, p.sys);
  if (p.pioBoard) st.project.pioBoard = p.pioBoard;
}
// Where an opened project folder lives (shared by the start screen and "Open Project").
function applyFolder(p, j) {
  p.outDir = j.parent; p.folder = j.name;
  if (j.type === 'pio' || j.type === 'idf') p.toolchain = j.type;
  const defSrc = p.toolchain === 'pio' ? 'src' : 'main';
  p.srcDir = j.srcDir && j.srcDir !== defSrc ? j.srcDir : '';
  if (j.pioEnvs && j.pioEnvs.length) p.pioEnv = j.pioEnvs.includes(p.pioEnv) ? p.pioEnv : j.pioEnvs[0];
}
function showWelcome() {
  closeMenu(); $('#modal').hidden = true;
  Object.assign(W, { step: 'tool', tool: S.project.toolchain || 'idf', part: S.part || '', family: S.chip || 'esp32s3', filter: '', opened: null, cfg: null,
    name: 'my_project', outDir: S.project.outDir || (server ? joinPath(server.home, 'esp') : '') });
  $('#welcome').hidden = false;
  renderWelcome();
}
function hideWelcome() { $('#welcome').hidden = true; }
function wGo(step) { W.step = step; renderWelcome(); }

function renderWelcome() {
  const box = $('#wbox'); box.innerHTML = '';
  box.appendChild(h(`<div class="whead"><svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9 1v4M15 1v4M9 19v4M15 19v4M1 9h4M1 15h4M19 9h4M19 15h4" stroke="currentColor" stroke-width="2"/></svg><h1>PinForge</h1></div>`));
  const steps = [['tool', '1 · Toolchain'], ['start', '2 · New or open'], ['part', '3 · Chip / board']];
  const idx = steps.findIndex(s => s[0] === W.step);
  box.appendChild(h(`<div class="wsteps">${steps.map(([k, l], i) => `<span class="${i === idx ? 'on' : i < idx ? 'done' : ''}">${l}${i < idx && k === 'tool' ? ': ' + TOOL_SHORT[W.tool] : ''}</span>`).join('')}</div>`));
  ({ tool: wTool, start: wStart, part: wPart })[W.step](box);
}

function wTool(box) {
  box.appendChild(h('<h2>Which kind of project?</h2>'));
  box.appendChild(h('<div class="wsub">The generated code is the same ESP-IDF v6.1 code; the toolchain decides the project layout and how it is built.</div>'));
  const cards = h('<div class="cards"></div>');
  const opts = [
    ['idf', '⚙️', 'ESP-IDF', 'Espressif\'s own build system: <code>idf.py build / flash / monitor</code>, sources in <code>main/</code>, CMakeLists.txt.' + (server && server.idfProfile === null ? '<br><b>ESP-IDF was not found on this PC.</b>' : '')],
    ['pio', '🐜', 'PlatformIO', 'VS Code + PlatformIO with <code>framework = espidf</code>: <code>platformio.ini</code>, sources in <code>src/</code>, <code>pio run</code>.' + (server && server.pio === null ? '<br><b>PlatformIO was not found on this PC.</b>' : '')],
  ];
  opts.forEach(([k, ico, t, d]) => {
    const c = h(`<button class="wcard"><span class="ico">${ico}</span><b>${t}</b><small>${d}</small></button>`);
    c.onclick = () => { W.tool = k; wGo('start'); };
    cards.appendChild(c);
  });
  box.appendChild(cards);
  if (W.last) {
    const L = W.last;
    const row = h(`<div class="wlast"><span class="grow">Last session: <b>${esc(L.project.name)}</b> · ${esc(TOOL_SHORT[L.project.toolchain])} · ${esc(partName(L.part))} · ${Object.keys(L.pins).length} pins assigned${L.project.outDir ? ' · ' + esc(projectDir()) : ''}</span></div>`);
    const b = h('<button class="primary">Continue last session</button>');
    b.onclick = () => { hideWelcome(); renderAll(); };
    row.appendChild(b); box.appendChild(row);
  }
}

function wStart(box) {
  const T = TOOL_SHORT[W.tool];
  box.appendChild(h(`<h2>${T} project</h2>`));
  box.appendChild(h('<div class="wsub">Start a new project, or open a project folder you already have (its existing code is kept; files without USER CODE sections are backed up as .bak).</div>'));
  const cards = h('<div class="cards"></div>');
  const nw = h(`<button class="wcard"><span class="ico">✨</span><b>New ${T} project</b><small>Pick the chip, module or dev board, a name and a location.</small></button>`);
  nw.onclick = () => { W.opened = null; W.cfg = null; wGo('part'); };
  const op = h(`<button class="wcard"><span class="ico">📂</span><b>Open existing ${T} folder</b><small>${W.tool === 'pio' ? 'A folder with platformio.ini' : 'A folder with CMakeLists.txt and main/'} — or an empty folder to create the project in.${server ? '' : '<br><b>Needs the desktop app (or server.py).</b>'}</small></button>`);
  op.disabled = !server;
  op.onclick = wOpenFolder;
  cards.append(nw, op); box.appendChild(cards);
  const foot = h('<div class="wfoot"></div>');
  const back = h('<button>← Back</button>'); back.onclick = () => wGo('tool');
  foot.appendChild(back); box.appendChild(foot);
}

function wOpenFolder() {
  const T = TOOL_SHORT[W.tool];
  browseFolder(W.outDir || '', async path => {
    let j;
    try { j = await api('/api/openproject', { path }); } catch (e) { toast('Could not open: ' + e.message, 5000); return; }
    if (j.type !== 'unknown' && j.type !== W.tool) {
      const is = TOOL_SHORT[j.type];
      if (!confirm(`${j.name} is a ${is} project, not ${T}.\n\nOpen it as a ${is} project?`)) return;
      W.tool = j.type;
    } else if (j.type === 'unknown' && !j.cfg) {
      if (!confirm(`${j.name} is not an ESP-IDF or PlatformIO project yet.\n\nCreate a new ${T} project in this folder?`)) return;
    }
    W.opened = j; W.cfg = null;
    if (j.cfg) {
      let o; try { o = JSON.parse(j.cfg); } catch (e) { toast('The .esp32cfg in this folder is not valid JSON — pick the chip to start a new configuration', 6000); }
      if (o) {
        W.cfg = o;
        W.family = CHIPS[o.chip] ? o.chip : 'esp32s3';
        if (PARTS.byId[o.part] && PARTS.byId[o.part].chip === W.family) { wFinish(o.part); return; }   // the configuration already names its chip/board
      }
    }
    wGo('part');   // no configuration (or no chip in it): ask for the chip
  }, `Open ${T} project folder`);
}

function wPart(box) {
  const opened = W.opened;
  box.appendChild(h(`<h2>Choose the chip, module or board</h2>`));
  box.appendChild(h(`<div class="wsub">${opened ? `Project folder <code>${esc(opened.path)}</code>. ` : ''}The part sets flash/PSRAM defaults and which GPIOs are available. You can change settings later in Clock &amp; System.</div>`));
  const pk = h('<div class="picker"></div>');
  const fams = h('<div class="fams"></div>');
  FAMILIES.forEach(f => {
    const locked = W.cfg && W.cfg.chip && CHIPS[W.cfg.chip] && W.cfg.chip !== f.id;   // an opened configuration fixes the chip
    const b = h(`<button class="fam ${W.family === f.id ? 'sel' : ''}"><b>${esc(f.name)}</b><small>${esc(f.desc)}${f.ready ? '' : ' · coming later'}</small></button>`);
    b.disabled = !f.ready || locked;
    b.onclick = () => { if (W.family !== f.id) { W.family = f.id; W.part = ''; } renderWelcome(); };
    fams.appendChild(b);
  });
  const right = h('<div></div>');
  const flt = h('<div class="pfilter"><input placeholder="Filter, e.g. N16R8, DevKitC, octal" spellcheck="false"></div>');
  const fi = flt.querySelector('input'); fi.value = W.filter;
  const list = h('<div class="partlist"></div>');
  const fill = () => {
    list.innerHTML = '';
    const q = W.filter.toLowerCase().split(/\s+/).filter(Boolean);
    const shown = PARTS.filter(p => p.chip === W.family && q.every(w => `${p.name} ${p.group} ${p.flash} ${p.psram} ${p.note || ''}`.toLowerCase().includes(w)));
    ['Board', 'Module', 'Chip'].forEach(g => {
      const ps = shown.filter(p => p.group === g); if (!ps.length) return;
      list.appendChild(h(`<div class="pgroup">${g === 'Board' ? 'Development boards' : g + 's'}</div>`));
      ps.forEach(p => {
        const r = h(`<div class="prow ${W.part === p.id ? 'sel' : ''}"><span class="pn">${esc(p.name)}</span><span>Flash: ${esc(p.flash)}</span><span>PSRAM: ${esc(p.psram)}</span>${p.note ? `<small>${esc(p.note)}</small>` : ''}</div>`);
        r.onclick = () => { W.part = p.id; list.querySelectorAll('.prow').forEach(x => x.classList.remove('sel')); r.classList.add('sel'); upd(); };
        r.ondblclick = () => { W.part = p.id; go.click(); };
        list.appendChild(r);
      });
    });
    if (!shown.length) list.appendChild(h('<div class="pgroup">No match</div>'));
  };
  fi.oninput = () => { W.filter = fi.value; fill(); };
  right.append(flt, list); pk.append(fams, right); box.appendChild(pk);

  const form = h('<div class="wform"></div>');
  let ni = null, li = null;
  if (!opened) {
    form.appendChild(h('<label>Project name</label>'));
    ni = h(`<input value="${esc(W.name)}" spellcheck="false">`);
    ni.oninput = () => { W.name = ni.value; upd(); };
    form.append(ni, h('<span></span>'));
    form.appendChild(h('<label>Location</label>'));
    li = h(`<input value="${esc(W.outDir)}" spellcheck="false" ${server ? '' : 'disabled placeholder="Generate downloads a .zip in browser mode"'}>`);
    li.oninput = () => { W.outDir = li.value.trim(); upd(); };
    const bb = h('<button>Browse…</button>'); bb.disabled = !server;
    bb.onclick = () => browseFolder(W.outDir, p => { W.outDir = p; li.value = p; upd(); }, 'Choose where to create the project');
    form.append(li, bb);
    form.appendChild(h('<label>Project folder</label>'));
    form.appendChild(h('<code id="wDir" style="font-size:12px;grid-column:2 / -1"></code>'));
    box.appendChild(form);
  }
  const foot = h('<div class="wfoot"></div>');
  const back = h('<button>← Back</button>'); back.onclick = () => wGo('start');
  const hint = h('<span class="grow" style="color:var(--muted)"></span>');
  const go = h(`<button class="primary">${opened ? 'Open project' : 'Create project'}</button>`);
  go.onclick = () => { if (!go.disabled) wFinish(W.part); };
  foot.append(back, hint, go); box.appendChild(foot);
  function upd() {
    const nm = MODEL.cIdent(W.name);
    if (!opened && $('#wDir')) $('#wDir').textContent = W.outDir ? joinPath(W.outDir, nm || 'my_project') : '(downloaded as .zip)';
    go.disabled = !W.part || (!opened && !nm);
    hint.textContent = W.part ? partName(W.part) + ' · ' + TOOL_SHORT[W.tool] : 'Select a chip, module or board';
  }
  fi.onkeydown = e => { if (e.key === 'Enter') { const r = list.querySelector('.prow'); if (r) r.click(); } };
  fill(); upd();
  setTimeout(() => fi.focus(), 0);
}

function wFinish(partId) {
  const j = W.opened;
  useChip(PARTS.byId[partId].chip);
  let st;
  if (j && W.cfg && (W.cfg.chip || 'esp32s3') === CHIP.target) {
    st = normalize(W.cfg);
  } else {
    st = MODEL.defaultState(CHIP.target);
    st.project.example = S.project.example;
    st.project.name = MODEL.cIdent(j ? j.name : W.name) || 'my_project';
  }
  st.project.toolchain = W.tool;
  if (j) applyFolder(st.project, j);
  else { st.project.outDir = W.outDir; st.project.folder = ''; st.project.srcDir = ''; }
  st.project.toolchain = W.tool;
  if (!(j && W.cfg && W.cfg.part === partId)) applyPart(st, partId);
  else st.part = partId;
  undoStack.length = 0; redoStack.length = 0;
  S = st; selection = { kind: 'periph', id: 'SYS' };
  saveLocal(); hideWelcome(); activateTab('pinout'); renderAll();
  toast(j ? `Opened ${TOOL_SHORT[W.tool]} project ${j.name} · ${partName(S.part)}` : `New ${TOOL_SHORT[W.tool]} project ${S.project.name} · ${partName(S.part)}`, 4000);
}
$('#btnHome').onclick = showWelcome;

// ---------------------------------------------------------------- start
(async function init() {
  useChip('esp32s3');
  const stored = loadLocal();
  S = stored || MODEL.defaultState();
  try { renderAll(); } catch (e) {
    console.error(e);
    S = MODEL.defaultState(); saveLocal(); renderAll();
    toast('Saved configuration could not be loaded — started a new one', 5000);
  }
  if (location.protocol.startsWith('http')) {
    try {
      const r = await fetch('/api/ping');
      const j = await r.json();
      if (j.ok) server = j;
    } catch (e) { server = null; }
  }
  const setMode = () => $('#serverMode').textContent = desktop() ? '● Desktop app' : server ? '● Connected to local server — Generate writes to your project folder' : '○ Offline mode — Generate downloads a .zip (run server.py to write to a folder)';
  setMode();
  window.addEventListener('pywebviewready', () => { setMode(); renderAll(); });
  if (server && !S.project.outDir) { S.project.outDir = joinPath(server.home, 'esp'); saveLocal(); }
  renderAll();
  W.last = stored ? S : null;
  showWelcome();   // every launch starts at the start screen (toolchain → new/open → chip)
})();
