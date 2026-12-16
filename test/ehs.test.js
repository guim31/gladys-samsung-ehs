// -----------------------------------------------------------------------------
// The MIM-B19N client against the simulated module, over real TCP: mapping of
// table 3, reads, writes confirmed by reading back, module restarts.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EhsClient, MAPPING_SETTLE_MS } from '../src/ehs.js';
import { INDOOR } from '../src/registers.js';
import { closedPort } from './helpers/fakeModbus.js';
import { createMimServer } from './helpers/fakeMim.js';
import { createClock } from './helpers/world.js';

async function setup(t, options = {}) {
  const sim = await createMimServer(options);
  const clock = createClock();
  const client = new EhsClient({
    host: sim.server.host,
    port: sim.server.port,
    framing: sim.server.framing,
    unitId: sim.unitId,
    indoorUnit: options.indoorUnit ?? 0,
    timeoutMs: 500,
    now: clock.now,
    sleep: async (ms) => clock.advance(ms),
  });
  t.after(async () => {
    client.close();
    await sim.server.close();
  });
  return { ...sim, client, clock };
}

for (const framing of ['tcp', 'rtu_over_tcp']) {
  test(`maps the registers of table 3 with FC 16, then reads (${framing})`, async (t) => {
    const { client, server, clock } = await setup(t, { framing });
    const first = await client.readSnapshot();
    assert.equal(first.mappingWritten, true);
    const mappings = server.writes.filter((write) => write.address >= 6000);
    assert.deepEqual(mappings, [
      { unitId: 1, table: 'holding', address: 6000, values: [0x8238, 0x8204] },
      {
        unitId: 1,
        table: 'holding',
        address: 7000,
        values: [0x411e, 0x42d7, 0x42d6, 0x4087, 0x406c, 0x42e9, 0x42f1, 0x4067],
      },
    ]);
    assert.equal(first.ready, true);
    assert.equal(first.unitType, 0x73);
    // Just mapped: the module may still show 0 there, the values wait.
    assert.equal(first.mappedOutdoor, false);
    assert.equal(first.mappedIndoor, false);

    clock.advance(MAPPING_SETTLE_MS);
    const second = await client.readSnapshot();
    assert.equal(second.mappingWritten, false, 'mapped once per connection');
    assert.equal(second.mappedOutdoor, true);
    assert.equal(second.module.outdoorTemp, 75);
    assert.equal(second.module.compressorHz, 42);
    assert.equal(second.indoor[INDOOR.DHW_SETPOINT], 550);
    assert.equal(second.indoor[INDOOR.WATER_FLOW], 185);
    // Never a read of the write-only buzzer (address 3).
    assert.ok(
      !server.requests.some(
        (r) => r.functionCode === 3 && r.address <= 3 && r.address + r.count > 3,
      ),
    );
  });
}

test('the indoor block of another indoor unit', async (t) => {
  const { client, clock, server } = await setup(t, { indoorUnit: 2 });
  await client.readSnapshot();
  clock.advance(MAPPING_SETTLE_MS);
  const snapshot = await client.readSnapshot();
  assert.equal(snapshot.indoor[INDOOR.ROOM_SETPOINT], 210);
  assert.ok(server.requests.some((r) => r.address === 150));
});

test('a new connection alone does not map again; a forgotten mapping does', async (t) => {
  const { client, mim, server } = await setup(t);
  await client.readSnapshot();
  server.dropConnections();
  await new Promise((resolve) => setTimeout(resolve, 20));
  const reconnected = await client.readSnapshot();
  assert.equal(reconnected.mappingWritten, false, 'the module kept its mapping');
  // The module restarted and tracked again between two reads: the mapping
  // read back is gone.
  mim.restart();
  mim.track();
  const after = await client.readSnapshot();
  assert.equal(after.mappingWritten, true);
  assert.equal(server.writes.filter((w) => w.address === 6000).length, 2);
});

