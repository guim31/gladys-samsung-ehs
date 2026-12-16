// -----------------------------------------------------------------------------
// The two Gladys devices of one heat pump, and the states read from the
// module (pure functions, no I/O).
//
// - The heat pump: mode (off, heating, cooling, auto: on/off and mode
//   registers together), room setpoints of zone 1 (and zone 2), the
//   temperatures, compressor, defrost, backup heater, faults, quiet and away
//   modes. The flow (water-out) setpoints are shown, never controllable from
//   a device feature: too high a flow temperature damages an underfloor
//   heating, so they only change through the bounded scene action.
// - The hot water: on/off, mode, setpoint, temperature, heating, forced
//   heating, the tank's immersion heater.
//
// Gladys codes (core server/utils/constants.js, published in 5.2.0):
// THERMOSTAT_MODE off 0, heating 1, cooling 2, auto 3; WATER_HEATER_MODE
// auto 1, eco 2, boost 3. Samsung's hot water "Standard" is mapped to auto
// and "Power" to boost; "Force" (a one-off forced heating) is the boost
// feature.
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES as C,
  DEVICE_FEATURE_TYPES as T,
  DEVICE_FEATURE_UNITS as U,
} from '@gladysassistant/integration-sdk';
import { pick } from './i18n.js';
import {
  BOUNDS,
  DHW_MODE,
  INDOOR,
  SAMSUNG_MODE,
  decodeRoomTemperature,
  decodeTemperature,
  errorCode,
  toSigned,
} from './registers.js';
import { DEVICE_NAMES, NAMES, VALUES } from './texts.js';

export const THERMOSTAT_MODE = { OFF: 0, HEATING: 1, COOLING: 2, AUTO: 3 };
export const WATER_HEATER_MODE = { AUTO: 1, ECO: 2, BOOST: 3 };

/** Samsung hot water mode -> Gladys water heater mode (Force is the boost feature). */
export const DHW_TO_GLADYS = {
  [DHW_MODE.ECO]: WATER_HEATER_MODE.ECO,
  [DHW_MODE.STANDARD]: WATER_HEATER_MODE.AUTO,
  [DHW_MODE.POWER]: WATER_HEATER_MODE.BOOST,
};
export const GLADYS_TO_DHW = Object.fromEntries(
  Object.entries(DHW_TO_GLADYS).map(([samsung, gladys]) => [gladys, Number(samsung)]),
);

export const DEVICE_TYPES = { HEAT_PUMP: 'heat-pump', HOT_WATER: 'hot-water' };

const temperature = (key, extra = {}) => ({
  key,
  category: C.TEMPERATURE_SENSOR,
  type: T.SENSOR.DECIMAL,
  unit: U.CELSIUS,
  min: -41,
  max: 100,
  ...extra,
});
const binarySensor = (key) => ({ key, category: C.INPUT, type: T.SENSOR.BINARY, min: 0, max: 1 });
const switchFeature = (key) => ({
  key,
  category: C.SWITCH,
  type: T.SWITCH.BINARY,
  min: 0,
  max: 1,
  writable: true,
});

/** The features of the heat pump device, in display order. */
export function heatPumpFeatures({ zone2 }) {
  return [
    {
      key: 'mode',
      category: C.THERMOSTAT,
      type: T.THERMOSTAT.MODE,
      min: 0,
      max: 3,
      writable: true,
    },
    {
      key: 'room_setpoint',
      category: C.THERMOSTAT,
      type: T.THERMOSTAT.TARGET_TEMPERATURE,
      unit: U.CELSIUS,
      min: BOUNDS.roomHeat.min,
      max: BOUNDS.roomHeat.max,
      writable: true,
    },
    temperature('water_setpoint', { min: BOUNDS.waterCool.min, max: BOUNDS.waterHeat.max }),
    temperature('room_temperature'),
    temperature('outdoor_temperature'),
    temperature('flow_temperature'),
    temperature('return_temperature'),
    binarySensor('compressor'),
    binarySensor('defrost'),
    binarySensor('backup_heater'),
    binarySensor('fault'),
    { key: 'fault_code', category: C.TEXT, type: T.TEXT.TEXT, min: 0, max: 0 },
    switchFeature('quiet'),
    switchFeature('away'),
    ...(zone2
      ? [
          switchFeature('zone2_power'),
          {
            key: 'zone2_room_setpoint',
            category: C.THERMOSTAT,
            type: T.THERMOSTAT.TARGET_TEMPERATURE,
            unit: U.CELSIUS,
            min: BOUNDS.roomHeat.min,
            max: BOUNDS.roomHeat.max,
            writable: true,
          },
          temperature('zone2_water_setpoint', {
            min: BOUNDS.waterCool.min,
            max: BOUNDS.waterHeat.max,
          }),
        ]
      : []),
  ];
}

