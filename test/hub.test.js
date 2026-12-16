// -----------------------------------------------------------------------------
// The integration end to end: SDK fake Gladys + simulated MIM-B19N module over
// real TCP. Devices, states, commands and their guards, faults, statuses,
// logs, the container's own timer.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { closedPort } from './helpers/fakeModbus.js';
import { captureLogs, createWorld } from './helpers/world.js';
import { INDOOR } from '../src/registers.js';
import { WRITE_BUDGET } from '../src/hub.js';
import { STATUS } from '../src/texts.js';

test('publishes the heat pump and its hot water, then their states', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  const [heatPump, hotWater] = world.fake.discoveredDevices;
  assert.equal(heatPump.name, 'PAC Samsung EHS');
  assert.equal(hotWater.name, 'Eau chaude Samsung EHS');
  assert.equal(heatPump.external_id, 'ext:test-integration:heat-pump:u1-iu0');
  assert.equal(hotWater.external_id, 'ext:test-integration:hot-water:u1-iu0');
  assert.deepEqual(world.fake.connectionStatus, { connected: true });

  const expected = {
    mode: 1, // heating
    room_setpoint: 21,
    water_setpoint: 38,
    room_temperature: 22.7,
    outdoor_temperature: 7.5,
    flow_temperature: 35.2,
    return_temperature: 30.4,
    compressor: 1,
    defrost: 0,
    backup_heater: 0,
    fault: 0,
    fault_code: 'Aucun',
    quiet: 0,
    away: 0,
    dhw_power: 1,
    dhw_mode: 1, // standard -> auto
    dhw_setpoint: 55,
    dhw_temperature: 49.8,
    dhw_heating: 0,
    dhw_force: 0,
    booster_heater: 0,
  };
  for (const [key, value] of Object.entries(expected)) {
    assert.equal(world.state(key), value, key);
  }
});

test('hot water heating: valve toward the tank and the compressor (or the immersion heater) running', async (t) => {
  const world = await createWorld({ mim: { nasa: { 0x4067: 1 } } });
  t.after(() => world.stop());
  assert.equal(world.state('dhw_heating'), 1);
  world.mim.update({ nasa: { 0x8238: 0, 0x4087: 1 } });
  await world.cycle();
  assert.equal(world.state('dhw_heating'), 1);
  assert.equal(world.state('booster_heater'), 1);
  assert.equal(world.state('compressor'), 0);
  world.mim.update({ nasa: { 0x4087: 0 } });
  await world.cycle();
  assert.equal(world.state('dhw_heating'), 0);
});

test('only the changes are published, and nothing for a device not added', async (t) => {
  const world = await createWorld({ createAll: false });
  t.after(() => world.stop());
  await world.cycle();
  assert.equal(world.fake.states.length, 0, 'no device added, no state');
  await world.fake.deviceCreated(world.heatPump());
  const afterCreate = world.fake.states.length;
  assert.ok(afterCreate > 0);
  assert.ok(
    world.fake.states.every((s) => s.device_feature_external_id.includes(':heat-pump:')),
    'the hot water device is not added: none of its states',
  );
  await world.cycle();
  assert.equal(world.fake.states.length, afterCreate, 'nothing changed, nothing sent');
  world.mim.update({ indoor: { [INDOOR.WATER_OUT_TEMP]: 361 } });
  await world.cycle();
  assert.equal(world.fake.states.length, afterCreate + 1);
  assert.equal(world.state('flow_temperature'), 36.1);
});

test('mode: off and heating write on/off and mode; cooling and auto are refused', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  assert.deepEqual(await world.setValue('mode', 0), { success: true });
  assert.equal(world.mim.state.indoor[INDOOR.POWER], 0);
  assert.equal(world.state('mode'), 0);

  assert.deepEqual(await world.setValue('mode', 1), { success: true });
  assert.equal(world.mim.state.indoor[INDOOR.MODE], 4);
  assert.equal(world.mim.state.indoor[INDOOR.POWER], 1);
  assert.equal(world.state('mode'), 1);

  const auto = await world.setValue('mode', 3);
  assert.equal(auto.success, false);
  assert.match(auto.error.fr, /auto/);
  assert.equal(world.mim.state.indoor[INDOOR.MODE], 4, 'nothing written');

  const cooling = await world.setValue('mode', 2);
  assert.equal(cooling.success, false);
  assert.match(cooling.error.fr, /rafraîchissement/);
  assert.equal(world.mim.state.indoor[INDOOR.MODE], 4, 'nothing written');

  const bad = await world.setValue('mode', 7);
  assert.equal(bad.success, false);
});

