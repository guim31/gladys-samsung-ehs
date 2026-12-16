# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-16

### Added

- Samsung EHS heat pumps (Mono, Split, ClimateHub) through the MIM-B19N Modbus
  interface module and an RS-485 to TCP gateway (Modbus TCP or RTU over TCP).
- Heat pump device: operating mode, room setpoints, flow setpoints (shown),
  room, outdoor, flow and return temperatures, compressor, defrost, backup
  heater, fault and fault code, quiet and away modes, zone 2 as an option.
- Hot water device: on/off, mode, setpoint, temperature, heating in progress,
  forced heating, tank immersion heater.
- Control within the bounds of the Samsung manual, confirmed by reading back,
  never repeated, cooling and auto left to the Samsung controller, at most 20 commands
  in 10 minutes; a setting turns all control off.
- Scene trigger "Heat pump fault" and scene action "Set the flow setpoint"
  (bounded by a maximum you choose), "Test the connection" action.
- "Samsung EHS heat pump" dashboard widget.
- English, French, German and Spanish texts and documentation.

[Unreleased]: https://github.com/guim31/gladys-samsung-ehs/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-samsung-ehs/releases/tag/v1.0.0