/** The features of the hot water device. */
export function hotWaterFeatures() {
  return [
    {
      key: 'dhw_power',
      category: C.WATER_HEATER,
      type: T.WATER_HEATER.BINARY,
      min: 0,
      max: 1,
      writable: true,
    },
    {
      key: 'dhw_mode',
      category: C.WATER_HEATER,
      type: T.WATER_HEATER.MODE,
      min: 0,
      max: 6,
      writable: true,
      supported_options: [WATER_HEATER_MODE.ECO, WATER_HEATER_MODE.AUTO, WATER_HEATER_MODE.BOOST],
    },
    {
      key: 'dhw_setpoint',
      category: C.WATER_HEATER,
      type: T.WATER_HEATER.TARGET_TEMPERATURE,
      unit: U.CELSIUS,
      min: BOUNDS.dhw.min,
      max: BOUNDS.dhw.max,
      writable: true,
    },
    temperature('dhw_temperature'),
    { key: 'dhw_heating', category: C.WATER_HEATER, type: T.WATER_HEATER.HEATING, min: 0, max: 1 },
    {
      key: 'dhw_force',
      category: C.WATER_HEATER,
      type: T.WATER_HEATER.BOOST,
      min: 0,
      max: 1,
      writable: true,
    },
    binarySensor('booster_heater'),
  ];
}

/** The ids of the two devices of one heat pump. */
export function deviceIds(gladys, config) {
  const platformId = `u${config.unit_id}-iu${config.indoor_unit}`;
  return {
    heatPump: gladys.externalIds(DEVICE_TYPES.HEAT_PUMP, platformId),
    hotWater: gladys.externalIds(DEVICE_TYPES.HOT_WATER, platformId),
  };
}

function toGladysFeature(ids, definition, { language, allowControl }) {
  const feature = {
    name: NAMES[language][definition.key],
    external_id: ids.feature(definition.key),
    category: definition.category,
    type: definition.type,
    min: definition.min,
    max: definition.max,
    read_only: !(definition.writable && allowControl),
    has_feedback: true,
    keep_history: definition.category !== C.TEXT,
  };
  if (definition.unit) {
    feature.unit = definition.unit;
  }
  if (definition.supported_options) {
    feature.supported_options = definition.supported_options;
  }
  return feature;
}

/**
 * The devices to publish in the Discovery tab.
 * @param {object} gladys for the external ids
 * @param {object} config normalized
 */
export function buildDevices(gladys, config) {
  const ids = deviceIds(gladys, config);
  const options = { language: config.language, allowControl: config.allow_control };
  const device = (deviceIdsOf, name, features) => ({
    name: pick(name, config.language),
    external_id: deviceIdsOf.device,
    model: 'Samsung EHS (MIM-B19N)',
    should_poll: false,
    features: features.map((definition) => toGladysFeature(deviceIdsOf, definition, options)),
  });
  return [
    device(ids.heatPump, DEVICE_NAMES.heatPump, heatPumpFeatures(config)),
    device(ids.hotWater, DEVICE_NAMES.hotWater, hotWaterFeatures()),
  ];
}

/** Gladys thermostat mode from the on/off and mode registers (undefined: dry, fan...). */
export function thermostatMode(power, mode) {
  if (power === 0) {
    return THERMOSTAT_MODE.OFF;
  }
  if (power !== 1) {
    return undefined;
  }
  return {
    [SAMSUNG_MODE.HEAT]: THERMOSTAT_MODE.HEATING,
    [SAMSUNG_MODE.COOL]: THERMOSTAT_MODE.COOLING,
    [SAMSUNG_MODE.AUTO]: THERMOSTAT_MODE.AUTO,
  }[mode];
}

const binary = (word) => (word === 0 || word === 1 ? word : undefined);

/**
 * What a read gives, by feature key: numbers, or { text } for text features.
 * A value the module does not give (out of range, register not mapped) is
 * left out: nothing is published for it.
 * @param {object} snapshot src/ehs.js readSnapshot()
 * @param {object} config normalized
 */
