// -----------------------------------------------------------------------------
// The registers of the Samsung MIM-B19N Modbus interface module, for a Samsung
// EHS heat pump (Mono, Split, ClimateHub), after the module's installation
// manual (DB68-07538A, "Modbus Register Table" and "Adding New Modbus
// Register", table 3).
//
// Addresses are Modbus PDU addresses (the "register No." of the manual minus
// one). The module serves:
//   - 0 to 3: the module and the outdoor unit (status, error, defrost);
//   - 4 and up: outdoor values the master chooses, by writing their NASA
//     message numbers from address 6000 (FC 16, all at once): the first one
//     shows at 4, the second at 5...
//   - one block of 50 registers per indoor unit, from 50 + 50 x index: its
//     communication status, on/off, mode, setpoints and temperatures; from
//     offset 32, indoor values the master chooses the same way, from address
//     7000.
// The module writes nothing back by itself: a value written to a control
// register is sent to the heat pump, and the register only shows the new
// value once the heat pump reports it.
// -----------------------------------------------------------------------------

/** Outdoor messages mapped from address 6000, in this order (manual, table 3). */
export const OUTDOOR_MAP_ADDRESS = 6000;
export const OUTDOOR_MESSAGES = [
  0x8238, // -> 4: compressor frequency, Hz
  0x8204, // -> 5: outdoor air temperature, x10 °C
];

/** Indoor messages mapped from address 7000, in this order (manual, table 3). */
export const INDOOR_MAP_ADDRESS = 7000;
export const INDOOR_MESSAGES = [
  0x411e, // +32: zone 2 on/off
  0x42d7, // +33: zone 2 water-out setpoint, x10 °C
  0x42d6, // +34: zone 2 room setpoint, x10 °C
  0x4087, // +35: booster heater (tank immersion heater) on/off
  0x406c, // +36: backup heater: 0 off, 1 step 1, 2 step 2
  0x42e9, // +37: water flow, x10 L/min
  0x42f1, // +38: compressor frequency ratio (FR control)
  0x4067, // +39: 3-way valve: 0 space heating, 1 tank
];

/** Module and outdoor unit registers (absolute addresses). */
export const MODULE = {
  STATUS: 0, // b0 address error, b1 R1/R2 communication error, b2 tracking error
  OUTDOOR_ERROR: 1, // 0 none, 100..999 error code
  DEFROST: 2, // 0 or 0xFF: off, other: on
  COMPRESSOR_HZ: 4, // mapped 0x8238
  OUTDOOR_TEMP: 5, // mapped 0x8204
};

/** Indoor unit registers, as offsets from its block start (50 + 50 x index). */
export const INDOOR = {
  COMM_STATUS: 0, // b0 exists, b1 type OK, b2 ready, b3 communication error
  UNIT_TYPE: 1, // lower byte: 115..117 EHS, 120 HT, 110 HE
  POWER: 2, // 0 off, 1 on (space heating / cooling of zone 1)
  MODE: 3, // 0 auto, 1 cool, 2 dry, 3 fan, 4 heat
  ROOM_SETPOINT: 8, // x10 °C
  ROOM_TEMP: 9, // x10 °C
  INDOOR_ERROR: 13, // 0 none, 100..999 error code
  WATER_IN_TEMP: 15, // return, x10 °C
  WATER_OUT_TEMP: 16, // flow, x10 °C
  WATER_OUT_SETPOINT: 18, // x10 °C
  DHW_POWER: 22, // 0 off, 1 on
  DHW_MODE: 23, // 0 eco, 1 standard, 2 power, 3 force
  DHW_SETPOINT: 24, // x10 °C
  DHW_TEMP: 25, // x10 °C
  QUIET: 28, // 0 off, 1 on
  AWAY: 29, // 0 off, 1 on
  ZONE2_POWER: 32, // mapped 0x411E
  ZONE2_WATER_SETPOINT: 33, // mapped 0x42D7
  ZONE2_ROOM_SETPOINT: 34, // mapped 0x42D6
  BOOSTER_HEATER: 35, // mapped 0x4087
  BACKUP_HEATER: 36, // mapped 0x406C
  WATER_FLOW: 37, // mapped 0x42E9
  VALVE: 39, // mapped 0x4067
};

