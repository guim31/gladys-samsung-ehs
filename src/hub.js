// -----------------------------------------------------------------------------
// The hub: the configured heat pump, its module, what the last read gave, and
// every command. The SDK handlers (src/app.js) all go through it.
//
// - A read cycle reads the module once, publishes the values that changed
//   (plus a heartbeat every 6 hours) for the devices the user added, follows
//   the connection status, and fires `fault_raised` when a new fault code
//   appears.
// - A command is checked first (control allowed, module ready, value in the
//   bounds of the manual, not too many commands lately), skipped when the
//   heat pump already has the value, then written once and confirmed by
//   reading back. Never written again by the integration.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { isValidHost } from './config.js';
import {
  GLADYS_TO_DHW,
  THERMOSTAT_MODE,
  buildDevices,
  deviceIds,
  extrasOf,
  faultsOf,
  readingsOf,
} from './devices.js';
import { EhsClient, FEATURE_CONFIRM_MS, SCENE_CONFIRM_MS } from './ehs.js';
import { localize, pick } from './i18n.js';
import { ModbusException } from './modbus/frames.js';
import { createIssueLog } from './issues.js';
import {
  BOUNDS,
  DHW_MODE,
  INDOOR,
  SAMSUNG_MODE,
  encodeTemperature,
  isReady,
  unitFamily,
} from './registers.js';
import { ACTION_TEXT, FAMILIES, STATUS, VALUES, WRITE_ERRORS } from './texts.js';

const logger = createLogger({ name: 'samsung-ehs' });

export const HEARTBEAT_MS = 6 * 60 * 60 * 1000;
export const TRIGGERS = { FAULT_RAISED: 'fault_raised' };
export const SCENE_ACTIONS = { SET_WATER_SETPOINT: 'set_water_setpoint' };
/** At most this many commands in WRITE_WINDOW_MS: a scene loop is stopped there. */
export const WRITE_BUDGET = 20;
export const WRITE_WINDOW_MS = 10 * 60 * 1000;

/**
 * An error shown in red by Gladys, with its message in the four languages
 * (the core reads `message` as a multi-language object).
 */
export class ActionFailure extends Error {
  constructor(text) {
    super(text.en);
    this.message = text;
  }
}

const fail = (text, ...args) => {
  throw new ActionFailure(localize(text, ...args));
};

