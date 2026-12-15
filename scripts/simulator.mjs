// -----------------------------------------------------------------------------
// A simulated MIM-B19N module with a Samsung EHS heat pump behind it (the
// simulator of the tests), listening on the network: try the integration, or
// scripts/probe.mjs, without a heat pump.
//
//   node scripts/simulator.mjs [--host 0.0.0.0] [--port 5020] [--unit 1]
//                              [--framing tcp|rtu_over_tcp]
// -----------------------------------------------------------------------------

import { parseArgs } from 'node:util';
import { createMimServer } from '../test/helpers/fakeMim.js';

const { values } = parseArgs({
  options: {
    host: { type: 'string', default: '0.0.0.0' },
    port: { type: 'string', default: '5020' },
    unit: { type: 'string', default: '1' },
    framing: { type: 'string', default: 'tcp' },
  },
});

const { server, mim } = await createMimServer({
  host: values.host,
  port: Number(values.port),
  unitId: Number(values.unit),
  framing: values.framing,
});
console.log(
  `Simulated MIM-B19N on ${values.host}:${server.port} (${values.framing}, unit ${values.unit})`,
);
setInterval(() => {
  const last = mim.state.commands.at(-1);
  if (last) {
    console.log(
      `Commands received: ${mim.state.commands.length}, last: offset ${last.offset} = ${last.word}`,
    );
    mim.state.commands.length = 0;
  }
}, 2000);
process.on('SIGTERM', async () => {
  await server.close();
  process.exit(0);
});
