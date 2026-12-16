// -----------------------------------------------------------------------------
// The MIM-B19N module behind its RS-485 to TCP gateway: reads, the mapping of
// the additional registers, and the writes confirmed by reading back.
//
// - Mapping (table 3 of the manual): the NASA message numbers are written at
//   6000 (outdoor) and 7000 (indoor), all at once with FC 16, so that the
//   outdoor temperature, the compressor, zone 2, the heaters and the 3-way
//   valve show in the registers. The module forgets them when it restarts:
//   they are written only once the indoor unit is ready and is an EHS (never
//   to an unknown device), again whenever it becomes ready again (the module
//   just finished its tracking), and when the mapping registers read back
//   differ (a restart between two reads) - the latter only if the module
//   echoed the mapping right after writing it, and at most every 10 minutes.
//   A mapped register holds 0 until the module received the value from the
//   heat pump: its values are ignored for MAPPING_SETTLE_MS after a mapping.
// - Writes: a holding register written is a command sent to the heat pump,
//   and the register only changes once the heat pump reports the new value.
//   So a write is followed by reads of the same register, twice a second,
//   until a deadline within the time Gladys waits for the answer (3.5 s for a
//   device command, 15 s for a scene action); a value not confirmed is
//   reported, never sent again (no write loop).
// -----------------------------------------------------------------------------

import { ConnectionPool } from './modbus/connection.js';
import { ModbusException } from './modbus/frames.js';
import { BlockReader } from './modbus/reader.js';
import {
  INDOOR,
  INDOOR_MAP_ADDRESS,
  INDOOR_MESSAGES,
  INDOOR_READ_COUNT,
  MODULE,
  OUTDOOR_MAP_ADDRESS,
  OUTDOOR_MESSAGES,
  indoorBase,
  isReady,
  unitFamily,
} from './registers.js';

export const MAPPING_SETTLE_MS = 20_000;
/** Gladys waits 5 s for the ack of a device command: confirm within 3.5 s. */
export const FEATURE_CONFIRM_MS = 3500;
/** A scene action has 30 s (its timeout_seconds). */
export const SCENE_CONFIRM_MS = 15_000;
export const CONFIRM_INTERVAL_MS = 500;
/** A mapping found lost on read back is written again at most this often. */
export const REMAP_MIN_INTERVAL_MS = 10 * 60_000;

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The points read in every cycle: the module's (address 3, the write-only
 * buzzer, is skipped, never spanned) and the indoor unit's, read as one block:
 * every address of the block is defined by the manual (offset 7, a write-only
 * "clear filter alarm", included); a module refusing the block makes the
 * reader split it, point by point.
 */
function readPoints(indoorUnit) {
  const base = indoorBase(indoorUnit);
  const module = [
    MODULE.STATUS,
    MODULE.OUTDOOR_ERROR,
    MODULE.DEFROST,
    MODULE.COMPRESSOR_HZ,
    MODULE.OUTDOOR_TEMP,
  ].map((address) => ({ id: `m${address}`, table: 'holding', address, count: 1 }));
  const indoor = Object.values(INDOOR)
    .filter((offset) => offset < INDOOR_READ_COUNT)
    .map((offset) => ({ id: `i${offset}`, table: 'holding', address: base + offset, count: 1 }));
  return { module, indoor };
}

export class EhsClient {
  /**
   * @param {object} options
   * @param {string} options.host
   * @param {number} options.port
   * @param {string} options.framing tcp | rtu_over_tcp
   * @param {number} options.unitId Modbus address of the module (DIP and rotary switches)
   * @param {number} options.indoorUnit 0..47
   * @param {number} [options.timeoutMs]
   * @param {Function} [options.createSocket] test seam
   * @param {() => number} [options.now]
   * @param {(ms: number) => Promise<void>} [options.sleep] test seam
   */
  constructor({
    host,
    port,
    framing,
    unitId,
    indoorUnit,
    timeoutMs = 3000,
    createSocket,
    now = () => Date.now(),
    sleep = defaultSleep,
  }) {
    this.pool = new ConnectionPool({ createSocket, now });
    this.connection = this.pool.get({ host, port, framing, timeoutMs });
    this.unitId = unitId;
    this.indoorUnit = indoorUnit;
    this.base = indoorBase(indoorUnit);
    this.now = now;
    this.sleep = sleep;
    this.reader = new BlockReader();
    this.points = readPoints(indoorUnit);
    /** Mapping state: undefined = to write, true = written, false = refused by the module. */
    this.mapping = { outdoor: undefined, indoor: undefined, at: 0 };
    this.wasReady = false;
    /** Whether the module serves the mapping registers back (undefined: not tried yet). */
    this.mappingReadable = undefined;
    this.lastLossRemapAt = -Infinity;
  }

  /** Forget the mapping: it is written again before the next read. */
  invalidateMapping() {
    this.mapping = { outdoor: undefined, indoor: undefined, at: 0 };
  }

  /**
   * Write the NASA message numbers of table 3 (FC 16, all at once).
   * A module that refuses them (Modbus exception) is remembered: the mapped
   * values are then never published.
   * @throws when the module does not answer
   */
  async writeMapping() {
    const write = async (address, messages) => {
      try {
        await this.connection.writeRegisters(this.unitId, address, messages);
        return true;
      } catch (err) {
        if (err instanceof ModbusException) {
          return false;
        }
        throw err;
      }
    };
    this.mapping = {
      outdoor: await write(OUTDOOR_MAP_ADDRESS, OUTDOOR_MESSAGES),
      indoor: await write(INDOOR_MAP_ADDRESS, INDOOR_MESSAGES),
      at: this.now(),
    };
    // Does the module serve the mapping back? Only then can a lost mapping be
    // told from a module that answers 0 there (no rewrite on every read).
    this.mappingReadable = await this.mappingEchoed();
    return this.mapping;
  }

