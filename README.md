# Samsung EHS for Gladys Assistant

A [Gladys Assistant](https://gladysassistant.com) integration for **Samsung
EHS** air-to-water heat pumps (Mono, Split, ClimateHub), through the Samsung
**MIM-B19N** Modbus interface module and an RS-485 to TCP gateway. Local only:
no cloud, no account.

> **Developed without the hardware: feedback welcome.** It follows the
> register table of the MIM-B19N installation manual and is tested against a
> simulated module loaded with that table, not against a real heat pump.

## Features

- **Heat pump** device: operating mode (off, heating, cooling, auto), room
  setpoint, flow setpoint, room, outdoor, flow and return temperatures,
  compressor, defrost, backup heater, fault and fault code (E101…), quiet and
  away modes, zone 2 (option).
- **Hot water** device: on/off, mode (eco, standard, power), setpoint,
  temperature, heating in progress, forced heating, tank immersion heater.
- Control within the bounds of the Samsung manual, every write **confirmed by
  reading it back** and never repeated; cooling and auto only from the
  Samsung controller; flow setpoints only through a bounded scene action (underfloor
  heating safety); a budget of 20 commands in 10 minutes stops scene loops.
- A dashboard widget (temperatures, mode, compressor frequency, 3-way valve,
  water flow, defrost, faults, forced hot water button).
- A scene trigger on new faults and a scene action for the flow setpoint.
- Texts in English, French, German and Spanish.

## Requirements

- A Samsung EHS heat pump with a **MIM-B19N** module wired to its F1/F2 bus.
- An **RS-485 to TCP gateway** (Elfin EW11, Waveshare, USR…) wired to the
  module, serial port at 9600 bauds, 8E1, in Modbus TCP or transparent mode.
- Gladys 5.2.0 or later.

## Installation

In Gladys: **Integrations → Install from GitHub**, enter
`https://github.com/guim31/gladys-samsung-ehs`, fill in the address of the
gateway in the Configuration tab, click **Test the connection**, then add the
two devices from the Discovery tab. Wiring, gateway settings and every option:
[English](docs/en.md), [Français](docs/fr.md), [Deutsch](docs/de.md),
[Español](docs/es.md).

## How it works

- The MIM-B19N serves a register table (manual DB68-07538A): the module and
  the outdoor unit from address 0, then one block of 50 registers per indoor
  unit from `50 + 50 × index` (on/off, mode, setpoints, temperatures, hot
  water, quiet and away modes).
- The outdoor temperature, compressor frequency, zone 2, heaters, water flow
  and 3-way valve are not in that table: the integration maps them (table 3
  of the manual) by writing their NASA message numbers at 6000 and 7000 with
  FC 16, whenever the module finishes a new tracking or the mapping read back
  is gone.
- The container reads the module itself, every 30 seconds by default, and
  publishes only the values that changed (plus a heartbeat every 6 hours).
- A written register is a command to the heat pump; the module shows the new
  value once the heat pump reports it. The integration reads it back twice a
  second, within the time Gladys waits (3.5 s for a device command, 15 s for
  the scene action), and reports a value not confirmed; never sent again.

## Limitations

- Developed and tested without a real heat pump (simulated module only).
- No water law (heating curve) nor schedule: they stay on the Samsung
  controller.
- Another Modbus master writing a different mapping at 6000/7000 on the same
  module would conflict with this integration.
- One heat pump (one indoor unit) per installation of the integration.

## Development

Node.js 22+, ESM, no build step. The only runtime dependency is
[`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js);
the Modbus client (`src/modbus/`) comes from
[gladys-modbus](https://github.com/guim31/gladys-modbus).

```bash
npm install
npm test              # node --test: fake Gladys (SDK) + simulated MIM-B19N over TCP
npm run lint
npm run format:check
npx github:GladysAssistant/integration-store .     # store validator
node scripts/simulator.mjs --port 5020              # a simulated module on the network
node scripts/probe.mjs --host <gateway> [--map]     # reads a real module
```

`test/gladys-rules.test.js` checks every discovered device against the
category/type table extracted from the Gladys core. `scripts/probe.mjs` writes
nothing without `--map` (and then only the mapping, to the module itself).

Releases are made by the **Release** workflow (Actions → Release); never edit
the versions by hand. See [`CLAUDE.md`](CLAUDE.md) for the project rules.

## Credits

- Samsung, _Modbus Interface Module MIM-B19N / MIM-B19NT installation manual_
  (DB68-07538A): the register tables 2 and 3.
- [ZimKev/MIM-B19n_Modbus](https://github.com/ZimKev/MIM-B19n_Modbus), which
  shares the manual and the NASA message numbers of the mapping, and
  [glynhudson/samsung-modbus-mim-b19n](https://github.com/glynhudson/samsung-modbus-mim-b19n)
  with OpenEnergyMonitor's
  [emonhub](https://github.com/openenergymonitor/emonhub) Samsung interfacer:
  read for reference (registers used in the field), no code copied.

- Cover: the Samsung wordmark from
  [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Samsung_wordmark.svg)
  (public domain: simple geometric logo), shown in white.

## Disclaimer

This project is not affiliated with, endorsed or sponsored by Samsung.
"Samsung" and "EHS" are trademarks of Samsung Electronics.

## License

Apache-2.0