test('setpoints: bounds of the manual checked before writing', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  assert.deepEqual(await world.setValue('room_setpoint', 19.5), { success: true });
  assert.equal(world.mim.state.indoor[INDOOR.ROOM_SETPOINT], 195);
  assert.equal(world.state('room_setpoint'), 19.5);

  for (const value of [15.5, 30.5, Number.NaN]) {
    const ack = await world.setValue('room_setpoint', value);
    assert.equal(ack.success, false, String(value));
  }
  const low = await world.setValue('room_setpoint', 12);
  assert.match(low.error.fr, /16 à 30 °C/);

  // In cooling, the room setpoint starts at 18 °C.
  world.mim.update({ indoor: { [INDOOR.MODE]: 1 } });
  await world.cycle();
  assert.equal((await world.setValue('room_setpoint', 17)).success, false);

  assert.deepEqual(await world.setValue('dhw_setpoint', 48), { success: true });
  assert.equal(world.mim.state.indoor[INDOOR.DHW_SETPOINT], 480);
  assert.equal((await world.setValue('dhw_setpoint', 71)).success, false);
  assert.equal((await world.setValue('dhw_setpoint', 29)).success, false);
});

test('switches, hot water mode and forced heating', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  assert.deepEqual(await world.setValue('quiet', 1), { success: true });
  assert.equal(world.mim.state.indoor[INDOOR.QUIET], 1);
  assert.deepEqual(await world.setValue('away', 1), { success: true });
  assert.equal(world.mim.state.indoor[INDOOR.AWAY], 1);
  assert.deepEqual(await world.setValue('dhw_power', 0), { success: true });
  assert.equal(world.mim.state.indoor[INDOOR.DHW_POWER], 0);
  assert.equal((await world.setValue('quiet', 2)).success, false);

  // Gladys eco (2) -> Samsung eco (0); boost (3) -> power (2).
  assert.deepEqual(await world.setValue('dhw_mode', 2), { success: true });
  assert.equal(world.mim.state.indoor[INDOOR.DHW_MODE], 0);
  assert.deepEqual(await world.setValue('dhw_mode', 3), { success: true });
  assert.equal(world.mim.state.indoor[INDOOR.DHW_MODE], 2);
  assert.equal((await world.setValue('dhw_mode', 4)).success, false);

  // Forced heating, then back to the mode before it.
  assert.deepEqual(await world.setValue('dhw_force', 1), { success: true });
  assert.equal(world.mim.state.indoor[INDOOR.DHW_MODE], 3);
  await world.cycle();
  assert.equal(world.state('dhw_force'), 1);
  assert.equal(world.state('dhw_mode'), 3, 'the mode keeps its last value');
  assert.deepEqual(await world.setValue('dhw_force', 0), { success: true });
  assert.equal(world.mim.state.indoor[INDOOR.DHW_MODE], 2);
});

test('a value the heat pump already has is not written again', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  assert.deepEqual(await world.setValue('dhw_setpoint', 55), { success: true });
  assert.deepEqual(await world.setValue('mode', 1), { success: true });
  assert.deepEqual(world.mim.state.commands, []);
});

test('a command the heat pump does not confirm is an error, never retried', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  world.mim.state.refuse.add(INDOOR.AWAY);
  const ack = await world.setValue('away', 1);
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /pas encore confirmé/);
  assert.equal(world.mim.state.commands.length, 1);
  assert.ok(world.sleeps.length >= 5, 'read back for a while');
  await world.cycle();
  assert.equal(world.mim.state.commands.length, 1, 'the cycle writes nothing');
});

