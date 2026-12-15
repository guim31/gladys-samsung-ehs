// -----------------------------------------------------------------------------
// The configuration: DEFAULT_CONFIG mirrors the manifest defaults
// (test/manifest.test.js checks both stay in sync), normalizeConfig turns what
// Gladys sends (numbers may come as strings, fields may be missing) into
// values the code can trust, and lists what is wrong.
// -----------------------------------------------------------------------------

import { DEFAULT_LANGUAGE, LANGUAGES } from './i18n.js';
import { FRAMINGS } from './modbus/connection.js';

export const DEFAULT_CONFIG = {
  host: '',
  port: 502,
  framing: 'tcp',
  unit_id: 1,
  indoor_unit: 0,
  zone2: false,
  poll_interval: 30,
  allow_control: true,
  max_water_setpoint: 45,
  language: DEFAULT_LANGUAGE,
};

export const LIMITS = {
  port: { min: 1, max: 65535 },
  unit_id: { min: 1, max: 247 },
  indoor_unit: { min: 0, max: 47 },
  poll_interval: { min: 10, max: 600 },
  max_water_setpoint: { min: 25, max: 65 },
};

function integer(value, fallback, { min, max }) {
  const number = typeof value === 'string' ? Number(value.trim()) : value;
  if (typeof number !== 'number' || !Number.isFinite(number)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.round(number)));
}

function boolean(value, fallback) {
  if (typeof value === 'boolean') {
    return value;
  }
  if (value === 'true' || value === 1 || value === '1') {
    return true;
  }
  if (value === 'false' || value === 0 || value === '0') {
    return false;
  }
  return fallback;
}

/**
 * @param {object} [raw] the configuration Gladys sends
 * @returns {object} every key of DEFAULT_CONFIG, valid
 */
export function normalizeConfig(raw = {}) {
  const config = { ...DEFAULT_CONFIG };
  const source = raw ?? {};
  config.host = typeof source.host === 'string' ? source.host.trim() : '';
  for (const key of Object.keys(LIMITS)) {
    config[key] = integer(source[key], DEFAULT_CONFIG[key], LIMITS[key]);
  }
  config.framing = FRAMINGS.includes(source.framing) ? source.framing : DEFAULT_CONFIG.framing;
  config.zone2 = boolean(source.zone2, DEFAULT_CONFIG.zone2);
  config.allow_control = boolean(source.allow_control, DEFAULT_CONFIG.allow_control);
  config.language = LANGUAGES.includes(source.language) ? source.language : DEFAULT_LANGUAGE;
  return config;
}

/** A host Gladys can reach: an IPv4 address or a host name, no scheme, no port. */
export function isValidHost(host) {
  return (
    typeof host === 'string' &&
    host.length > 0 &&
    host.length <= 253 &&
    /^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/.test(host)
  );
}
