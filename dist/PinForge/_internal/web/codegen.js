// ESP-IDF v6.x project generator (new-style drivers: i2c_master, adc_oneshot, gptimer, esp_twai, i2s_std, rmt).
'use strict';

const CODEGEN = {};

(function () {
  const uc = (name, ind = '', body = '') => `${ind}/* USER CODE BEGIN ${name} */\n${body}${ind}/* USER CODE END ${name} */\n`;
  const ucCmake = (name, body = '') => `# USER CODE BEGIN ${name}\n${body}# USER CODE END ${name}\n`;
  const hex = n => '0x' + n.toString(16).toUpperCase().padStart(2, '0');

  CODEGEN.generate = function (state) {
    if (state.chip && CHIP.target !== state.chip && CHIPS[state.chip]) setChip(state.chip);
    const name = MODEL.cIdent(state.project.name || 'my_project') || 'my_project';
    const sys = state.sys;
    const inc = new Set(['"esp_err.h"', '"esp_log.h"']);
    const comps = new Set(['esp_driver_gpio']);
    const hDecl = [];     // extern declarations in periph_init.h
    const cGlob = [];     // definitions in periph_init.c
    const helpersH = [];  // helper prototypes
    const fns = [];       // {name, body, comment}
    const callbacks = []; // ISR / callback function text (with USER CODE blocks)

    // ---- pin naming ----
    const labelOf = g => state.pins[g] && state.pins[g].label ? MODEL.cIdent(state.pins[g].label).toUpperCase() + '_PIN' : null;
    const pinRef = g => labelOf(g) || `GPIO_NUM_${g}`;
    const pinOrNC = (pins, s) => pins[s] === undefined ? null : pinRef(pins[s]);

    // ---------- GPIO ----------
    const gpioPins = Object.keys(state.pins).map(Number).filter(g => state.pins[g].sig.startsWith('GPIO_')).sort((a, b) => a - b);
    if (gpioPins.length) {
      let b = '';
      const hasIsr = gpioPins.some(g => state.pins[g].sig === 'GPIO_EXTI');
      gpioPins.forEach(g => {
        const pin = state.pins[g], p = MODEL.pinParams(state, g), ref = pinRef(g);
        const pull = p.pull || 'none';
        const pu = pull === 'up' ? 'GPIO_PULLUP_ENABLE' : 'GPIO_PULLUP_DISABLE';
        const pd = pull === 'down' ? 'GPIO_PULLDOWN_ENABLE' : 'GPIO_PULLDOWN_DISABLE';
        let mode = 'GPIO_MODE_INPUT', intr = 'GPIO_INTR_DISABLE';
        if (pin.sig === 'GPIO_Output') mode = p.otype === 'od' ? 'GPIO_MODE_INPUT_OUTPUT_OD' : 'GPIO_MODE_INPUT_OUTPUT';
        if (pin.sig === 'GPIO_EXTI') intr = { pos: 'GPIO_INTR_POSEDGE', neg: 'GPIO_INTR_NEGEDGE', any: 'GPIO_INTR_ANYEDGE', low: 'GPIO_INTR_LOW_LEVEL', high: 'GPIO_INTR_HIGH_LEVEL' }[p.edge] || 'GPIO_INTR_NEGEDGE';
        b += `    /* GPIO${g}: ${pin.sig}${pin.label ? ' (' + pin.label + ')' : ''} */\n`;
        if (pin.sig === 'GPIO_Output') b += `    gpio_set_level(${ref}, ${p.level});\n`;
        b += `    ESP_ERROR_CHECK(gpio_config(&(gpio_config_t){\n` +
          `        .pin_bit_mask = 1ULL << ${ref},\n        .mode = ${mode},\n        .pull_up_en = ${pu},\n        .pull_down_en = ${pd},\n        .intr_type = ${intr},\n    }));\n`;
        if (pin.sig === 'GPIO_Output' && p.drive !== '2') b += `    ESP_ERROR_CHECK(gpio_set_drive_capability(${ref}, GPIO_DRIVE_CAP_${p.drive}));\n`;
        if (pin.sig === 'GPIO_EXTI') {
          const cb = 'gpio_isr_' + (pin.label ? MODEL.cIdent(pin.label).toLowerCase() : 'gpio' + g);
          b += `    ESP_ERROR_CHECK(gpio_isr_handler_add(${ref}, ${cb}, NULL));\n`;
          callbacks.push(`/* GPIO${g} interrupt (${p.edge} edge). Runs in ISR context: keep it short, no blocking calls. */\n` +
            `static void IRAM_ATTR ${cb}(void *arg)\n{\n` + uc(cb.toUpperCase(), '    ') + `}\n`);
        }
        b += '\n';
      });
      if (hasIsr) b = `    ESP_ERROR_CHECK(gpio_install_isr_service(0));\n\n` + b;
      inc.add('"driver/gpio.h"');
      fns.push({ name: 'periph_gpio_init', body: b.replace(/\n+$/, '\n') });
    }

    // ---------- UART ----------
    ['UART0', 'UART1', 'UART2'].forEach(id => {
      const n = id.slice(-1);
      if (id === 'UART0' && sys.console === 'uart0') return;
      const pins = MODEL.periphPins(state, id);
      if (!Object.keys(pins).length) return;
      const p = MODEL.params(state, id);
      inc.add('"driver/uart.h"'); comps.add('esp_driver_uart');
      const flow = { none: 'UART_HW_FLOWCTRL_DISABLE', rts_cts: 'UART_HW_FLOWCTRL_CTS_RTS', rts: 'UART_HW_FLOWCTRL_RTS', cts: 'UART_HW_FLOWCTRL_CTS' }[p.flow];
      const q = +p.queue > 0;
      if (q) { hDecl.push(`extern QueueHandle_t uart${n}_queue;`); cGlob.push(`QueueHandle_t uart${n}_queue;`); }
      const pr = s => pinOrNC(pins, s) || 'UART_PIN_NO_CHANGE';
      let b = `    const uart_config_t cfg = {\n        .baud_rate = ${+p.baud},\n        .data_bits = UART_DATA_${p.data}_BITS,\n` +
        `        .parity = UART_PARITY_${{ none: 'DISABLE', even: 'EVEN', odd: 'ODD' }[p.parity]},\n` +
        `        .stop_bits = UART_STOP_BITS_${{ '1': '1', '1.5': '1_5', '2': '2' }[p.stop]},\n` +
        `        .flow_ctrl = ${flow},\n` + (p.flow !== 'none' ? `        .rx_flow_ctrl_thresh = 122,\n` : '') +
        `        .source_clk = UART_SCLK_DEFAULT,\n    };\n` +
        `    ESP_ERROR_CHECK(uart_driver_install(UART_NUM_${n}, ${+p.rxbuf}, ${+p.txbuf}, ${+p.queue}, ${q ? `&uart${n}_queue` : 'NULL'}, 0));\n` +
        `    ESP_ERROR_CHECK(uart_param_config(UART_NUM_${n}, &cfg));\n` +
        `    ESP_ERROR_CHECK(uart_set_pin(UART_NUM_${n}, ${pr('TX')}, ${pr('RX')}, ${pr('RTS')}, ${pr('CTS')}));\n`;
      fns.push({ name: `periph_uart${n}_init`, body: b });
    });

    // ---------- I2C ----------
    ['I2C0', 'I2C1'].forEach(id => {
      const n = id.slice(-1);
      const pins = MODEL.periphPins(state, id);
      if (pins.SDA === undefined || pins.SCL === undefined) return;
      const p = MODEL.params(state, id);
      inc.add('"driver/i2c_master.h"'); comps.add('esp_driver_i2c');
      hDecl.push(`extern i2c_master_bus_handle_t i2c${n}_bus;`); cGlob.push(`i2c_master_bus_handle_t i2c${n}_bus;`);
      let b = `    const i2c_master_bus_config_t bus_cfg = {\n        .i2c_port = I2C_NUM_${n},\n        .sda_io_num = ${pinRef(pins.SDA)},\n        .scl_io_num = ${pinRef(pins.SCL)},\n` +
        `        .clk_source = I2C_CLK_SRC_DEFAULT,\n        .glitch_ignore_cnt = ${+p.glitch},\n        .flags.enable_internal_pullup = ${p.pullup ? 'true' : 'false'},\n    };\n` +
        `    ESP_ERROR_CHECK(i2c_new_master_bus(&bus_cfg, &i2c${n}_bus));\n`;
      String(p.devices || '').split(',').map(s => s.trim()).filter(Boolean).forEach(d => {
        const m = d.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(0x[0-9a-fA-F]+|\d+)$/);
        if (!m) return;
        const h = `i2c${n}_${m[1].toLowerCase()}`, addr = parseInt(m[2]);
        hDecl.push(`extern i2c_master_dev_handle_t ${h}; /* addr ${hex(addr)} */`); cGlob.push(`i2c_master_dev_handle_t ${h};`);
        b += `\n    ESP_ERROR_CHECK(i2c_master_bus_add_device(i2c${n}_bus, &(i2c_device_config_t){\n` +
          `        .dev_addr_length = I2C_ADDR_BIT_LEN_7,\n        .device_address = ${hex(addr)},\n        .scl_speed_hz = ${+p.speed},\n    }, &${h}));\n`;
      });
      fns.push({ name: `periph_i2c${n}_init`, body: b });
    });

    // ---------- SPI ----------
    ['SPI2', 'SPI3'].forEach(id => {
      const n = id.slice(-1);
      const pins = MODEL.periphPins(state, id);
      if (pins.SCLK === undefined) return;
      const p = MODEL.params(state, id);
      inc.add('"driver/spi_master.h"'); comps.add('esp_driver_spi');
      const io = s => pins[s] === undefined ? '-1' : pinRef(pins[s]);
      let b = `    const spi_bus_config_t bus_cfg = {\n        .sclk_io_num = ${io('SCLK')},\n        .mosi_io_num = ${io('MOSI')},\n        .miso_io_num = ${io('MISO')},\n` +
        `        .quadwp_io_num = -1,\n        .quadhd_io_num = -1,\n        .max_transfer_sz = ${+p.maxxfer},\n    };\n` +
        `    ESP_ERROR_CHECK(spi_bus_initialize(SPI${n}_HOST, &bus_cfg, ${p.dma === 'off' ? 'SPI_DMA_DISABLED' : 'SPI_DMA_CH_AUTO'}));\n`;
      [0, 1, 2].forEach(c => {
        if (pins['CS' + c] === undefined) return;
        const lbl = state.pins[pins['CS' + c]].label;
        const h = `spi${n}_${lbl ? MODEL.cIdent(lbl).toLowerCase() : 'cs' + c}`;
        hDecl.push(`extern spi_device_handle_t ${h};`); cGlob.push(`spi_device_handle_t ${h};`);
        b += `\n    ESP_ERROR_CHECK(spi_bus_add_device(SPI${n}_HOST, &(spi_device_interface_config_t){\n` +
          `        .clock_speed_hz = ${+p[`cs${c}_hz`]},\n        .mode = ${p[`cs${c}_mode`]},\n        .spics_io_num = ${pinRef(pins['CS' + c])},\n        .queue_size = ${+p.queue},\n    }, &${h}));\n`;
      });
      fns.push({ name: `periph_spi${n}_init`, body: b });
    });

    // ---------- TWAI ----------
    {
      const pins = MODEL.periphPins(state, 'TWAI');
      if (pins.TX !== undefined && pins.RX !== undefined) {
        const p = MODEL.params(state, 'TWAI');
        inc.add('"esp_twai.h"'); inc.add('"esp_twai_onchip.h"'); comps.add('esp_driver_twai');
        hDecl.push('extern twai_node_handle_t twai_node;'); cGlob.push('twai_node_handle_t twai_node;');
        const fl = [];
        if (p.mode === 'listen') fl.push('.flags.enable_listen_only = 1');
        if (p.mode === 'selftest') fl.push('.flags.enable_self_test = 1');
        if (p.mode === 'loopback') fl.push('.flags.enable_loopback = 1', '.flags.enable_self_test = 1');
        const b = `    const twai_onchip_node_config_t cfg = {\n        .io_cfg = {\n            .tx = ${pinRef(pins.TX)},\n            .rx = ${pinRef(pins.RX)},\n` +
          `            .quanta_clk_out = ${pins.CLKOUT === undefined ? '-1' : pinRef(pins.CLKOUT)},\n            .bus_off_indicator = ${pins.OFF === undefined ? '-1' : pinRef(pins.OFF)},\n        },\n` +
          `        .bit_timing.bitrate = ${+p.bitrate},\n        .tx_queue_depth = ${+p.txq},\n` +
          `        .fail_retry_cnt = -1, /* retransmit until success (0 would mean single-shot) */\n` + fl.map(f => `        ${f},\n`).join('') + `    };\n` +
          `    ESP_ERROR_CHECK(twai_new_node_onchip(&cfg, &twai_node));\n` +
          uc('TWAI_Callbacks', '    ', '    /* Register callbacks with twai_node_register_event_callbacks() here, before enabling. */\n') +
          `    ESP_ERROR_CHECK(twai_node_enable(twai_node));\n`;
        fns.push({ name: 'periph_twai_init', body: b });
      }
    }

    // ---------- I2S ----------
    ['I2S0', 'I2S1'].forEach(id => {
      const n = id.slice(-1);
      const pins = MODEL.periphPins(state, id);
      if (pins.BCLK === undefined || pins.WS === undefined || (pins.DOUT === undefined && pins.DIN === undefined)) return;
      const p = MODEL.params(state, id);
      inc.add('"driver/i2s_std.h"'); comps.add('esp_driver_i2s');
      const tx = pins.DOUT !== undefined, rx = pins.DIN !== undefined;
      if (tx) { hDecl.push(`extern i2s_chan_handle_t i2s${n}_tx;`); cGlob.push(`i2s_chan_handle_t i2s${n}_tx;`); }
      if (rx) { hDecl.push(`extern i2s_chan_handle_t i2s${n}_rx;`); cGlob.push(`i2s_chan_handle_t i2s${n}_rx;`); }
      const slotMacro = { philips: 'I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG', msb: 'I2S_STD_MSB_SLOT_DEFAULT_CONFIG', pcm: 'I2S_STD_PCM_SLOT_DEFAULT_CONFIG' }[p.fmt];
      const io = s => pins[s] === undefined ? 'I2S_GPIO_UNUSED' : pinRef(pins[s]);
      let b = `    i2s_chan_config_t chan_cfg = I2S_CHANNEL_DEFAULT_CONFIG(I2S_NUM_${n}, I2S_ROLE_${p.role.toUpperCase()});\n` +
        `    ESP_ERROR_CHECK(i2s_new_channel(&chan_cfg, ${tx ? `&i2s${n}_tx` : 'NULL'}, ${rx ? `&i2s${n}_rx` : 'NULL'}));\n` +
        `    i2s_std_config_t std_cfg = {\n        .clk_cfg = I2S_STD_CLK_DEFAULT_CONFIG(${+p.rate}),\n` +
        `        .slot_cfg = ${slotMacro}(I2S_DATA_BIT_WIDTH_${p.bits}BIT, I2S_SLOT_MODE_${p.slots.toUpperCase()}),\n` +
        `        .gpio_cfg = {\n            .mclk = ${io('MCLK')},\n            .bclk = ${io('BCLK')},\n            .ws = ${io('WS')},\n            .dout = ${io('DOUT')},\n            .din = ${io('DIN')},\n        },\n    };\n`;
      if (p.bits === '24') b += `    std_cfg.clk_cfg.mclk_multiple = I2S_MCLK_MULTIPLE_384; /* 24-bit needs a multiple of 3 */\n`;
      if (tx) b += `    ESP_ERROR_CHECK(i2s_channel_init_std_mode(i2s${n}_tx, &std_cfg));\n`;
      if (rx) b += `    ESP_ERROR_CHECK(i2s_channel_init_std_mode(i2s${n}_rx, &std_cfg));\n`;
      if (tx) b += `    ESP_ERROR_CHECK(i2s_channel_enable(i2s${n}_tx));\n`;
      if (rx) b += `    ESP_ERROR_CHECK(i2s_channel_enable(i2s${n}_rx));\n`;
      fns.push({ name: `periph_i2s${n}_init`, body: b });
    });

    // ---------- LEDC ----------
    {
      const pins = MODEL.periphPins(state, 'LEDC');
      const chans = Object.keys(pins).map(k => +k.replace('CH', '')).sort();
      if (chans.length) {
        const p = MODEL.params(state, 'LEDC');
        inc.add('"driver/ledc.h"'); comps.add('esp_driver_ledc');
        const timers = new Set(chans.map(c => MODEL.pinParams(state, pins['CH' + c]).timer));
        let b = '';
        [...timers].sort().forEach(t => {
          b += `    ESP_ERROR_CHECK(ledc_timer_config(&(ledc_timer_config_t){\n        .speed_mode = LEDC_LOW_SPEED_MODE,\n        .timer_num = LEDC_TIMER_${t},\n` +
            `        .duty_resolution = LEDC_TIMER_${p[`t${t}_res`]}_BIT,\n        .freq_hz = ${+p[`t${t}_freq`]},\n        .clk_cfg = LEDC_AUTO_CLK,\n    }));\n`;
        });
        chans.forEach(c => {
          const g = pins['CH' + c], pp = MODEL.pinParams(state, g);
          const res = +p[`t${pp.timer}_res`];
          const duty = Math.round((+pp.duty / 100) * Math.pow(2, res)); /* LEDC duty range is [0, 2^res]; 2^res = always on */
          b += `    ESP_ERROR_CHECK(ledc_channel_config(&(ledc_channel_config_t){\n        .speed_mode = LEDC_LOW_SPEED_MODE,\n        .channel = LEDC_CHANNEL_${c},\n` +
            `        .timer_sel = LEDC_TIMER_${pp.timer},\n        .gpio_num = ${pinRef(g)},\n        .duty = ${duty}, /* ${pp.duty}% of ${res}-bit */\n        .hpoint = 0,\n` +
            (pp.invert ? `        .flags.output_invert = 1,\n` : '') + `    }));\n`;
        });
        fns.push({ name: 'periph_ledc_init', body: b });
      }
    }

    // ---------- ADC ----------
    ['ADC1', 'ADC2'].forEach(id => {
      const u = id.slice(-1);
      const pins = MODEL.periphPins(state, id);
      const chans = Object.keys(pins).map(k => +k.replace('CH', '')).sort((a, b) => a - b);
      if (!chans.length) return;
      const p = MODEL.params(state, id);
      inc.add('"esp_adc/adc_oneshot.h"'); comps.add('esp_adc');
      hDecl.push(`extern adc_oneshot_unit_handle_t adc${u}_handle;`); cGlob.push(`adc_oneshot_unit_handle_t adc${u}_handle;`);
      const bw = p.bits === '12' ? 'ADC_BITWIDTH_12' : 'ADC_BITWIDTH_DEFAULT';
      let b = `    ESP_ERROR_CHECK(adc_oneshot_new_unit(&(adc_oneshot_unit_init_cfg_t){ .unit_id = ADC_UNIT_${u} }, &adc${u}_handle));\n`;
      chans.forEach(c => {
        const pp = MODEL.pinParams(state, pins['CH' + c]);
        b += `    ESP_ERROR_CHECK(adc_oneshot_config_channel(adc${u}_handle, ADC_CHANNEL_${c}, &(adc_oneshot_chan_cfg_t){ .atten = ADC_ATTEN_DB_${pp.atten}, .bitwidth = ${bw} })); /* GPIO${pins['CH' + c]} */\n`;
      });
      const scheme = CHIP.features.adcCali;
      if (p.cali && scheme) {
        inc.add('"esp_adc/adc_cali.h"'); inc.add('"esp_adc/adc_cali_scheme.h"');
        cGlob.push(`static adc_cali_handle_t adc${u}_cali[10];`);
        chans.forEach(c => {
          const pp = MODEL.pinParams(state, pins['CH' + c]);
          b += (scheme === 'line'
            ? `    if (adc_cali_create_scheme_line_fitting(&(adc_cali_line_fitting_config_t){ .unit_id = ADC_UNIT_${u}, .atten = ADC_ATTEN_DB_${pp.atten}, .bitwidth = ${bw}${CHIP.target === 'esp32' ? ', .default_vref = 1100' : ''} }, &adc${u}_cali[${c}]) != ESP_OK) {\n`
            : `    if (adc_cali_create_scheme_curve_fitting(&(adc_cali_curve_fitting_config_t){ .unit_id = ADC_UNIT_${u}, .chan = ADC_CHANNEL_${c}, .atten = ADC_ATTEN_DB_${pp.atten}, .bitwidth = ${bw} }, &adc${u}_cali[${c}]) != ESP_OK) {\n`) +
            `        ESP_LOGW(TAG, "ADC${u} CH${c}: calibration not available, mV readings disabled");\n        adc${u}_cali[${c}] = NULL;\n    }\n`;
        });
        helpersH.push(`/* Read ADC${u} channel: raw value, and calibrated millivolts (mv may be NULL). */\nesp_err_t periph_adc${u}_read(adc_channel_t ch, int *raw, int *mv);`);
        callbacks.push(`esp_err_t periph_adc${u}_read(adc_channel_t ch, int *raw, int *mv)\n{\n    esp_err_t err = adc_oneshot_read(adc${u}_handle, ch, raw);\n    if (err != ESP_OK || mv == NULL) return err;\n` +
          `    if (ch >= 10 || adc${u}_cali[ch] == NULL) return ESP_ERR_NOT_SUPPORTED;\n    return adc_cali_raw_to_voltage(adc${u}_cali[ch], *raw, mv);\n}\n`);
      }
      fns.push({ name: `periph_adc${u}_init`, body: b });
    });

    // ---------- RMT ----------
    {
      const pins = MODEL.periphPins(state, 'RMT');
      const keys = Object.keys(pins).sort();
      if (keys.length) {
        const p = MODEL.params(state, 'RMT');
        inc.add('"driver/rmt_tx.h"'); inc.add('"driver/rmt_rx.h"'); comps.add('esp_driver_rmt');
        let b = '';
        keys.forEach(k => {
          const g = pins[k], isTx = k.startsWith('TX');
          const lbl = state.pins[g].label;
          const h = `rmt_${lbl ? MODEL.cIdent(lbl).toLowerCase() : k.toLowerCase()}`;
          hDecl.push(`extern rmt_channel_handle_t ${h};`); cGlob.push(`rmt_channel_handle_t ${h};`);
          if (isTx) b += `    ESP_ERROR_CHECK(rmt_new_tx_channel(&(rmt_tx_channel_config_t){\n        .gpio_num = ${pinRef(g)},\n        .clk_src = RMT_CLK_SRC_DEFAULT,\n` +
            `        .resolution_hz = ${+p.res},\n        .mem_block_symbols = ${+p.mem},\n        .trans_queue_depth = ${+p.txq},\n    }, &${h}));\n`;
          else b += `    ESP_ERROR_CHECK(rmt_new_rx_channel(&(rmt_rx_channel_config_t){\n        .gpio_num = ${pinRef(g)},\n        .clk_src = RMT_CLK_SRC_DEFAULT,\n` +
            `        .resolution_hz = ${+p.res},\n        .mem_block_symbols = ${+p.mem},\n    }, &${h}));\n`;
          b += `    ESP_ERROR_CHECK(rmt_enable(${h}));\n`;
        });
        fns.push({ name: 'periph_rmt_init', body: b });
      }
    }

    // ---------- GPTIMER ----------
    {
      const p = MODEL.params(state, 'GPTIMER');
      const ts = [0, 1, 2, 3].filter(t => p[`t${t}_en`]);
      if (ts.length) {
        inc.add('"driver/gptimer.h"'); comps.add('esp_driver_gptimer');
        let b = '';
        ts.forEach(t => {
          const nm = MODEL.cIdent(p[`t${t}_name`] || 'timer' + t).toLowerCase();
          const cb = `${nm}_on_alarm`;
          hDecl.push(`extern gptimer_handle_t ${nm};`); cGlob.push(`gptimer_handle_t ${nm};`);
          b += `    ESP_ERROR_CHECK(gptimer_new_timer(&(gptimer_config_t){\n        .clk_src = GPTIMER_CLK_SRC_DEFAULT,\n        .direction = GPTIMER_COUNT_UP,\n        .resolution_hz = ${+p[`t${t}_res`]},\n    }, &${nm}));\n` +
            `    ESP_ERROR_CHECK(gptimer_register_event_callbacks(${nm}, &(gptimer_event_callbacks_t){ .on_alarm = ${cb} }, NULL));\n` +
            `    ESP_ERROR_CHECK(gptimer_set_alarm_action(${nm}, &(gptimer_alarm_config_t){\n        .alarm_count = ${+p[`t${t}_period`]},\n        .reload_count = 0,\n        .flags.auto_reload_on_alarm = ${p[`t${t}_reload`] ? 'true' : 'false'},\n    }));\n` +
            `    ESP_ERROR_CHECK(gptimer_enable(${nm}));\n` + (p[`t${t}_start`] ? `    ESP_ERROR_CHECK(gptimer_start(${nm}));\n` : '') + '\n';
          callbacks.push(`/* ${nm} alarm: every ${+p[`t${t}_period`]} ticks @ ${+p[`t${t}_res`]} Hz. Runs in ISR context. */\n` +
            `static bool IRAM_ATTR ${cb}(gptimer_handle_t timer, const gptimer_alarm_event_data_t *edata, void *user_ctx)\n{\n` +
            `    BaseType_t high_task_woken = pdFALSE;\n` + uc(cb.toUpperCase(), '    ') + `    return high_task_woken == pdTRUE;\n}\n`);
        });
        fns.push({ name: 'periph_gptimer_init', body: b.replace(/\n+$/, '\n') });
      }
    }

    // ====== Files ======
    const files = {};
    const pio = state.project.toolchain === 'pio';
    const SRC = (state.project.srcDir || (pio ? 'src' : 'main')) + '/';
    const today = new Date().toISOString().slice(0, 10);
    const banner = (f, what) => `/**\n * @file    ${f}\n * @brief   ${what}\n *\n * Generated by PinForge for ${CHIP.name} (ESP-IDF v6.x) on ${today}.\n * Your code inside the "USER CODE" sections is kept when you regenerate.\n */\n`;

    // board_pins.h
    {
      let s = banner('board_pins.h', 'Pin assignments (labels from the configurator)') + '#pragma once\n\n#include "driver/gpio.h"\n\n';
      const rows = Object.keys(state.pins).map(Number).sort((a, b) => a - b);
      rows.forEach(g => {
        const l = labelOf(g);
        if (l) s += `#define ${l.padEnd(28)} GPIO_NUM_${g}   /* ${state.pins[g].sig} */\n`;
      });
      if (!rows.some(g => labelOf(g))) s += '/* No pin labels defined. Add labels in the pinout view to get #defines here. */\n';
      s += '\n' + uc('Defines');
      files[SRC + 'board_pins.h'] = s;
    }

    // periph_init.h
    {
      let s = banner('periph_init.h', 'Peripheral handles and init functions') + '#pragma once\n\n#include "board_pins.h"\n';
      [...inc].filter(i => i !== '"esp_log.h"').sort().forEach(i => s += `#include ${i}\n`);
      if (cGlob.some(x => x.startsWith('QueueHandle_t'))) s += '#include "freertos/FreeRTOS.h"\n#include "freertos/queue.h"\n';
      s += '\n#ifdef __cplusplus\nextern "C" {\n#endif\n\n';
      if (hDecl.length) s += '/* ---- Handles ---- */\n' + hDecl.join('\n') + '\n\n';
      s += '/* ---- Init functions ---- */\n';
      fns.forEach(f => s += `void ${f.name}(void);\n`);
      s += `\n/* Calls every init function above in order. */\nvoid periph_init_all(void);\n`;
      if (helpersH.length) s += '\n' + helpersH.join('\n') + '\n';
      s += '\n' + uc('Prototypes') + '\n#ifdef __cplusplus\n}\n#endif\n';
      files[SRC + 'periph_init.h'] = s;
    }

    // periph_init.c
    {
      let s = banner('periph_init.c', 'Peripheral initialization') + '#include "periph_init.h"\n#include "esp_log.h"\n#include "esp_attr.h"\n#include "freertos/FreeRTOS.h"\n\n' +
        uc('Includes') + '\nstatic const char *TAG = "periph_init";\n\n';
      if (cGlob.length) s += '/* ---- Handles ---- */\n' + cGlob.join('\n') + '\n\n';
      s += uc('PV') + '\n';
      if (callbacks.length) s += '/* ---- Callbacks / helpers ---- */\n' + callbacks.join('\n') + '\n';
      fns.forEach(f => {
        const U = f.name.replace('periph_', '').replace(/_init$/, '').toUpperCase();
        s += `void ${f.name}(void)\n{\n` + uc(`${U}_Init 0`, '    ') + f.body + uc(`${U}_Init 1`, '    ') + `    ESP_LOGI(TAG, "${f.name.replace('periph_', '').replace('_init', '')} ready");\n}\n\n`;
      });
      s += 'void periph_init_all(void)\n{\n';
      fns.forEach(f => s += `    ${f.name}();\n`);
      if (!fns.length) s += '    /* Nothing configured yet. */\n';
      s += `    (void)TAG;\n}\n\n` + uc('0');
      files[SRC + 'periph_init.c'] = s;
    }

    // main.c
    {
      let ex2 = '', exLoop = '        vTaskDelay(pdMS_TO_TICKS(1000));\n';
      if (state.project.example) {
        const out = gpioPins.find(g => state.pins[g].sig === 'GPIO_Output');
        const adc1 = MODEL.periphPins(state, 'ADC1');
        const ach = Object.keys(adc1).sort()[0];
        exLoop = '';
        if (out !== undefined) {
          exLoop += `        static int level = 0;\n        level = !level;\n        gpio_set_level(${pinRef(out)}, level); /* example: blink */\n`;
        }
        if (ach && MODEL.params(state, 'ADC1').cali && CHIP.features.adcCali) {
          exLoop += `        int raw = 0, mv = 0;\n        if (periph_adc1_read(ADC_CHANNEL_${ach.replace('CH', '')}, &raw, &mv) == ESP_OK) {\n            ESP_LOGI(TAG, "ADC1 CH${ach.replace('CH', '')}: raw=%d  %d mV", raw, mv);\n        }\n`;
        }
        exLoop += '        vTaskDelay(pdMS_TO_TICKS(500));\n';
      }
      let s = banner('main.c', 'Application entry point') +
        '#include <stdio.h>\n#include "freertos/FreeRTOS.h"\n#include "freertos/task.h"\n#include "esp_log.h"\n#include "periph_init.h"\n\n' +
        uc('Includes') + `\nstatic const char *TAG = "${name}";\n\n` + uc('PV') + '\n' + uc('0') + '\n' +
        'void app_main(void)\n{\n' + uc('Init', '    ') + '\n    periph_init_all();\n    ESP_LOGI(TAG, "Peripherals initialized");\n\n' + uc('2', '    ', ex2) + '\n' +
        '    while (1) {\n' + uc('WHILE', '        ', exLoop) + '    }\n}\n';
      files[SRC + 'main.c'] = s;
    }

    // CMake
    files['CMakeLists.txt'] = `# Generated by PinForge. Code between USER CODE markers is kept.\ncmake_minimum_required(VERSION 3.22)\n\ninclude($ENV{IDF_PATH}/tools/cmake/project.cmake)\n` +
      ucCmake('Project') + `project(${name})\n`;
    files[SRC + 'CMakeLists.txt'] = `# Generated by PinForge. Code between USER CODE markers is kept.\n` +
      `set(srcs "main.c" "periph_init.c")\nset(requires ${[...new Set([...[...comps].sort(), 'log', 'freertos'])].join(' ')})\n` +
      ucCmake('Sources', '# list(APPEND srcs "my_file.c")\n# list(APPEND requires my_component)\n') +
      `idf_component_register(SRCS \${srcs}\n                       INCLUDE_DIRS "."\n                       PRIV_REQUIRES \${requires})\n`;

    // sdkconfig.defaults
    {
      const L = [`# Generated by PinForge — ${CHIP.name} system settings`, `CONFIG_IDF_TARGET="${CHIP.target}"`, ''];
      L.push('# CPU / RTOS', `CONFIG_ESP_DEFAULT_CPU_FREQ_MHZ_${sys.cpu}=y`, `CONFIG_FREERTOS_HZ=${sys.tick}`, '');
      L.push('# Flash');
      const ff = String(sys.flashFreq).toUpperCase(), pf = String(sys.psramFreq).toUpperCase();
      if (sys.flashMode === 'opi') {
        L.push('CONFIG_ESPTOOLPY_OCT_FLASH=y', 'CONFIG_ESPTOOLPY_FLASHMODE_OPI=y');
        // 120 MHz octal flash is only offered in STR sample mode (DTR at 120 MHz is experimental)
        if (ff === '120M') L.push('CONFIG_ESPTOOLPY_FLASH_SAMPLE_MODE_STR=y');
      } else L.push(`CONFIG_ESPTOOLPY_FLASHMODE_${sys.flashMode.toUpperCase()}=y`);
      L.push(`CONFIG_ESPTOOLPY_FLASHFREQ_${ff}=y`, `CONFIG_ESPTOOLPY_FLASHSIZE_${sys.flashSize}=y`, '');
      if (sys.psram !== 'none' && (CHIP.sysOptions.psram || []).length > 1) {
        L.push('# PSRAM', 'CONFIG_SPIRAM=y', `CONFIG_SPIRAM_MODE_${sys.psram === 'octal' ? 'OCT' : 'QUAD'}=y`);
        // SPIRAM_SPEED_120M depends on SPIRAM_MODE_QUAD || IDF_EXPERIMENTAL_FEATURES
        if (pf === '120M' && sys.psram === 'octal') L.push('CONFIG_IDF_EXPERIMENTAL_FEATURES=y');
        L.push(`CONFIG_SPIRAM_SPEED_${pf}=y`, '');
      }
      L.push('# Console');
      L.push({ usb_serial_jtag: 'CONFIG_ESP_CONSOLE_USB_SERIAL_JTAG=y', usb_cdc: 'CONFIG_ESP_CONSOLE_USB_CDC=y', uart0: 'CONFIG_ESP_CONSOLE_UART_DEFAULT=y', none: 'CONFIG_ESP_CONSOLE_NONE=y' }[sys.console] || 'CONFIG_ESP_CONSOLE_UART_DEFAULT=y');
      // Secondary console defaults to USB Serial/JTAG; drop it when GPIO19/20 are used as GPIO or for USB OTG
      const hasUsj = (CHIP.sysOptions.usb || []).some(o => o[0] === 'serial_jtag');
      if (hasUsj && sys.usb !== 'serial_jtag') L.push('CONFIG_ESP_CONSOLE_SECONDARY_NONE=y');
      L.push('');
      L.push('# RTC slow clock', `CONFIG_RTC_CLK_SRC_${sys.rtcClk.toUpperCase()}=y`, '');
      L.push('# Logging', `CONFIG_LOG_DEFAULT_LEVEL_${sys.logLevel.toUpperCase()}=y`, '');
      if (typeof CHIP.sdkconfigExtra === 'function') { const x = CHIP.sdkconfigExtra(sys) || []; if (x.length) L.push(`# ${CHIP.name} specific`, ...x, ''); }
      if (sys.usb === 'otg') L.push('# USB OTG selected: add the TinyUSB component, e.g. `idf.py add-dependency espressif/esp_tinyusb`', '');
      files['sdkconfig.defaults'] = L.join('\n');
    }

    if (pio) {
      const env = state.project.pioEnv || (CHIP.pio && CHIP.pio.env) || CHIP.target;
      const fmode = sys.flashMode === 'opi' ? 'dout' : sys.flashMode;   // esptool header mode; octal is enabled by the bootloader
      const ffreq = { '20m': '20000000L', '26m': '26000000L', '40m': '40000000L', '80m': '80000000L', '120m': '120000000L' }[sys.flashFreq] || '80000000L';
      files['platformio.ini'] = `; Generated by PinForge. Lines between USER CODE markers are kept on regeneration.\n` +
        `; Chip/peripheral settings live in sdkconfig.defaults and ${SRC}periph_init.c.\n\n` +
        `[platformio]\ndefault_envs = ${env}\n` + (SRC !== 'src/' ? `src_dir = ${SRC.slice(0, -1)}\n` : '') + `\n` +
        `[env:${env}]\n` +
        `; ESP-IDF v6.1 is required for the generated drivers (espressif32 platform 7.1 or newer)\n` +
        `platform = espressif32 @ >=7.1.0\n` +
        `board = ${state.project.pioBoard || (CHIP.pio && CHIP.pio.board) || 'esp32-s3-devkitc-1'}\n` +
        `framework = espidf\n` +
        `monitor_speed = 115200\n` +
        `monitor_filters = esp32_exception_decoder\n` +
        `board_build.flash_mode = ${fmode}\n` +
        `board_build.f_flash = ${ffreq}\n` +
        `board_upload.flash_size = ${sys.flashSize}\n` +
        `; USER CODE BEGIN env\n; e.g. upload_port = COM5\n; USER CODE END env\n\n` +
        `; USER CODE BEGIN extra_envs\n; USER CODE END extra_envs\n`;
      files['.gitignore'] = '.pio/\nsdkconfig.*\n!sdkconfig.defaults\nmanaged_components/\n';
    } else {
      files['.gitignore'] = 'build/\nsdkconfig.old\nmanaged_components/\n';
    }
    files[`${name}.esp32cfg`] = JSON.stringify(state, null, 2) + '\n';
    return { name, files };
  };

  // Merge USER CODE sections from an existing file into freshly generated text (line based, works for /* */ and # markers)
  CODEGEN.mergeUserCode = function (oldText, newText) {
    const re = /USER CODE (BEGIN|END) (.+?)\s*(\*\/)?\s*$/;
    const saved = {};
    let cur = null, buf = [];
    for (const line of oldText.split('\n')) {
      const m = line.match(re);
      if (m && m[1] === 'BEGIN') { cur = m[2]; buf = []; continue; }
      if (m && m[1] === 'END' && cur === m[2]) { saved[cur] = buf; cur = null; continue; }
      if (cur !== null) buf.push(line);
    }
    const out = [];
    let skip = null;
    for (const line of newText.split('\n')) {
      const m = line.match(re);
      if (m && m[1] === 'BEGIN') { out.push(line); if (saved[m[2]]) { out.push(...saved[m[2]]); skip = m[2]; } continue; }
      if (m && m[1] === 'END' && skip === m[2]) { skip = null; out.push(line); continue; }
      if (skip === null) out.push(line);
    }
    return out.join('\n');
  };
})();

if (typeof module !== 'undefined') module.exports = { CODEGEN };
