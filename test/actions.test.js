// -----------------------------------------------------------------------------
// The "Test the connection" action and the "Set the flow setpoint" scene
// action: green for a real success, red (an error) for any failure, with the
// message in the four languages.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closedPort } from './helpers/fakeModbus.js';
import { createWorld } from './helpers/world.js';
import { INDOOR } from '../src/registers.js';

const setpoint = (world, fields) =>
  world.fake.sceneAction('set_water_setpoint', {
    device: world.heatPump().external_id,
    zone: '1',
    ...fields,
  });

test('test_connection: success with the unit family', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  const ack = await world.fake.action('test_connection', {});
  assert.equal(ack.success, true);
  assert.match(ack.data.message.fr, /Samsung EHS, prête/);
  assert.deepEqual(Object.keys(ack.data.message).sort(), ['de', 'en', 'es', 'fr']);
});

test('test_connection: a failure when nothing answers, or not a hydro unit', async (t) => {
  const down = await createWorld({
    server: false,
    config: { host: '127.0.0.1', port: await closedPort() },
  });
  t.after(() => down.stop());
  const ack = await down.fake.action('test_connection', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /ne répond pas/);

  const ac = await createWorld({ mim: { indoor: { 1: 0x0a00 } } });
  t.after(() => ac.stop());
  const other = await ac.fake.action('test_connection', {});
  assert.equal(other.success, false);
  assert.match(other.error.fr, /pas un module hydraulique/);

  const none = await createWorld({ server: false });
  t.after(() => none.stop());
  const empty = await none.fake.action('test_connection', {});
  assert.equal(empty.success, false);
  assert.ok(empty.error.de);
});

test('set_water_setpoint: written within the bounds, the value as output', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  const ack = await setpoint(world, { temperature: 40 });
  assert.equal(ack.success, true);
  assert.deepEqual(ack.data, { outputs: { temperature: 40 } });
  assert.equal(world.mim.state.indoor[INDOOR.WATER_OUT_SETPOINT], 400);
  assert.equal(world.state('water_setpoint'), 40);
});

test('set_water_setpoint: above the maximum of the settings, refused', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  const ack = await setpoint(world, { temperature: 50 });
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /15 à 45 °C/);
  assert.deepEqual(world.mim.state.commands, []);
  assert.equal((await setpoint(world, { temperature: 14 })).success, false);

  const radiators = await createWorld({ config: { max_water_setpoint: 60 } });
  t.after(() => radiators.stop());
  assert.equal((await setpoint(radiators, { temperature: 55 })).success, true);
  assert.equal((await setpoint(radiators, { temperature: 61 })).success, false);
});

test('set_water_setpoint: cooling bounds, zone 2, foreign device, control off', async (t) => {
  const world = await createWorld({ mim: { indoor: { 3: 1 } } });
  t.after(() => world.stop());
  assert.equal((await setpoint(world, { temperature: 30 })).success, false);
  assert.equal((await setpoint(world, { temperature: 18 })).success, true);

  const zone2Off = await setpoint(world, { zone: '2', temperature: 20 });
  assert.equal(zone2Off.success, false);
  assert.match(zone2Off.error.fr, /zone 2/);

  const foreign = await world.fake.sceneAction('set_water_setpoint', {
    device: 'ext:other:device',
    zone: '1',
    temperature: 20,
  });
  assert.equal(foreign.success, false);

  const zoned = await createWorld({ config: { zone2: true } });
  t.after(() => zoned.stop());
  assert.equal((await setpoint(zoned, { zone: '2', temperature: 33 })).success, true);
  assert.equal(zoned.mim.state.nasa[0x42d7], 330);

  const readOnly = await createWorld({ config: { allow_control: false } });
  t.after(() => readOnly.stop());
  const refused = await setpoint(readOnly, { temperature: 35 });
  assert.equal(refused.success, false);
  assert.match(refused.error.fr, /lecture seule/);
});

test('set_water_setpoint: no colder than 18 °C in auto, zone 1 when left empty', async (t) => {
  const world = await createWorld({ mim: { indoor: { [INDOOR.MODE]: 0 } } });
  t.after(() => world.stop());
  const cold = await setpoint(world, { temperature: 15 });
  assert.equal(cold.success, false);
  assert.match(cold.error.fr, /18/);
  const empty = await world.fake.sceneAction('set_water_setpoint', {
    device: world.heatPump().external_id,
    temperature: 30,
  });
  assert.equal(empty.success, true);
  assert.equal(world.mim.state.indoor[INDOOR.WATER_OUT_SETPOINT], 300);
});