  /** Whether the mapping registers read back hold what was written. */
  async mappingEchoed() {
    try {
      for (const [enabled, address, messages] of [
        [this.mapping.outdoor, OUTDOOR_MAP_ADDRESS, OUTDOOR_MESSAGES],
        [this.mapping.indoor, INDOOR_MAP_ADDRESS, INDOOR_MESSAGES],
      ]) {
        if (!enabled) {
          continue;
        }
        const words = await this.connection.read(this.unitId, 'holding', address, messages.length);
        if (words.some((word, i) => word !== messages[i])) {
          return false;
        }
      }
      return true;
    } catch (err) {
      if (err instanceof ModbusException) {
        return false;
      }
      throw err;
    }
  }

  /**
   * Whether the module forgot the mapping (it restarted between two reads,
   * on the same TCP connection): the mapping registers read back differ.
   * Only for a module that echoed the mapping; at most every 10 minutes.
   */
  async mappingLost() {
    if (
      this.mappingReadable !== true ||
      this.now() - this.lastLossRemapAt < REMAP_MIN_INTERVAL_MS
    ) {
      return false;
    }
    if (await this.mappingEchoed()) {
      return false;
    }
    this.lastLossRemapAt = this.now();
    return true;
  }

  /**
   * Read everything once.
   * @returns {Promise<{ module, indoor: number[], ready: boolean, commError: boolean,
   *   commStatus, unitType, mappedOutdoor: boolean, mappedIndoor: boolean,
   *   mappingWritten: boolean }>}
   * @throws when the gateway or the module does not answer
   */
  async readSnapshot() {
    let mappingWritten = false;
    let results = await this.readAll();
    const word = (id) => {
      const value = results.get(id);
      return Array.isArray(value) ? value[0] : undefined;
    };
    const status = () => {
      const commStatus = word(`i${INDOOR.COMM_STATUS}`);
      const commError = commStatus !== undefined && (commStatus & 0b1000) !== 0;
      return {
        commStatus,
        commError,
        ready: commStatus !== undefined && isReady(commStatus) && !commError,
      };
    };
    let current = status();
    const isEhs = unitFamily(word(`i${INDOOR.UNIT_TYPE}`)) === 'ehs';
    if (
      current.ready &&
      isEhs &&
      (this.mapping.outdoor === undefined || !this.wasReady || (await this.mappingLost()))
    ) {
      // Never mapped, or the module restarted (new tracking, or the mapping
      // read back is gone): map. Never written to a unit that is not an EHS.
      await this.writeMapping();
      mappingWritten = true;
      results = await this.readAll();
      current = status();
    }
    const { commStatus, commError, ready } = current;
    this.wasReady = ready;

    const settled = this.now() - this.mapping.at >= MAPPING_SETTLE_MS;
    const indoor = [];
    for (let offset = 0; offset < INDOOR_READ_COUNT; offset += 1) {
      indoor[offset] = word(`i${offset}`);
    }
    return {
      module: {
        status: word(`m${MODULE.STATUS}`),
        outdoorError: word(`m${MODULE.OUTDOOR_ERROR}`),
        defrost: word(`m${MODULE.DEFROST}`),
        compressorHz: word(`m${MODULE.COMPRESSOR_HZ}`),
        outdoorTemp: word(`m${MODULE.OUTDOOR_TEMP}`),
      },
      indoor: ready ? indoor : [],
      commStatus,
      commError,
      unitType: word(`i${INDOOR.UNIT_TYPE}`),
      ready,
      mappedOutdoor: ready && this.mapping.outdoor === true && settled,
      mappedIndoor: ready && this.mapping.indoor === true && settled,
      mappingWritten,
    };
  }

  async readAll() {
    const module = await this.reader.readPoints(this.connection, this.unitId, this.points.module);
    const indoor = await this.reader.readPoints(this.connection, this.unitId, this.points.indoor, {
      maxGap: 8,
    });
    return new Map([...module, ...indoor]);
  }

  /** Read one indoor register (offset from the indoor block). */
  async readIndoor(offset) {
    const [value] = await this.connection.read(this.unitId, 'holding', this.base + offset, 1);
    return value;
  }

  /**
   * Write indoor registers (one FC 6 each, in order: mode before power) and
   * wait until the heat pump reports every value. Never written twice.
   * @param {Array<{ offset: number, word: number, tolerance?: number, before?: number }>} writes
   *   `tolerance`: how far the value read back may be (a unit that rounds its
   *   setpoints); with a tolerance, the value must also differ from `before`,
   *   the value read before writing (an ignored command is never confirmed)
   * @param {object} [options]
   * @param {number} [options.deadline] clock time after which it stops reading back
   * @returns {Promise<boolean>} true once all read back, false if not confirmed in time
   */
  async writeIndoor(writes, { deadline = this.now() + SCENE_CONFIRM_MS } = {}) {
    for (const { offset, word } of writes) {
      await this.connection.writeRegisters(this.unitId, this.base + offset, [word]);
    }
    do {
      await this.sleep(CONFIRM_INTERVAL_MS);
      let confirmed = true;
      for (const { offset, word, tolerance = 0, before } of writes) {
        const value = await this.readIndoor(offset);
        const close = value !== undefined && Math.abs(value - word) <= tolerance;
        if (!close || (value !== word && value === before)) {
          confirmed = false;
          break;
        }
      }
      if (confirmed) {
        return true;
      }
    } while (this.now() + CONFIRM_INTERVAL_MS <= deadline);
    return false;
  }

  close() {
    this.pool.closeAll();
  }
}