test('a scene loop is stopped by the command budget', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  for (let i = 0; i < WRITE_BUDGET; i += 1) {
    assert.equal((await world.setValue('quiet', i % 2 === 0 ? 1 : 0)).success, true);
  }
  const refused = await world.setValue('quiet', 1);
  assert.equal(refused.success, false);
  assert.match(refused.error.en, /Too many commands/);
  world.clock.advance(11 * 60 * 1000);
  assert.equal((await world.setValue('quiet', 1)).success, true);
});

test('control off: every feature read only, every command refused', async (t) => {
  const world = await createWorld({ config: { allow_control: false } });
  t.after(() => world.stop());
  for (const device of world.fake.discoveredDevices) {
    assert.ok(
      device.features.every((feature) => feature.read_only),
      device.name,
    );
  }
  const ack = await world.setValue('dhw_setpoint', 50);
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /lecture seule/);
  assert.deepEqual(world.mim.state.commands, []);
});

test('zone 2: features, values and commands when enabled', async (t) => {
  const world = await createWorld({ config: { zone2: true }, mim: { nasa: { 0x411e: 1 } } });
  t.after(() => world.stop());
  assert.equal(world.state('zone2_power'), 1);
  assert.equal(world.state('zone2_room_setpoint'), 20);
  assert.equal(world.state('zone2_water_setpoint'), 35);
  assert.deepEqual(await world.setValue('zone2_room_setpoint', 21), { success: true });
  assert.equal(world.mim.state.nasa[0x42d6], 210);
  assert.deepEqual(await world.setValue('zone2_power', 0), { success: true });
  assert.equal(world.mim.state.nasa[0x411e], 0);
});

test('a new fault fires fault_raised once, with its code', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  world.mim.update({ indoor: { [INDOOR.INDOOR_ERROR]: 911 } });
  await world.cycle();
  await world.cycle();
  assert.equal(world.state('fault'), 1);
  assert.equal(world.state('fault_code'), 'E911');
  assert.equal(world.fake.sceneEvents.length, 1);
  const [event] = world.fake.sceneEvents;
  assert.equal(event.key ?? event.type, 'fault_raised');
  const data = event.data ?? event;
  assert.equal(data.code, 'E911');
  assert.equal(data.source, 'unité intérieure');
  assert.equal(data.device, world.heatPump().external_id);

  world.mim.update({ indoor: { [INDOOR.INDOOR_ERROR]: 0 }, module: { outdoorError: 554 } });
  await world.cycle();
  assert.equal(world.state('fault_code'), 'E554');
  assert.equal(world.fake.sceneEvents.length, 2);
  assert.equal(
    (world.fake.sceneEvents[1].data ?? world.fake.sceneEvents[1]).source,
    'unité extérieure',
  );
  world.mim.update({ module: { outdoorError: 0 } });
  await world.cycle();
  assert.equal(world.state('fault'), 0);
  assert.equal(world.state('fault_code'), 'Aucun');
});

test('a fault present at start is shown, but not fired as new', async (t) => {
  const world = await createWorld({ mim: { module: { outdoorError: 201 } } });
  t.after(() => world.stop());
  assert.equal(world.state('fault_code'), 'E201');
  assert.equal(world.fake.sceneEvents.length, 0);
});

test('defrost: 0 and 0xFF mean off', async (t) => {
  const world = await createWorld({ mim: { module: { defrost: 0xff } } });
  t.after(() => world.stop());
  assert.equal(world.state('defrost'), 0);
  world.mim.update({ module: { defrost: 1 } });
  await world.cycle();
  assert.equal(world.state('defrost'), 1);
});

