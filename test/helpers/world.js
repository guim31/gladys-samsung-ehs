// -----------------------------------------------------------------------------
// A complete test world: the SDK's fake Gladys, a simulated MIM-B19N module
// on 127.0.0.1 (real TCP), and the integration wired on top through
// registerHandlers — the very wiring index.js uses.
// -----------------------------------------------------------------------------

import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../../src/app.js';
import { createMimServer } from './fakeMim.js';

// Keep the test output readable (LOG_LEVEL is read on every log call).
// LOG_LEVEL=debug npm test shows them.
process.env.LOG_LEVEL ??= 'silent';

/** A clock the tests move by hand. */
export function createClock(start = Date.parse('2026-12-01T10:00:00Z')) {
  let now = start;
  return {
    now: () => now,
    advance(ms) {
      now += ms;
    },
  };
}

/**
 * @param {object} [options]
 * @param {object} [options.mim] createMimServer options (indoor, nasa, module, framing...)
 * @param {boolean} [options.server] start a simulated module (default true)
 * @param {object} [options.config] the integration config, merged over the module's address
 * @param {boolean} [options.connect]
 * @param {boolean} [options.createAll] add the discovered devices to Gladys
 * @param {boolean} [options.settled] move the clock past the mapping settle delay and read again
 */
export async function createWorld({
  mim: mimOptions = {},
  server: withServer = true,
  config = {},
  connect = true,
  createAll = true,
  settled = true,
  timers = false,
  pollPeriodMs,
} = {}) {
  const clock = createClock();
  const sim = withServer ? await createMimServer(mimOptions) : null;
  const gladys = createFakeGladys({
    config: {
      ...(sim
        ? {
            host: sim.server.host,
            port: sim.server.port,
            framing: sim.server.framing,
            unit_id: sim.unitId,
          }
        : {}),
      ...config,
    },
  });
  const sleeps = [];
  const app = registerHandlers(gladys, {
    timers,
    pollPeriodMs,
    now: clock.now,
    timeoutMs: 500,
    // Write confirmation: no real waiting, the clock moves.
    sleep: async (ms) => {
      sleeps.push(ms);
      clock.advance(ms);
    },
  });
  const world = {
    gladys,
    fake: gladys.fake,
    app,
    hub: app.hub,
    sim,
    mim: sim?.mim,
    server: sim?.server,
    clock,
    sleeps,
    async createDevices(devices = gladys.fake.discoveredDevices) {
      for (const device of devices) {
        await gladys.fake.deviceCreated(device);
      }
    },
    heatPump: () => gladys.fake.discoveredDevices[0],
    hotWater: () => gladys.fake.discoveredDevices[1],
    feature(key) {
      for (const device of gladys.fake.discoveredDevices) {
        const feature = device.features.find((candidate) =>
          candidate.external_id.endsWith(`:${key}`),
        );
        if (feature) {
          return { device, feature };
        }
      }
      throw new Error(`No feature ${key}`);
    },
    /** The last state published for a feature key. */
    state(key) {
      return gladys.fake.lastState(world.feature(key).feature.external_id);
    },
    /** Set a value as Gladys does; resolves with the ack. */
    setValue(key, value) {
      const { device, feature } = world.feature(key);
      return gladys.fake.setValue(device, feature, value);
    },
    /** One read cycle, as the timer runs it. */
    cycle: () => app.poller.cycle(),
    async stop() {
      await app.stop();
      await sim?.server.close();
    },
  };
  if (connect) {
    await gladys.connect();
    if (settled && sim) {
      clock.advance(30_000);
    }
    if (createAll) {
      await world.createDevices();
    }
  }
  return world;
}

/**
 * Capture the log lines written at `level` and above while `run` runs.
 * @returns {Promise<string[]>}
 */
export async function captureLogs(t, run, level = 'info') {
  const lines = [];
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = level;
  const record = (...args) => lines.push(args.map(String).join(' '));
  t.mock.method(console, 'log', record);
  t.mock.method(console, 'error', record);
  t.mock.method(console, 'warn', record);
  try {
    await run();
  } finally {
    process.env.LOG_LEVEL = previous;
    console.log.mock.restore();
    console.error.mock.restore();
    console.warn.mock.restore();
  }
  return lines;
}
