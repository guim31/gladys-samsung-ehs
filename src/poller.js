// -----------------------------------------------------------------------------
// The container's own reading timer.
//
// The devices are published with `should_poll: false`: the core's polling
// cannot be trusted (Gladys 5.2.0 skips devices created without
// `should_poll`, GladysAssistant/Gladys#3198), and the interval is a user
// setting in seconds. So the container reads the module itself, at the
// configured pace. Reads never overlap: a caller arriving during a read waits
// for it.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';

const logger = createLogger({ name: 'samsung-ehs-poller' });

/**
 * @param {object} options
 * @param {object} options.gladys
 * @param {import('./hub.js').EhsHub} options.hub
 * @param {boolean} [options.timers] run the periodic timer (tests may turn it off)
 * @param {() => void} [options.onDeviceRead] a device just added was read
 * @param {number} [options.periodMs] test seam: overrides the configured interval
 */
export function createPoller({ gladys, hub, timers = true, onDeviceRead, periodMs: forcedMs }) {
  let timer = null;
  let stopped = true;
  let inFlight = null;

  const periodMs = () => forcedMs ?? (hub.config?.poll_interval ?? 30) * 1000;

  /** One read; a second caller waits for the read in progress. */
  async function cycle() {
    if (inFlight) {
      return inFlight;
    }
    if (gladys.connected === false) {
      logger.debug('Gladys unreachable: cycle skipped');
      return undefined;
    }
    inFlight = hub.poll().finally(() => {
      inFlight = null;
    });
    return inFlight;
  }

  function schedule() {
    clearTimeout(timer);
    timer = null;
    if (!timers || stopped) {
      return;
    }
    timer = setTimeout(async () => {
      timer = null;
      try {
        await cycle();
      } catch (err) {
        logger.error(`Reading cycle failed (${err.message})`);
      } finally {
        schedule();
      }
    }, periodMs());
  }

  return {
    /** A device just added or updated: the SDK forgot its states, read and publish them all. */
    register() {
      const reread = async (device) => {
        if (!hub.isOurs(device.external_id)) {
          return;
        }
        if (inFlight) {
          await inFlight;
        }
        await cycle();
        onDeviceRead?.(device);
      };
      // Fallback only: the devices are published with should_poll: false.
      gladys.onPoll(async (device) => {
        if (hub.isOurs(device.external_id) && !inFlight) {
          await cycle();
        }
      });
      gladys.onDeviceCreated(reread);
      gladys.onDeviceUpdated(reread);
    },

    /** (Re)start: a new configuration, a (re)connection. Reads at once. */
    async restart() {
      stopped = false;
      schedule();
      // A read started before (with the previous configuration) is not this one.
      if (inFlight) {
        await inFlight.catch(() => {});
      }
      await cycle();
    },

    cycle,

    stop() {
      stopped = true;
      clearTimeout(timer);
      timer = null;
    },
  };
}