/** Offsets that only hold a value once the indoor mapping was written. */
export const MAPPED_INDOOR = new Set([
  INDOOR.ZONE2_POWER,
  INDOOR.ZONE2_WATER_SETPOINT,
  INDOOR.ZONE2_ROOM_SETPOINT,
  INDOOR.BOOSTER_HEATER,
  INDOOR.BACKUP_HEATER,
  INDOOR.WATER_FLOW,
  INDOOR.VALVE,
]);

/** Number of registers read in the indoor block (offsets 0 to 39). */
export const INDOOR_READ_COUNT = 40;
/** Number of registers read from address 0 (0 to 5; 3 is the write-only buzzer). */
export const MODULE_READ_COUNT = 6;

export const indoorBase = (indoorUnit) => 50 + 50 * indoorUnit;

/** Samsung mode codes (register MODE). */
export const SAMSUNG_MODE = { AUTO: 0, COOL: 1, DRY: 2, FAN: 3, HEAT: 4 };
/** Samsung hot water modes (register DHW_MODE). */
export const DHW_MODE = { ECO: 0, STANDARD: 1, POWER: 2, FORCE: 3 };

/**
 * Bounds of the manual, in °C, for what the integration writes. Gladys never
 * applies a feature's min/max on a write: these are checked before writing.
 */
export const BOUNDS = {
  roomHeat: { min: 16, max: 30 },
  roomCool: { min: 18, max: 30 },
  waterHeat: { min: 15, max: 65 },
  waterCool: { min: 5, max: 25 },
  // What the scene action accepts in cooling: no colder than 18 °C, so that an
  // underfloor heating does not reach the dew point.
  waterCoolSafe: { min: 18, max: 25 },
  dhw: { min: 30, max: 70 },
};

/**
 * A room temperature or setpoint register: the manual does not give them for
 * EHS units (the column is "-"); a unit without a room sensor reads 0.
 */
export function decodeRoomTemperature(word) {
  return word === 0 ? undefined : decodeTemperature(word);
}

/** Valid range of a temperature register (manual: -41 to 100 °C). */
const TEMP_MIN_RAW = -410;
const TEMP_MAX_RAW = 1000;

/** A signed 16-bit word. */
export const toSigned = (word) => (word >= 0x8000 ? word - 0x10000 : word);

/**
 * A temperature register, in °C, or undefined when the value is out of the
 * range the module documents (no probe, not reported yet).
 */
export function decodeTemperature(word) {
  if (word === undefined) {
    return undefined;
  }
  const raw = toSigned(word);
  if (raw < TEMP_MIN_RAW || raw > TEMP_MAX_RAW) {
    return undefined;
  }
  return Math.round(raw) / 10;
}

/** °C -> register word (x10, two's complement). */
export function encodeTemperature(celsius) {
  return Math.round(celsius * 10) & 0xffff;
}

/** Whether the indoor unit is tracked and ready to be controlled (bits 0 to 2). */
export const isReady = (commStatus) => (commStatus & 0b111) === 0b111;

/** The unit family, after the lower byte of the unit type register. */
export function unitFamily(unitType) {
  if (unitType === undefined || unitType === 0xffff) {
    return 'unknown';
  }
  const code = unitType & 0xff;
  if (code >= 115 && code <= 117) {
    return 'ehs';
  }
  if (code === 120) {
    return 'ht';
  }
  if (code === 110) {
    return 'he';
  }
  return 'other';
}

/** "E101" for a Samsung error code, undefined for "no error". */
export function errorCode(word) {
  if (!word || word < 100 || word > 999) {
    return undefined;
  }
  return `E${word}`;
}
