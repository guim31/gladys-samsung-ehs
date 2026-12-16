// -----------------------------------------------------------------------------
// The register table of the MIM-B19N manual: decoding, encoding, addresses.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  INDOOR,
  INDOOR_MESSAGES,
  OUTDOOR_MESSAGES,
  decodeTemperature,
  encodeTemperature,
  errorCode,
  indoorBase,
  isReady,
  unitFamily,
} from '../src/registers.js';

test('the addresses of the manual (PDU address = register No. - 1)', () => {
  assert.equal(indoorBase(0), 50);
  assert.equal(indoorBase(47), 2400);
  // Register No. (50 + IU*50) + 3 "Air conditioner on/off" -> PDU 52 for unit 0.
  assert.equal(indoorBase(0) + INDOOR.POWER, 52);
  assert.equal(indoorBase(0) + INDOOR.WATER_OUT_SETPOINT, 68);
  assert.equal(indoorBase(0) + INDOOR.DHW_SETPOINT, 74);
  assert.equal(indoorBase(0) + INDOOR.DHW_TEMP, 75);
  assert.equal(indoorBase(0) + INDOOR.AWAY, 79);
  // Table 3: the indoor mapping starts at register No. 33 of the block (PDU 82).
  assert.equal(indoorBase(0) + INDOOR.ZONE2_POWER, 82);
  assert.equal(indoorBase(0) + INDOOR.WATER_FLOW, 87);
  assert.equal(indoorBase(0) + INDOOR.VALVE, 89);
  assert.deepEqual(OUTDOOR_MESSAGES, [0x8238, 0x8204]);
  assert.deepEqual(
    INDOOR_MESSAGES,
    [0x411e, 0x42d7, 0x42d6, 0x4087, 0x406c, 0x42e9, 0x42f1, 0x4067],
  );
});

test('temperatures: x10, signed, out of the documented range ignored', () => {
  assert.equal(decodeTemperature(215), 21.5);
  assert.equal(decodeTemperature(0), 0);
  assert.equal(decodeTemperature(0xffff - 49), -5); // -50 -> -5.0 °C
  assert.equal(decodeTemperature(0xffff - 409), -41);
  assert.equal(decodeTemperature(1000), 100);
  assert.equal(decodeTemperature(0xffff - 410), undefined); // -41.1 °C
  assert.equal(decodeTemperature(1001), undefined);
  assert.equal(decodeTemperature(0x8000), undefined);
  assert.equal(decodeTemperature(undefined), undefined);
  assert.equal(encodeTemperature(21.5), 215);
  assert.equal(encodeTemperature(-5), 0xffce);
  assert.equal(decodeTemperature(encodeTemperature(-12.3)), -12.3);
});

test('readiness, unit family, error codes', () => {
  assert.equal(isReady(0b0111), true);
  assert.equal(isReady(0b1111), true);
  assert.equal(isReady(0b0011), false);
  assert.equal(isReady(0), false);
  assert.equal(unitFamily(0x0073), 'ehs');
  assert.equal(unitFamily(0x0075), 'ehs');
  assert.equal(unitFamily(0x1278), 'ht');
  assert.equal(unitFamily(0x006e), 'he');
  assert.equal(unitFamily(0x0a00), 'other');
  assert.equal(unitFamily(0xffff), 'unknown');
  assert.equal(errorCode(0), undefined);
  assert.equal(errorCode(101), 'E101');
  assert.equal(errorCode(911), 'E911');
  assert.equal(errorCode(1000), undefined);
});
