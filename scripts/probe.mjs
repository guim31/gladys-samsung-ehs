// -----------------------------------------------------------------------------
// Read a real MIM-B19N module from a computer of the local network, to check
// the wiring and the gateway before (or while) configuring Gladys:
//
//   node scripts/probe.mjs --host 192.168.1.50 [--port 502] [--unit 1]
//                          [--indoor 0] [--framing tcp|rtu_over_tcp] [--map]
//
// Read only by default: nothing is sent to the heat pump. With --map, the
// additional registers of table 3 are mapped first (a write to the module
// itself, as the integration does), and the outdoor temperature, compressor,
// zone 2, heaters, water flow and 3-way valve are shown too.
// -----------------------------------------------------------------------------

import { parseArgs } from 'node:util';
import { readingsOf } from '../src/devices.js';
import { EhsClient, MAPPING_SETTLE_MS } from '../src/ehs.js';
import { unitFamily } from '../src/registers.js';

const { values } = parseArgs({
  options: {
    host: { type: 'string' },
    port: { type: 'string', default: '502' },
    unit: { type: 'string', default: '1' },
    indoor: { type: 'string', default: '0' },
    framing: { type: 'string', default: 'tcp' },
    map: { type: 'boolean', default: false },
  },
});
if (!values.host) {
  console.error(
    'Usage: node scripts/probe.mjs --host <gateway address> [--port 502] [--unit 1] [--indoor 0] [--framing tcp|rtu_over_tcp] [--map]',
  );
  process.exit(2);
}

const client = new EhsClient({
  host: values.host,
  port: Number(values.port),
  framing: values.framing,
  unitId: Number(values.unit),
  indoorUnit: Number(values.indoor),
});
if (!values.map) {
  // Pretend the mapping is done (refused): nothing is written, mapped values are not shown.
  client.mapping = { outdoor: false, indoor: false, at: 0 };
  client.invalidateMapping = () => {};
}
try {
  let snapshot = await client.readSnapshot();
  if (values.map && snapshot.ready) {
    console.log(`Mapping written, waiting ${MAPPING_SETTLE_MS / 1000} s for the module...`);
    await new Promise((resolve) => setTimeout(resolve, MAPPING_SETTLE_MS));
    snapshot = await client.readSnapshot();
  }
  console.log(`Communication status: ${snapshot.commStatus} (ready: ${snapshot.ready})`);
  console.log(`Unit type: ${snapshot.unitType} (${unitFamily(snapshot.unitType)})`);
  console.log('Module:', snapshot.module);
  console.log('Indoor registers (offset: value):');
  console.log(snapshot.indoor.map((value, offset) => `${offset}: ${value}`).join('  '));
  console.log('As Gladys would publish them:');
  console.log(readingsOf(snapshot, { zone2: true, language: 'en' }));
} catch (err) {
  console.error(`Failed: ${err.message}`);
  process.exitCode = 1;
} finally {
  client.close();
}
