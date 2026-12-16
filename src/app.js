// -----------------------------------------------------------------------------
// Registers every SDK handler on a GladysIntegration (or the SDK's fake
// Gladys) and returns the pieces, so index.js stays a few lines and the tests
// drive the very same wiring.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { normalizeConfig } from './config.js';
import { EhsHub, SCENE_ACTIONS } from './hub.js';
import { createPoller } from './poller.js';
import { STATUS } from './texts.js';
import { WIDGET_KEY, widgetContent } from './widgets.js';

const logger = createLogger({ name: 'samsung-ehs-app' });

export const ACTIONS = { TEST_CONNECTION: 'test_connection' };

/**
 * @param {object} gladys GladysIntegration instance
 * @param {object} [options] test seams: createSocket, timers, pollPeriodMs, now, sleep, timeoutMs
 */
export function registerHandlers(gladys, options = {}) {
  const refreshWidget = () => gladys.requestWidgetRefresh(WIDGET_KEY);
  const hub = new EhsHub({
    gladys,
    createSocket: options.createSocket,
    now: options.now,
    sleep: options.sleep,
    timeoutMs: options.timeoutMs,
    onChange: refreshWidget,
  });
  const poller = createPoller({
    gladys,
    hub,
    timers: options.timers ?? true,
    periodMs: options.pollPeriodMs,
    onDeviceRead: refreshWidget,
  });

  // Resolved once the first configuration is applied: a command arriving
  // during the first read waits for it instead of finding no device.
  let resolveReady;
  const ready = new Promise((resolve) => {
    resolveReady = resolve;
  });
  const whenReady =
    (fn) =>
    async (...args) => {
      await ready;
      return fn(...args);
    };

  gladys.on('connected', async () => {
    try {
      poller.stop();
      await hub.configure(normalizeConfig(await gladys.getConfig()));
      await poller.restart();
      refreshWidget();
    } catch (err) {
      logger.error('Initialization failed', err);
      await gladys.setConnectionStatus(false, STATUS.initFailed).catch(() => {});
    } finally {
      resolveReady();
    }
  });

  gladys.on('disconnected', () => {
    poller.stop();
  });

  gladys.onConfigUpdated(
    whenReady(async (newConfig) => {
      logger.info('Configuration updated');
      poller.stop();
      await hub.configure(normalizeConfig(newConfig));
      await poller.restart();
      refreshWidget();
    }),
  );

  gladys.onScanRequest(
    whenReady(async () => {
      if (hub.config) {
        await hub.configure(hub.config);
        await poller.restart();
      }
    }),
  );

  gladys.onSetValue(whenReady((device, feature, value) => hub.setValue(device, feature, value)));

  // onDeviceCreated / onDeviceUpdated: read and publish everything again.
  poller.register();
  gladys.onDeviceDeleted(() => refreshWidget());

  gladys.onAction(
    ACTIONS.TEST_CONNECTION,
    whenReady(() => hub.testConnection()),
  );

  gladys.onSceneAction(
    SCENE_ACTIONS.SET_WATER_SETPOINT,
    whenReady((fields) => hub.setWaterSetpoint(fields)),
  );

  gladys.onWidgetGet(
    WIDGET_KEY,
    whenReady(async (request) => widgetContent(hub, gladys, request)),
  );

  return {
    hub,
    poller,
    ready,
    async stop() {
      poller.stop();
      hub.stop();
    },
  };
}
