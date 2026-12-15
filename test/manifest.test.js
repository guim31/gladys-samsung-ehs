// -----------------------------------------------------------------------------
// Consistency checks between `gladys-assistant-integration.json` and the code.
// The manifest is validated by the store indexer, but nothing there can know
// which handlers the code actually registers — these tests keep both in sync.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { ACTIONS, registerHandlers } from '../src/app.js';
import { DEFAULT_CONFIG, LIMITS, normalizeConfig } from '../src/config.js';
import { SCENE_ACTIONS, TRIGGERS } from '../src/hub.js';
import { LANGUAGES } from '../src/i18n.js';
import { FRAMINGS } from '../src/modbus/connection.js';
import { WIDGET_KEY } from '../src/widgets.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

const allFields = [
  ...(manifest.config_schema ?? []),
  ...[
    ...(manifest.actions ?? []),
    ...(manifest.scene_triggers ?? []),
    ...(manifest.scene_actions ?? []),
  ].flatMap((item) => item.fields ?? []),
  ...(manifest.widgets ?? []).flatMap((widget) => widget.settings ?? []),
];

const registered = createFakeGladys();
const app = registerHandlers(registered, { timers: false });
await app.stop();
const handlerKeys = (prefix) =>
  Object.keys(registered.handlers)
    .filter((key) => key.startsWith(prefix))
    .map((key) => key.slice(prefix.length));

const keysOf = (list) => (list ?? []).map((entry) => entry.key);
const field = (key) => manifest.config_schema.find((entry) => entry.key === key);

test('the identity of the integration', () => {
  assert.equal(manifest.name, 'Samsung EHS');
  assert.equal(manifest.type, 'device');
  assert.deepEqual(manifest.transports, ['local']);
  assert.deepEqual(manifest.categories, ['climate']);
  assert.equal(manifest.docker_image, `ghcr.io/guim31/gladys-samsung-ehs:${manifest.version}`);
  assert.equal(
    manifest.cover_image,
    'https://raw.githubusercontent.com/guim31/gladys-samsung-ehs/main/cover.png',
  );
});

test('the manifest version is the package version, and the image is tagged with it', () => {
  assert.equal(manifest.version, pkg.version, 'manifest version must match package.json');
  assert.ok(manifest.docker_image.endsWith(`:${manifest.version}`));
});

test('Gladys 5.2.0 at least: water heater category, widgets, scene triggers and actions', () => {
  assert.equal(manifest.gladys_version, '>=5.2.0');
});

test('every action, scene trigger, scene action and widget has its handler, and vice versa', () => {
  assert.deepEqual(keysOf(manifest.actions), handlerKeys('action:'));
  assert.deepEqual(keysOf(manifest.actions), Object.values(ACTIONS));
  assert.deepEqual(keysOf(manifest.scene_actions), handlerKeys('sceneAction:'));
  assert.deepEqual(keysOf(manifest.scene_actions), Object.values(SCENE_ACTIONS));
  assert.deepEqual(keysOf(manifest.scene_triggers), Object.values(TRIGGERS));
  assert.deepEqual(keysOf(manifest.widgets), [WIDGET_KEY]);
  assert.deepEqual(handlerKeys('widget:'), [WIDGET_KEY]);
  assert.deepEqual(handlerKeys('widgetAction:'), []);
});

test('the scene trigger filters on the device and declares what the code sends', () => {
  const [trigger] = manifest.scene_triggers;
  assert.deepEqual(keysOf(trigger.fields), ['device']);
  assert.deepEqual(keysOf(trigger.variables).sort(), ['code', 'device_name', 'source']);
  const [action] = manifest.scene_actions;
  assert.deepEqual(keysOf(action.fields), ['device', 'zone', 'temperature']);
  assert.deepEqual(keysOf(action.outputs), ['temperature']);
});

test('config_schema defaults stay consistent with DEFAULT_CONFIG', () => {
  for (const entry of manifest.config_schema) {
    if (entry.type === 'section') {
      assert.ok(!(entry.key in DEFAULT_CONFIG));
      continue;
    }
    assert.ok(entry.key in DEFAULT_CONFIG, `${entry.key} is not in DEFAULT_CONFIG`);
    if (entry.default !== undefined) {
      assert.equal(DEFAULT_CONFIG[entry.key], entry.default, `DEFAULT_CONFIG.${entry.key}`);
    }
  }
  for (const key of Object.keys(DEFAULT_CONFIG)) {
    assert.ok(field(key), `DEFAULT_CONFIG.${key} is not in the manifest`);
  }
  for (const [key, { min, max }] of Object.entries(LIMITS)) {
    assert.equal(field(key).min, min, `${key}.min`);
    assert.equal(field(key).max, max, `${key}.max`);
  }
});

test('the select options are the values the code knows', () => {
  const values = (key) => field(key).options.map((option) => option.value);
  assert.deepEqual(values('language'), LANGUAGES);
  assert.deepEqual(values('framing'), FRAMINGS);
});

test('normalizeConfig: strings, bounds, unknown values', () => {
  assert.deepEqual(normalizeConfig({}), DEFAULT_CONFIG);
  const config = normalizeConfig({
    host: ' 192.0.2.10 ',
    port: '1502',
    unit_id: 999,
    indoor_unit: '3',
    poll_interval: 1,
    zone2: 'true',
    allow_control: 'false',
    framing: 'udp',
    language: 'it',
    max_water_setpoint: '55',
  });
  assert.equal(config.host, '192.0.2.10');
  assert.equal(config.port, 1502);
  assert.equal(config.unit_id, 247);
  assert.equal(config.indoor_unit, 3);
  assert.equal(config.poll_interval, 10);
  assert.equal(config.zone2, true);
  assert.equal(config.allow_control, false);
  assert.equal(config.framing, 'tcp');
  assert.equal(config.language, 'fr');
  assert.equal(config.max_water_setpoint, 55);
});

test('number fields: integer bounds and defaults (the form renders them without a step)', () => {
  for (const entry of allFields.filter((candidate) => candidate.type === 'number')) {
    for (const key of ['min', 'max', 'default']) {
      if (entry[key] !== undefined) {
        assert.ok(Number.isInteger(entry[key]), `${entry.key}.${key}`);
      }
    }
  }
});

test('nothing secret is asked, and actions rely on no default', () => {
  assert.ok(!allFields.some((entry) => entry.type === 'secret'));
  for (const action of manifest.actions) {
    for (const entry of action.fields ?? []) {
      assert.equal(entry.default, undefined, `${action.key}.${entry.key}`);
    }
    assert.ok(action.timeout_seconds >= 5 && action.timeout_seconds <= 120);
  }
});

test('dynamic selects declare the devices source and no static options', () => {
  const dynamic = allFields.filter((entry) => entry.source !== undefined);
  assert.equal(dynamic.length, 3); // trigger filter, scene action device, widget setting
  for (const entry of dynamic) {
    assert.equal(entry.source, 'devices');
    assert.equal(entry.options, undefined);
  }
});

test('the catalog description holds 10 to 100 characters per language', () => {
  for (const [lang, text] of Object.entries(manifest.description)) {
    assert.ok(text.length >= 10 && text.length <= 100, `description.${lang}: ${text.length}`);
  }
});

test('section links are https, placeholders multi-language', () => {
  for (const section of manifest.config_schema.filter((entry) => entry.type === 'section')) {
    for (const link of section.links ?? []) {
      assert.match(link.url, /^https:\/\//);
    }
  }
  for (const entry of allFields.filter((candidate) => candidate.placeholder !== undefined)) {
    assert.equal(typeof entry.placeholder, 'object', entry.key);
  }
});
