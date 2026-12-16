// -----------------------------------------------------------------------------
// Conformity with the Gladys core, on every device discovered from the
// simulated module (the register table of the manual, values of a Samsung EHS
// Mono in heating), in every language, zone 2 on and off, control on and off.
//
// The table (test/fixtures/gladys-feature-table.json) is extracted from the
// core code: a category/type couple missing there shows as "undefined" or
// without icon in Gladys, a poll frequency outside its list is a 400 on
// discovery, a feature without min/max is a 422 on "Add to Gladys".
// Do not loosen this test to make it pass: fix the integration.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createWorld } from './helpers/world.js';

const table = JSON.parse(
  await readFile(new URL('./fixtures/gladys-feature-table.json', import.meta.url), 'utf8'),
);

const scenarios = [];
for (const language of ['en', 'fr', 'de', 'es']) {
  for (const zone2 of [false, true]) {
    for (const allowControl of [false, true]) {
      scenarios.push({ language, zone2, allowControl });
    }
  }
}

for (const { language, zone2, allowControl } of scenarios) {
  test(`every discovered device follows the Gladys rules (${language}, zone 2 ${zone2 ? 'on' : 'off'}, control ${allowControl ? 'on' : 'off'})`, async () => {
    const world = await createWorld({
      config: { language, zone2, allow_control: allowControl },
    });
    try {
      const devices = world.fake.discoveredDevices;
      assert.equal(devices.length, 2, 'the heat pump and its hot water');
      const deviceIds = new Set();

      for (const device of devices) {
        const where = device.name;
        assert.ok(!deviceIds.has(device.external_id), `${where}: duplicate device external_id`);
        deviceIds.add(device.external_id);

        // should_poll: true if and only if poll_frequency is provided, in ms.
        if (device.poll_frequency === undefined) {
          assert.notEqual(device.should_poll, true, `${where}: should_poll without poll_frequency`);
        } else {
          assert.equal(device.should_poll, true, `${where}: poll_frequency without should_poll`);
          assert.ok(
            table.poll_frequencies_ms.includes(device.poll_frequency),
            `${where}: poll_frequency ${device.poll_frequency} is not one of ${table.poll_frequencies_ms}`,
          );
        }

        assert.ok(device.features.length > 0, `${where}: no feature`);
        const externalIds = new Set();
        const names = new Set();
        for (const feature of device.features) {
          const at = `${where} / ${feature.name}`;
          const pair = table.pairs[`${feature.category}/${feature.type}`];
          assert.ok(
            pair,
            `${at}: ${feature.category}/${feature.type} is not a couple Gladys knows`,
          );
          assert.ok(
            pair.label_en && pair.label_fr && pair.icon,
            `${at}: couple without label or icon`,
          );

          assert.equal(typeof feature.min, 'number', `${at}: min must be a number`);
          assert.equal(typeof feature.max, 'number', `${at}: max must be a number`);
          assert.ok(
            Number.isFinite(feature.min) && Number.isFinite(feature.max),
            `${at}: finite min/max`,
          );
          assert.ok(feature.min <= feature.max, `${at}: min > max`);
          assert.equal(typeof feature.read_only, 'boolean', `${at}: read_only must be a boolean`);
          assert.equal(
            typeof feature.has_feedback,
            'boolean',
            `${at}: has_feedback must be a boolean`,
          );
          if (feature.unit !== undefined) {
            assert.ok(table.units.includes(feature.unit), `${at}: unknown unit ${feature.unit}`);
          }

          assert.ok(!externalIds.has(feature.external_id), `${at}: duplicate external_id`);
          externalIds.add(feature.external_id);
          assert.ok(feature.external_id.startsWith(`${device.external_id}:`), `${at}: foreign id`);
          assert.ok(!names.has(feature.name), `${at}: duplicate feature name on the device`);
          names.add(feature.name);
          assert.ok(feature.name.length <= 40, `${at}: name longer than 40 characters`);
          if (!allowControl) {
            assert.equal(feature.read_only, true, `${at}: control is off`);
          }
        }
      }
      // Every state published is a number (or a non-empty text) within the feature's range.
      for (const state of world.fake.states) {
        const feature = devices
          .flatMap((device) => device.features)
          .find((candidate) => candidate.external_id === state.device_feature_external_id);
        assert.ok(feature, state.device_feature_external_id);
        if (feature.type === 'text') {
          assert.ok(state.text?.length > 0);
        } else {
          assert.ok(
            state.state >= feature.min && state.state <= feature.max,
            `${feature.name}: ${state.state}`,
          );
        }
      }
    } finally {
      await world.stop();
    }
  });
}

test('the flow setpoints are never a controllable feature (underfloor heating safety)', async () => {
  const world = await createWorld({ config: { zone2: true } });
  try {
    const writable = world.fake.discoveredDevices
      .flatMap((device) => device.features)
      .filter((feature) => !feature.read_only)
      .map((feature) => feature.external_id.split(':').pop());
    assert.deepEqual(writable.sort(), [
      'away',
      'dhw_force',
      'dhw_mode',
      'dhw_power',
      'dhw_setpoint',
      'mode',
      'quiet',
      'room_setpoint',
      'zone2_power',
      'zone2_room_setpoint',
    ]);
  } finally {
    await world.stop();
  }
});
