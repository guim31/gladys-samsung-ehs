// -----------------------------------------------------------------------------
// A simulated Samsung MIM-B19N module, with a Samsung EHS heat pump behind
// it, loaded with the register table of the module's installation manual
// (DB68-07538A, tables 2 and 3). It runs on the fake Modbus server of
// fakeModbus.js, so the integration talks to it over real TCP.
//
// What it simulates, after the manual:
// - registers 0 to 2 (3, the buzzer, is write only: reading it is refused);
// - the block of the indoor unit, 50 + 50 x index, offsets 0 to 49;
// - the additional registers: the NASA message numbers written at 6000
//   (outdoor, shown from 4) and 7000 (indoor, shown from offset 32) select
//   what those registers show, from the heat pump's NASA values; they are
//   0 before a mapping;
// - a control register written is a command to the heat pump: the register
//   keeps its old value until the heat pump applies it, `applyAfterReads`
//   reads later (0: at once), or never if the heat pump refuses
//   (`refuse` set of offsets);
// - a restart: every register back to 0, the mapping forgotten, the tracking
//   done again (`restart()`, then `track()`).
// -----------------------------------------------------------------------------

import { createFakeModbusServer, createUnit } from './fakeModbus.js';

/** NASA values of a Samsung EHS Mono in heating, hot water on (realistic). */
export const NASA_DEFAULTS = {
  0x8238: 42, // compressor frequency, Hz
  0x8204: 75, // outdoor temperature x10: 7.5 °C
  0x411e: 0, // zone 2 off
  0x42d7: 350, // zone 2 flow setpoint 35.0 °C
  0x42d6: 200, // zone 2 room setpoint 20.0 °C
  0x4087: 0, // booster heater off
  0x406c: 0, // backup heater off
  0x42e9: 185, // water flow 18.5 L/min
  0x42f1: 0, // FR control not used
  0x4067: 0, // 3-way valve toward space heating
};

/** Indoor block (offsets) of the same heat pump. */
export const INDOOR_DEFAULTS = {
  0: 0b0111, // communication status: exists, type OK, ready
  1: 0x0073, // unit type: EHS (115)
  2: 1, // on
  3: 4, // heat
  4: 0,
  5: 0,
  6: 0,
  7: 0,
  8: 210, // room setpoint 21.0 °C
  9: 227, // room temperature 22.7 °C
  10: 0,
  11: 0,
  12: 0,
  13: 0, // indoor error: none
  14: 0,
  15: 304, // water in (return) 30.4 °C
  16: 352, // water out (flow) 35.2 °C
  17: 0,
  18: 380, // water-out setpoint 38.0 °C
  19: 0,
  20: 0,
  21: 0,
  22: 1, // hot water on
  23: 1, // hot water standard
  24: 550, // hot water setpoint 55.0 °C
  25: 498, // hot water 49.8 °C
  26: 0,
  27: 0,
  28: 0, // quiet off
  29: 0, // away off
  30: 0,
  31: 0,
};

const CONTROL_OFFSETS = new Set([2, 3, 8, 18, 22, 23, 24, 28, 29, 32, 33, 34]);

/**
 * @param {object} [options]
 * @param {number} [options.indoorUnit]
 * @param {object} [options.indoor] indoor offsets to override
 * @param {object} [options.nasa] NASA values to override
 * @param {object} [options.module] { status, outdoorError, defrost }
 * @param {boolean} [options.refuseMapping] answer exception 2 to the mapping writes
 * @param {boolean} [options.echoMapping] serve the mapping written back at 6000/7000
 *   (false: those registers keep reading 0, as some modules may do)
 */