test('a module that restarts on the same connection is mapped again once tracked', async (t) => {
  const { client, mim, server, clock } = await setup(t);
  await client.readSnapshot();
  mim.restart();
  const during = await client.readSnapshot();
  assert.equal(during.ready, false);
  assert.deepEqual(during.indoor, [], 'nothing read from a unit not ready');
  mim.track();
  const after = await client.readSnapshot();
  assert.equal(after.ready, true);
  assert.equal(after.mappingWritten, true);
  assert.equal(server.writes.filter((w) => w.address === 7000).length, 2);
  clock.advance(MAPPING_SETTLE_MS);
  assert.equal((await client.readSnapshot()).module.outdoorTemp, 75);
});

test('a module refusing the mapping: the mapped values are never given', async (t) => {
  const { client, clock } = await setup(t, { refuseMapping: true });
  await client.readSnapshot();
  clock.advance(MAPPING_SETTLE_MS);
  const snapshot = await client.readSnapshot();
  assert.equal(client.mapping.outdoor, false);
  assert.equal(snapshot.mappedOutdoor, false);
  assert.equal(snapshot.mappedIndoor, false);
  assert.equal(snapshot.indoor[INDOOR.DHW_TEMP], 498);
});

test('a write is confirmed by reading back, after the heat pump applied it', async (t) => {
  const { client, mim } = await setup(t);
  await client.readSnapshot();
  mim.state.applyAfterReads = 3;
  assert.equal(await client.writeIndoor([{ offset: INDOOR.DHW_SETPOINT, word: 500 }]), true);
  assert.deepEqual(mim.state.commands, [{ offset: INDOOR.DHW_SETPOINT, word: 500 }]);
  assert.equal(mim.state.indoor[INDOOR.DHW_SETPOINT], 500);
});

test('a write the heat pump ignores is reported, and sent once only', async (t) => {
  const { client, mim } = await setup(t);
  await client.readSnapshot();
  mim.state.refuse.add(INDOOR.QUIET);
  assert.equal(await client.writeIndoor([{ offset: INDOOR.QUIET, word: 1 }]), false);
  assert.equal(mim.state.commands.length, 1);
});

test('nothing listens: the read fails with a connection error', async (t) => {
  const client = new EhsClient({
    host: '127.0.0.1',
    port: await closedPort(),
    framing: 'tcp',
    unitId: 1,
    indoorUnit: 0,
    timeoutMs: 300,
  });
  t.after(() => client.close());
  await assert.rejects(client.readSnapshot(), /Cannot connect/);
});

test('a module that does not echo the mapping is mapped once, not on every read', async (t) => {
  const { client, server, clock } = await setup(t, { echoMapping: false });
  await client.readSnapshot();
  for (let i = 0; i < 4; i += 1) {
    clock.advance(MAPPING_SETTLE_MS);
    await client.readSnapshot();
  }
  assert.equal(server.writes.filter((w) => w.address === 6000).length, 1);
  assert.equal(client.mappingReadable, false);
  assert.equal((await client.readSnapshot()).mappedOutdoor, true);
});

test('nothing is mapped on a unit not ready, or not an EHS', async (t) => {
  const { client, mim, server } = await setup(t);
  mim.restart();
  await client.readSnapshot();
  mim.track();
  mim.update({ indoor: { [INDOOR.UNIT_TYPE]: 0x10 } });
  await client.readSnapshot();
  assert.equal(server.writes.filter((w) => w.address >= 6000).length, 0);
});

test('a lost mapping is written again at most every 10 minutes', async (t) => {
  const { client, mim, server, clock } = await setup(t);
  await client.readSnapshot();
  for (let i = 0; i < 3; i += 1) {
    mim.restart();
    mim.track();
    clock.advance(1000);
    await client.readSnapshot();
  }
  assert.equal(server.writes.filter((w) => w.address === 6000).length, 2);
});
