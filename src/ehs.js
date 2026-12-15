// -----------------------------------------------------------------------------
// The MIM-B19N module behind its RS-485 to TCP gateway: reads, the mapping of
// the additional registers, and the writes confirmed by reading back.
//
// - Mapping (table 3 of the manual): the NASA message numbers are written at
//   6000 (outdoor) and 7000 (indoor), all at once with FC 16, so that the
//   outdoor temperature, the compressor, zone 2, the heaters and the 3-way
//   valve show in the registers. The module forgets them when it restarts:
//   they are written again on every new TCP connection and whenever the
//   indoor unit becomes ready again (the module just finished its tracking).
//   A mapped register holds 0 until the module received the value from the
//   heat pump: its values are ignored for MAPPING_SETTLE_MS after a mapping.
// - Writes: a holding register written is a command sent to the heat pump,
//   and the register only changes once the heat pump reports the new value.
//   So a write is followed by reads of the same register, once a second, up
//   to CONFIRM_TIMEOUT_MS; a value never confirmed is reported, never sent
//   again (no write loop).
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
} from './registers.js';

export const MAPPING_SETTLE_MS = 20_000;
export const CONFIRM_TIMEOUT_MS = 15_000;
export const CONFIRM_INTERVAL_MS = 1000;

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The points read in every cycle: the module's (address 3, the write-only
 * buzzer, is skipped, never spanned) and the indoor unit's, read as one block
 * (every address of the block is defined by the manual).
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
    return this.mapping;
  }

  /**
   * Read everything once.
   * @returns {Promise<{ module, indoor: number[], ready: boolean, commStatus, unitType,
   *   mappedOutdoor: boolean, mappedIndoor: boolean, mappingWritten: boolean }>}
   * @throws when the gateway or the module does not answer
   */
  async readSnapshot() {
    let mappingWritten = false;
    if (!this.connection.isOpen) {
      // A new TCP connection: the gateway or the module may have restarted.
      this.invalidateMapping();
    }
    if (this.mapping.outdoor === undefined) {
      await this.writeMapping();
      mappingWritten = true;
    }
    let results = await this.readAll();
    const word = (id) => {
      const value = results.get(id);
      return Array.isArray(value) ? value[0] : undefined;
    };
    let commStatus = word(`i${INDOOR.COMM_STATUS}`);
    let ready = commStatus !== undefined && isReady(commStatus);
    if (ready && !this.wasReady && !mappingWritten) {
      // The module just finished its tracking (it restarted): map again.
      await this.writeMapping();
      mappingWritten = true;
      results = await this.readAll();
      commStatus = word(`i${INDOOR.COMM_STATUS}`);
      ready = commStatus !== undefined && isReady(commStatus);
    }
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
   * Write one indoor register and wait until the heat pump reports the value.
   * @param {number} offset from the indoor block
   * @param {number} word
   * @returns {Promise<boolean>} true once read back, false if never confirmed
   */
  async writeIndoor(offset, word, { timeoutMs = CONFIRM_TIMEOUT_MS } = {}) {
    await this.connection.writeRegisters(this.unitId, this.base + offset, [word]);
    const attempts = Math.max(1, Math.ceil(timeoutMs / CONFIRM_INTERVAL_MS));
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      await this.sleep(CONFIRM_INTERVAL_MS);
      if ((await this.readIndoor(offset)) === word) {
        return true;
      }
    }
    return false;
  }

  close() {
    this.pool.closeAll();
  }
}