export function readingsOf(snapshot, config) {
  const { module, indoor, mappedOutdoor, mappedIndoor } = snapshot;
  const at = (offset) => indoor[offset];
  const values = {};
  const set = (key, value) => {
    if (value !== undefined && value !== null) {
      values[key] = value;
    }
  };

  set('mode', thermostatMode(at(INDOOR.POWER), at(INDOOR.MODE)));
  set('room_setpoint', decodeRoomTemperature(at(INDOOR.ROOM_SETPOINT)));
  set('water_setpoint', decodeTemperature(at(INDOOR.WATER_OUT_SETPOINT)));
  set('room_temperature', decodeRoomTemperature(at(INDOOR.ROOM_TEMP)));
  set('flow_temperature', decodeTemperature(at(INDOOR.WATER_OUT_TEMP)));
  set('return_temperature', decodeTemperature(at(INDOOR.WATER_IN_TEMP)));
  if (module.defrost !== undefined) {
    set('defrost', module.defrost === 0 || module.defrost === 0xff ? 0 : 1);
  }
  set('quiet', binary(at(INDOOR.QUIET)));
  set('away', binary(at(INDOOR.AWAY)));

  const faults = faultsOf(snapshot);
  if (faults) {
    set('fault', faults.length > 0 ? 1 : 0);
    set('fault_code', {
      text:
        faults.length > 0
          ? faults.map((f) => f.code).join(', ')
          : pick(VALUES.noFault, config.language),
    });
  }

  if (mappedOutdoor) {
    set('outdoor_temperature', decodeTemperature(module.outdoorTemp));
    if (module.compressorHz !== undefined) {
      set('compressor', module.compressorHz > 0 ? 1 : 0);
    }
  }

  // Hot water.
  set('dhw_power', binary(at(INDOOR.DHW_POWER)));
  const dhwMode = at(INDOOR.DHW_MODE);
  set('dhw_mode', DHW_TO_GLADYS[dhwMode]);
  if (dhwMode !== undefined && dhwMode <= DHW_MODE.FORCE) {
    set('dhw_force', dhwMode === DHW_MODE.FORCE ? 1 : 0);
  }
  set('dhw_setpoint', decodeTemperature(at(INDOOR.DHW_SETPOINT)));
  set('dhw_temperature', decodeTemperature(at(INDOOR.DHW_TEMP)));

  if (mappedIndoor) {
    set(
      'backup_heater',
      at(INDOOR.BACKUP_HEATER) === undefined ? undefined : at(INDOOR.BACKUP_HEATER) > 0 ? 1 : 0,
    );
    set('booster_heater', binary(at(INDOOR.BOOSTER_HEATER)));
    const valve = at(INDOOR.VALVE);
    const booster = at(INDOOR.BOOSTER_HEATER);
    if (valve === 0 || valve === 1) {
      const compressorOn = mappedOutdoor && module.compressorHz > 0;
      set('dhw_heating', valve === 1 && (compressorOn || booster === 1) ? 1 : 0);
    }
    if (config.zone2) {
      set('zone2_power', binary(at(INDOOR.ZONE2_POWER)));
      set('zone2_room_setpoint', decodeRoomTemperature(at(INDOOR.ZONE2_ROOM_SETPOINT)));
      set('zone2_water_setpoint', decodeTemperature(at(INDOOR.ZONE2_WATER_SETPOINT)));
    }
  }
  return values;
}

/**
 * The faults the module reports: indoor unit, then outdoor unit.
 * @returns {Array<{ source: 'indoor'|'outdoor', code: string }> | undefined} undefined when unknown
 */
export function faultsOf({ module, indoor }) {
  const indoorWord = indoor[INDOOR.INDOOR_ERROR];
  if (indoorWord === undefined && module.outdoorError === undefined) {
    return undefined;
  }
  const faults = [];
  const indoorCode = errorCode(indoorWord);
  if (indoorCode) {
    faults.push({ source: 'indoor', code: indoorCode });
  }
  const outdoorCode = errorCode(module.outdoorError);
  if (outdoorCode && outdoorCode !== indoorCode) {
    faults.push({ source: 'outdoor', code: outdoorCode });
  }
  return faults;
}

/** Extra values of the widget: compressor frequency, water flow, 3-way valve. */
export function extrasOf({ module, indoor, mappedOutdoor, mappedIndoor }) {
  return {
    compressorHz: mappedOutdoor ? module.compressorHz : undefined,
    waterFlow:
      mappedIndoor && indoor[INDOOR.WATER_FLOW] !== undefined
        ? toSigned(indoor[INDOOR.WATER_FLOW]) / 10
        : undefined,
    valve: mappedIndoor ? indoor[INDOOR.VALVE] : undefined,
  };
}