export function createMim({
  indoorUnit = 0,
  indoor = {},
  nasa = {},
  module = {},
  refuseMapping = false,
  echoMapping = true,
} = {}) {
  const unit = createUnit();
  const base = 50 + 50 * indoorUnit;
  const state = {
    base,
    nasa: { ...NASA_DEFAULTS, ...nasa },
    indoor: { ...INDOOR_DEFAULTS, ...indoor },
    module: { status: 0, outdoorError: 0, defrost: 0, ...module },
    outdoorMap: [],
    indoorMap: [],
    applyAfterReads: 0,
    refuse: new Set(),
    /** Offsets whose writes the module answers with exception 2. */
    reject: new Set(),
    pending: [],
    commands: [],
    tracked: true,
  };

  const set = (address, word) => unit.holding.set(address, word & 0xffff);

  /** Push the heat pump's state into the registers (what the module does). */
  function refresh() {
    if (!state.tracked) {
      for (const address of unit.holding.keys()) {
        if (address < 6000) set(address, 0);
      }
      return;
    }
    set(0, state.module.status);
    set(1, state.module.outdoorError);
    set(2, state.module.defrost);
    for (let i = 0; i < 46; i += 1) {
      const message = state.outdoorMap[i];
      set(4 + i, message === undefined ? 0 : (state.nasa[message] ?? 0));
    }
    for (let offset = 0; offset < 32; offset += 1) {
      set(base + offset, state.indoor[offset] ?? 0);
    }
    for (let i = 0; i < 18; i += 1) {
      const message = state.indoorMap[i];
      set(base + 32 + i, message === undefined ? 0 : (state.nasa[message] ?? 0));
    }
  }

  // Every register the module serves exists (3 is write only).
  for (const address of [0, 1, 2]) set(address, 0);
  for (let i = 4; i < 50; i += 1) set(i, 0);
  for (let offset = 0; offset < 50; offset += 1) set(base + offset, 0);
  for (let i = 0; i < 46; i += 1) set(6000 + i, 0);
  for (let i = 0; i < 18; i += 1) set(7000 + i, 0);
  refresh();

  /** The heat pump applies a command it accepted. */
  function apply({ offset, word }) {
    if (offset >= 32) {
      const message = state.indoorMap[offset - 32];
      if (message !== undefined) state.nasa[message] = word;
    } else {
      state.indoor[offset] = word;
    }
  }

  unit.onWrite = (address, words) => {
    if (address === 6000 || address === 7000) {
      if (refuseMapping) {
        return 2;
      }
      if (address === 6000) state.outdoorMap = [...words];
      else state.indoorMap = [...words];
      if (echoMapping) words.forEach((word, i) => set(address + i, word));
      refresh();
      return 0;
    }
    if (words.length !== 1) {
      return 2;
    }
    const offset = address - base;
    if (!CONTROL_OFFSETS.has(offset)) {
      return 2;
    }
    if (state.reject.has(offset)) {
      return 2;
    }
    state.commands.push({ offset, word: words[0] });
    if (state.refuse.has(offset)) {
      return 0; // sent to the heat pump, which ignores it
    }
    if (state.applyAfterReads === 0) {
      apply({ offset, word: words[0] });
      refresh();
    } else {
      state.pending.push({ offset, word: words[0], reads: state.applyAfterReads });
    }
    return 0;
  };

  // The heat pump applies a pending command after some reads.
  unit.tick = () => {
    for (const command of state.pending) {
      command.reads -= 1;
    }
    const due = state.pending.filter((command) => command.reads <= 0);
    state.pending = state.pending.filter((command) => command.reads > 0);
    due.forEach(apply);
    if (due.length > 0) refresh();
  };
  return {
    unit,
    state,
    /** Change what the heat pump reports. */
    update({ indoor: indoorValues = {}, nasa: nasaValues = {}, module: moduleValues = {} } = {}) {
      Object.assign(state.indoor, indoorValues);
      Object.assign(state.nasa, nasaValues);
      Object.assign(state.module, moduleValues);
      refresh();
    },
    /** The module restarts: registers at 0, mapping forgotten, not tracked yet. */
    restart() {
      state.outdoorMap = [];
      state.indoorMap = [];
      for (let i = 0; i < 46; i += 1) set(6000 + i, 0);
      for (let i = 0; i < 18; i += 1) set(7000 + i, 0);
      state.tracked = false;
      refresh();
    },
    /** The tracking is done again. */
    track() {
      state.tracked = true;
      refresh();
    },
    refresh,
  };
}

/**
 * A fake Modbus server with one simulated module.
 * @param {object} [options] createMim options, plus unitId, framing, host, port
 */
export async function createMimServer({
  unitId = 1,
  framing = 'tcp',
  host,
  port,
  ...options
} = {}) {
  const mim = createMim(options);
  const server = await createFakeModbusServer({
    units: { [unitId]: mim.unit },
    framing,
    ...(host ? { host } : {}),
    ...(port ? { port } : {}),
  });
  // Each read request lets the heat pump apply a delayed command.
  const requestsPush = server.requests.push.bind(server.requests);
  server.requests.push = (request) => {
    if (request.functionCode === 3) mim.unit.tick();
    return requestsPush(request);
  };
  return { server, mim, unitId };
}