test('statuses: no address, unreachable gateway, unit not ready, module error', async (t) => {
  const empty = await createWorld({ server: false });
  assert.deepEqual(empty.fake.connectionStatus, { connected: false, message: STATUS.noHost });
  assert.equal(empty.fake.discoveredDevices.length, 0);
  await empty.stop();

  const bad = await createWorld({ server: false, config: { host: 'http://192.0.2.1' } });
  assert.deepEqual(bad.fake.connectionStatus, { connected: false, message: STATUS.badHost });
  await bad.stop();

  const down = await createWorld({
    server: false,
    config: { host: '127.0.0.1', port: await closedPort() },
  });
  t.after(() => down.stop());
  assert.deepEqual(down.fake.connectionStatus, { connected: false, message: STATUS.unreachable });
  const ack = await down.setValue('dhw_setpoint', 50);
  assert.equal(ack.success, false);

  const world = await createWorld({ mim: { indoor: { 0: 0b011 } } });
  t.after(() => world.stop());
  assert.deepEqual(world.fake.connectionStatus, { connected: false, message: STATUS.notReady });
  assert.equal((await world.setValue('quiet', 1)).success, false);
  world.mim.update({ indoor: { 0: 0b111 }, module: { status: 0b010 } });
  await world.cycle();
  assert.deepEqual(world.fake.connectionStatus, { connected: false, message: STATUS.moduleError });
  world.mim.update({ module: { status: 0 } });
  await world.cycle();
  assert.deepEqual(world.fake.connectionStatus, { connected: true });
});

test('quiet logs: a normal cycle writes nothing at info, a lost module one line', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  const normal = await captureLogs(t, async () => {
    world.mim.update({ indoor: { [INDOOR.DHW_TEMP]: 501 } });
    await world.cycle();
    await world.cycle();
  });
  assert.deepEqual(normal, []);
  world.server.behaviour.mute = true;
  const lost = await captureLogs(t, async () => {
    await world.cycle();
    await world.cycle();
  });
  assert.equal(lost.length, 1, lost.join('\n'));
  assert.match(lost[0], /unreachable/);
  world.server.behaviour.mute = false;
  const back = await captureLogs(t, () => world.cycle());
  assert.equal(back.length, 1, back.join('\n'));
  assert.match(back[0], /answering again/);
});

test('the container reads by itself, without the core polling', async (t) => {
  const world = await createWorld({ timers: true, pollPeriodMs: 30 });
  t.after(() => world.stop());
  let polled = 0;
  world.gladys.onPoll(async () => {
    polled += 1;
  });
  const before = world.server.requests.length;
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(polled, 0);
  assert.ok(world.server.requests.length > before, 'the timer read the module');
  assert.ok(world.fake.discoveredDevices.every((device) => device.should_poll === false));
});

test('a command the module refuses, or sent while the module reports an error', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  world.mim.state.reject.add(INDOOR.QUIET);
  const refused = await world.setValue('quiet', 1);
  assert.equal(refused.success, false);
  assert.match(refused.error.fr, /refusé la commande/);

  world.mim.update({ module: { status: 0b010 } });
  await world.cycle();
  const stale = await world.setValue('away', 1);
  assert.equal(stale.success, false);
  assert.match(stale.error.fr, /erreur de communication/);
  assert.equal(world.mim.state.commands.length, 0);
});

test('a setpoint stored in 0.5 °C steps is still confirmed', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  // The unit keeps whole degrees: 52.3 °C asked, 52.0 °C stored.
  const { unit, state } = world.mim;
  const original = unit.onWrite;
  unit.onWrite = (address, words) =>
    original(
      address,
      address === state.base + INDOOR.DHW_SETPOINT ? [Math.round(words[0] / 10) * 10] : words,
    );
  assert.deepEqual(await world.setValue('dhw_setpoint', 52.3), { success: true });
  assert.equal(state.indoor[INDOOR.DHW_SETPOINT], 520);
});

test('a half-degree change is written, and an ignored one is not confirmed', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  const { state } = world.mim;
  const before = state.indoor[INDOOR.ROOM_SETPOINT];
  const asked = before / 10 + 0.5;
  assert.deepEqual(await world.setValue('room_setpoint', asked), { success: true });
  assert.equal(state.indoor[INDOOR.ROOM_SETPOINT], before + 5);
  assert.equal(state.commands.length, 1);

  state.refuse.add(INDOOR.ROOM_SETPOINT);
  const ignored = await world.setValue('room_setpoint', asked - 0.3);
  assert.equal(ignored.success, false);
  assert.match(ignored.error.fr, /pas encore confirmé/);
  assert.equal(state.indoor[INDOOR.ROOM_SETPOINT], before + 5);
});