export class EhsHub {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake Gladys)
   * @param {Function} [options.createSocket] test seam
   * @param {() => number} [options.now]
   * @param {(ms: number) => Promise<void>} [options.sleep] test seam (write confirmation)
   * @param {() => void} [options.onChange] the widget content changed
   * @param {number} [options.timeoutMs] per Modbus request
   */
  constructor({ gladys, createSocket, now = () => Date.now(), sleep, onChange, timeoutMs = 3000 }) {
    this.gladys = gladys;
    this.timeoutMs = timeoutMs;
    this.createSocket = createSocket;
    this.now = now;
    this.sleep = sleep;
    this.onChange = onChange ?? (() => {});
    this.issues = createIssueLog(logger);
    this.config = null;
    this.client = null;
    /** Times of the commands sent: kept across reconfigurations (the budget). */
    this.writes = [];
    /** Bumped by every command confirmed: a read started before it is stale. */
    this.writeSeq = 0;
    this.reset();
  }

  reset() {
    this.snapshot = null;
    this.readings = {};
    this.lastReadAt = null;
    this.reachable = null;
    this.faultCodes = null;
    this.lastStatusKey = null;
    this.lastDhwMode = DHW_MODE.STANDARD;
    this.features = new Map(); // feature external_id -> key
  }

  /**
   * Apply a configuration: a new client, the devices published.
   * @param {object} config normalized
   */
  async configure(config) {
    this.stop();
    this.reset();
    this.config = config;
    if (!config.host) {
      await this.setStatus('noHost', false, STATUS.noHost);
      return;
    }
    if (!isValidHost(config.host)) {
      await this.setStatus('badHost', false, STATUS.badHost);
      return;
    }
    this.client = new EhsClient({
      host: config.host,
      port: config.port,
      framing: config.framing,
      unitId: config.unit_id,
      indoorUnit: config.indoor_unit,
      timeoutMs: this.timeoutMs,
      createSocket: this.createSocket,
      now: this.now,
      sleep: this.sleep,
    });
    this.ids = deviceIds(this.gladys, config);
    const devices = buildDevices(this.gladys, config);
    for (const device of devices) {
      for (const feature of device.features) {
        this.features.set(feature.external_id, feature.external_id.split(':').pop());
      }
    }
    await this.gladys.publishDiscoveredDevices(devices);
    logger.info(
      `Configured: gateway ${config.host}:${config.port} (${config.framing}), unit ${config.unit_id}, indoor unit ${config.indoor_unit}`,
    );
  }

  get configured() {
    return this.client !== null;
  }

  /** Whether one of the two devices is added to Gladys. */
  isOurs(externalId) {
    return (
      this.configured &&
      (externalId === this.ids.heatPump.device || externalId === this.ids.hotWater.device)
    );
  }

  createdDeviceIds() {
    if (!this.configured) {
      return [];
    }
    const ours = new Set([this.ids.heatPump.device, this.ids.hotWater.device]);
    return (this.gladys.devices ?? [])
      .map((device) => device.external_id)
      .filter((id) => ours.has(id));
  }

  // --- Reading -----------------------------------------------------------------------

  /** One read cycle. Never throws. */
  async poll() {
    if (!this.configured) {
      return;
    }
    const { client, writeSeq } = this;
    let snapshot;
    try {
      snapshot = await client.readSnapshot();
    } catch (err) {
      if (this.client !== client) {
        return; // reconfigured meanwhile: this read belongs to the old client
      }
      this.issues.fail('read', `MIM-B19N module unreachable (${err.message})`);
      if (this.reachable !== false) {
        this.reachable = false;
        this.onChange();
      }
      await this.setStatus('unreachable', false, STATUS.unreachable);
      return;
    }
    if (this.client !== client || this.writeSeq !== writeSeq) {
      return; // reconfigured, or a command changed values while reading
    }
    this.issues.ok('read', 'MIM-B19N module answering again');
    if (snapshot.mappingWritten) {
      logger.debug(
        `Additional registers mapped (outdoor ${this.client.mapping.outdoor}, indoor ${this.client.mapping.indoor})`,
      );
      if (this.client.mapping.outdoor === false || this.client.mapping.indoor === false) {
        this.issues.fail('mapping', 'The MIM-B19N module refused the additional registers');
      } else {
        this.issues.ok('mapping', 'Additional registers accepted');
      }
    }
    const becameReachable = this.reachable !== true;
    this.reachable = true;
    this.snapshot = snapshot;
    this.lastReadAt = this.now();

    if (!snapshot.ready) {
      if (snapshot.commError) {
        // The module keeps the last values of a unit it lost: nothing published.
        this.issues.fail('ready', 'The module lost the communication with the indoor unit');
        await this.setStatus('moduleError', false, STATUS.moduleError);
      } else {
        this.issues.fail(
          'ready',
          'The indoor unit is not ready (module tracking, or indoor unit number)',
        );
        await this.setStatus('notReady', false, STATUS.notReady);
      }
      if (becameReachable) {
        this.onChange();
      }
      return;
    }
    this.issues.ok('ready', 'Indoor unit ready');

    const moduleError = (snapshot.module.status ?? 0) & 0b110;
    if (moduleError) {
      this.issues.fail('module', `The MIM-B19N module reports error bits ${moduleError}`);
      await this.setStatus('moduleError', false, STATUS.moduleError);
    } else {
      this.issues.ok('module', 'MIM-B19N module error cleared');
      await this.setStatus('ok', true);
    }

    this.readings = readingsOf(snapshot, this.config);
    const dhwMode = snapshot.indoor[INDOOR.DHW_MODE];
    if (dhwMode !== undefined && dhwMode < DHW_MODE.FORCE) {
      this.lastDhwMode = dhwMode;
    }
    await this.publishReadings();
    await this.followFaults(snapshot);
    if (becameReachable) {
      this.onChange();
    }
  }

  /** Publish what changed, for the devices added to Gladys. */
  async publishReadings(keys) {
    const created = new Set(this.createdDeviceIds());
    if (created.size === 0) {
      return;
    }
    const states = [];
    for (const [externalId, key] of this.features) {
      const deviceId = externalId.slice(0, externalId.lastIndexOf(':'));
      if (!created.has(deviceId) || (keys && !keys.includes(key))) {
        continue;
      }
      const value = this.readings[key];
      if (value === undefined) {
        continue;
      }
      states.push(
        typeof value === 'object'
          ? { device_feature_external_id: externalId, text: value.text }
          : { device_feature_external_id: externalId, state: value },
      );
    }
    if (states.length === 0) {
      return;
    }
    try {
      const { count } = await this.gladys.publishChangedStates(states, {
        heartbeat: HEARTBEAT_MS,
      });
      this.issues.ok('publish', 'States accepted by Gladys again');
      if (count > 0) {
        logger.debug(`${count} state(s) published`);
      }
    } catch (err) {
      this.issues.fail('publish', `Gladys refused the states (${err.message})`);
    }
  }

  /** Fire `fault_raised` for every code that was not there at the previous read. */
  async followFaults(snapshot) {
    const faults = faultsOf(snapshot);
    if (!faults) {
      return;
    }
    const previous = this.faultCodes;
    this.faultCodes = new Set(faults.map((fault) => fault.code));
    if (previous === null) {
      return; // first read: a fault already there is not "raised" now
    }
    const fresh = faults.filter((fault) => !previous.has(fault.code));
    if (fresh.length > 0 || previous.size !== this.faultCodes.size) {
      this.onChange();
    }
    if (!this.createdDeviceIds().includes(this.ids.heatPump.device)) {
      return;
    }
    const name =
      (this.gladys.devices ?? []).find((device) => device.external_id === this.ids.heatPump.device)
        ?.name ?? '';
    for (const fault of fresh) {
      logger.warn(`Heat pump fault ${fault.code} (${fault.source} unit)`);
      await this.gladys
        .publishSceneEvent(TRIGGERS.FAULT_RAISED, {
          device: this.ids.heatPump.device,
          device_name: name,
          code: fault.code,
          source: pick(VALUES[fault.source], this.config.language),
        })
        .catch((err) => logger.warn(`Scene event refused (${err.message})`));
    }
  }

  async setStatus(key, connected, message) {
    if (this.lastStatusKey === key) {
      return;
    }
    this.lastStatusKey = key;
    try {
      await this.gladys.setConnectionStatus(connected, message);
    } catch (err) {
      this.lastStatusKey = null;
      logger.warn(`Connection status refused (${err.message})`);
    }
  }

  // --- Commands ------------------------------------------------------------------------

  /** The checks every command goes through first. */
  checkCanWrite() {
    if (!this.configured) {
      fail(WRITE_ERRORS.unreachable);
    }
    if (!this.config.allow_control) {
      fail(WRITE_ERRORS.controlOff);
    }
    if (!this.snapshot || this.reachable === false) {
      fail(WRITE_ERRORS.unreachable);
    }
    if (!this.snapshot.ready) {
      fail(WRITE_ERRORS.notReady);
    }
    if ((this.snapshot.module.status ?? 0) & 0b110) {
      // The module's link to the heat pump is in error: values may be stale.
      fail(STATUS.moduleError);
    }
    const now = this.now();
    this.writes = this.writes.filter((at) => now - at < WRITE_WINDOW_MS);
    if (this.writes.length >= WRITE_BUDGET) {
      fail(WRITE_ERRORS.tooMany);
    }
  }

  /**
   * Write indoor registers, except those that already hold their value, and
   * confirm them by reading back, all within `timeoutMs` from the call.
   * @param {Array<{ offset: number, word: number, tolerance?: number }>} writes
   * @throws ActionFailure when the module does not answer or refuses, or the
   *   heat pump does not confirm
   */
  async writeRegisters(writes, timeoutMs = FEATURE_CONFIRM_MS) {
    const deadline = this.now() + timeoutMs;
    const needed = [];
    for (const write of writes) {
      // Exact: a 0.5 °C change is a change, even if confirmed within a tolerance.
      const current = await this.readLive(write.offset);
      if (current !== write.word) {
        needed.push({ ...write, before: current });
      }
    }
    if (needed.length === 0) {
      logger.debug('The heat pump already has the value: nothing written');
      return;
    }
    this.writes.push(this.now());
    let confirmed;
    try {
      confirmed = await this.client.writeIndoor(needed, { deadline });
    } catch (err) {
      fail(err instanceof ModbusException ? WRITE_ERRORS.refused : WRITE_ERRORS.unreachable);
    }
    this.writeSeq += 1;
    if (!confirmed) {
      logger.warn(
        `The heat pump did not confirm ${needed.map((w) => `${w.word} in register ${w.offset}`).join(', ')}`,
      );
      fail(WRITE_ERRORS.notConfirmed);
    }
    for (const { offset, word } of needed) {
      this.snapshot.indoor[offset] = word;
    }
  }

  /** One register, read now. */
  async readLive(offset) {
    try {
      return await this.client.readIndoor(offset);
    } catch (err) {
      return fail(err instanceof ModbusException ? WRITE_ERRORS.refused : WRITE_ERRORS.unreachable);
    }
  }

  /** One register, written and confirmed. */
  writeRegister(offset, word, timeoutMs) {
    return this.writeRegisters([{ offset, word }], timeoutMs);
  }

  /**
   * A temperature (×10), confirmed within 0.4 °C of the value asked once the
   * register moved: a unit may round its setpoints (0.5 °C or 1 °C steps),
   * but an ignored half-degree change is never taken as confirmed.
   */
  writeTemperature(offset, celsius, timeoutMs) {
    return this.writeRegisters(
      [{ offset, word: encodeTemperature(celsius), tolerance: 4 }],
      timeoutMs,
    );
  }

  /** Current Samsung mode, for the bounds that depend on it. */
  get coolingNow() {
    return this.snapshot?.indoor[INDOOR.MODE] === SAMSUNG_MODE.COOL;
  }

  checkTemperature(value, { min, max }) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      fail(WRITE_ERRORS.badValue, value);
    }
    const rounded = Math.round(value * 10) / 10;
    if (rounded < min || rounded > max) {
      fail(WRITE_ERRORS.outOfRange, rounded, min, max);
    }
    return rounded;
  }

  checkBinary(value) {
    if (value !== 0 && value !== 1) {
      fail(WRITE_ERRORS.badValue, value);
    }
    return value;
  }

  /**
   * A value set from Gladys (dashboard, scene, voice assistant).
   * @param {object} device
   * @param {object} feature
   * @param {number} value
   */
  async setValue(device, feature, value) {
    const key = this.features.get(feature.external_id);
    if (!key) {
      fail(WRITE_ERRORS.unknownFeature);
    }
    this.checkCanWrite();
    const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
    if (typeof number !== 'number' || !Number.isFinite(number)) {
      fail(WRITE_ERRORS.badValue, value);
    }
    const written = await this.applyCommand(key, number);
    logger.info(`${key} set to ${number}`);
    this.readings[key] = written ?? number;
    await this.publishReadings([key]);
    this.onChange();
  }

  async applyCommand(key, value) {
    switch (key) {
      case 'mode':
        return this.setMode(value);
      case 'room_setpoint':
      case 'zone2_room_setpoint': {
        if (key === 'zone2_room_setpoint') {
          this.checkZone2();
        }
        const bounds = this.coolingNow ? BOUNDS.roomCool : BOUNDS.roomHeat;
        const celsius = this.checkTemperature(value, bounds);
        await this.writeTemperature(
          key === 'room_setpoint' ? INDOOR.ROOM_SETPOINT : INDOOR.ZONE2_ROOM_SETPOINT,
          celsius,
        );
        return celsius;
      }
      case 'quiet':
        await this.writeRegister(INDOOR.QUIET, this.checkBinary(value));
        return value;
      case 'away':
        await this.writeRegister(INDOOR.AWAY, this.checkBinary(value));
        return value;
      case 'zone2_power':
        this.checkZone2();
        await this.writeRegister(INDOOR.ZONE2_POWER, this.checkBinary(value));
        return value;
      case 'dhw_power':
        await this.writeRegister(INDOOR.DHW_POWER, this.checkBinary(value));
        return value;
      case 'dhw_mode': {
        const samsung = GLADYS_TO_DHW[value];
        if (samsung === undefined) {
          fail(WRITE_ERRORS.badValue, value);
        }
        await this.writeRegister(INDOOR.DHW_MODE, samsung);
        this.lastDhwMode = samsung;
        this.readings.dhw_force = 0;
        await this.publishReadings(['dhw_force']);
        return value;
      }
      case 'dhw_setpoint': {
        const celsius = this.checkTemperature(value, BOUNDS.dhw);
        await this.writeTemperature(INDOOR.DHW_SETPOINT, celsius);
        return celsius;
      }
      case 'dhw_force': {
        this.checkBinary(value);
        if (value === 1) {
          await this.writeRegister(INDOOR.DHW_MODE, DHW_MODE.FORCE);
        } else if ((await this.readLive(INDOOR.DHW_MODE)) === DHW_MODE.FORCE) {
          await this.writeRegister(INDOOR.DHW_MODE, this.lastDhwMode);
        }
        return value;
      }
      default:
        return fail(WRITE_ERRORS.unknownFeature);
    }
  }

  checkZone2() {
    if (!this.config.zone2) {
      fail(WRITE_ERRORS.zone2Off);
    }
    if (!this.snapshot.mappedIndoor) {
      fail(WRITE_ERRORS.mappingMissing);
    }
  }

  /**
   * Off or heating. Cooling and auto (which can switch to cooling by itself)
   * only from the Samsung controller.
   */
  async setMode(value) {
    if (value === THERMOSTAT_MODE.OFF) {
      await this.writeRegister(INDOOR.POWER, 0);
      return value;
    }
    if (value === THERMOSTAT_MODE.COOLING || value === THERMOSTAT_MODE.AUTO) {
      fail(WRITE_ERRORS.coolingRefused);
    }
    if (value !== THERMOSTAT_MODE.HEATING) {
      fail(WRITE_ERRORS.badValue, value);
    }
    await this.writeRegisters([
      { offset: INDOOR.MODE, word: SAMSUNG_MODE.HEAT },
      { offset: INDOOR.POWER, word: 1 },
    ]);
    return value;
  }

  /**
   * Scene action: the flow (water-out) setpoint of a zone, bounded by the
   * manual and by the maximum the user set in the configuration.
   * @param {{ device: string, zone: string, temperature: number }} fields
   */
  async setWaterSetpoint(fields) {
    if (!this.isOurs(fields?.device)) {
      fail(WRITE_ERRORS.unknownDevice);
    }
    // Zone 1 when the field is left empty (a scene action applies no default).
    const zone = { 1: 1, 2: 2, undefined: 1, '': 1 }[String(fields.zone ?? '')];
    if (!zone) {
      fail(WRITE_ERRORS.badValue, fields.zone);
    }
    this.checkCanWrite();
    if (zone === 2) {
      this.checkZone2();
    }
    // Cooling: 18 to 25 °C. Auto (which may cool by itself) or any mode but
    // heating: no colder than 18 °C either, against condensation.
    const mode = this.snapshot.indoor[INDOOR.MODE];
    const bounds = this.coolingNow
      ? BOUNDS.waterCoolSafe
      : {
          min: mode === SAMSUNG_MODE.HEAT ? BOUNDS.waterHeat.min : BOUNDS.waterCoolSafe.min,
          max: Math.min(BOUNDS.waterHeat.max, this.config.max_water_setpoint),
        };
    const celsius = this.checkTemperature(Number(fields.temperature), bounds);
    await this.writeTemperature(
      zone === 1 ? INDOOR.WATER_OUT_SETPOINT : INDOOR.ZONE2_WATER_SETPOINT,
      celsius,
      SCENE_CONFIRM_MS,
    );
    logger.info(`Zone ${zone} flow setpoint set to ${celsius} °C`);
    const key = zone === 1 ? 'water_setpoint' : 'zone2_water_setpoint';
    this.readings[key] = celsius;
    await this.publishReadings([key]);
    this.onChange();
    return { temperature: celsius };
  }

  /** Action of the Configuration screen: is the module there, and which unit. */
  async testConnection() {
    if (!this.configured) {
      fail(this.config?.host ? STATUS.badHost : STATUS.noHost);
    }
    try {
      const commStatus = await this.client.readIndoor(INDOOR.COMM_STATUS);
      if ((commStatus & 1) === 0) {
        // No unit at this index, or the module is still tracking.
        fail(STATUS.notReady);
      }
      const unitType = await this.client.readIndoor(INDOOR.UNIT_TYPE);
      const family = unitFamily(unitType);
      if (family === 'other') {
        fail(ACTION_TEXT.notHydro);
      }
      const ready = isReady(commStatus);
      return Object.fromEntries(
        Object.entries(ACTION_TEXT.ok).map(([lang, template]) => [
          lang,
          template(pick(FAMILIES[family], lang), ready),
        ]),
      );
    } catch (err) {
      if (err instanceof ActionFailure) {
        throw err;
      }
      return fail(STATUS.unreachable);
    }
  }

  /** What the widget shows. */
  view() {
    if (!this.snapshot?.ready) {
      return {
        reachable: this.reachable,
        ready: false,
        commError: this.snapshot?.commError === true,
        readings: {},
        extras: {},
      };
    }
    return {
      reachable: this.reachable,
      ready: true,
      readings: this.readings,
      extras: extrasOf(this.snapshot),
      faults: faultsOf(this.snapshot) ?? [],
      lastReadAt: this.lastReadAt,
    };
  }

  stop() {
    this.client?.close();
    this.client = null;
  }
}
