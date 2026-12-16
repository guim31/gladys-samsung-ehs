// -----------------------------------------------------------------------------
// The "Samsung EHS heat pump" widget: valid content for the core, within its
// budget, every live tile bound to a feature that exists, in every language.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent } from '@gladysassistant/integration-sdk';
import { createWorld } from './helpers/world.js';

const get = async (world, settings, language = 'fr') => {
  const ack = await world.fake.widgetGet('heat_pump', { settings, language });
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  return ack.data.content;
};

function checkBudget(content) {
  validateWidgetContent(content);
  const { components } = content;
  assert.ok(components.length <= 8, `${components.length} components`);
  assert.ok(components.filter((c) => c.type === 'text').length <= 2, 'two texts at most');
  for (const status of components.filter((c) => c.type === 'status')) {
    assert.ok(status.items.length <= 10);
    for (const item of status.items) {
      assert.ok(item.value !== undefined && String(item.value).length <= 40);
    }
  }
}

for (const language of ['en', 'fr', 'de', 'es']) {
  test(`widget content is valid, bound to existing features (${language})`, async (t) => {
    const world = await createWorld({
      mim: { nasa: { 0x4067: 1, 0x406c: 1 }, module: { defrost: 1 } },
    });
    t.after(() => world.stop());
    const content = await get(world, { device: world.heatPump().external_id }, language);
    checkBudget(content);
    const featureIds = new Set(
      world.fake.discoveredDevices.flatMap((d) => d.features.map((f) => f.external_id)),
    );
    for (const component of content.components) {
      if (component.device_feature) {
        assert.ok(featureIds.has(component.device_feature), component.device_feature);
      }
    }
    assert.equal(content.components[0].text, world.heatPump().name);
    const status = content.components.find((c) => c.type === 'status');
    assert.equal(status.items.length, 7);
    const button = content.components.find((c) => c.type === 'button');
    assert.equal(button.device_feature, world.hotWater().external_id + ':dhw_force');
    assert.equal(button.value, 1);
  });
}

test('the widget shows the name given in Gladys, and hides the button on request', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  await world.fake.deviceUpdated({ ...world.heatPump(), name: 'PAC garage' });
  const content = await get(world, { device: world.heatPump().external_id });
  assert.equal(content.components[0].text, 'PAC garage');
  const hidden = await get(world, {
    device: world.heatPump().external_id,
    show_force_button: false,
  });
  assert.ok(!hidden.components.some((c) => c.type === 'button'));
});

test('no button when control is off; plain values when the device is not added', async (t) => {
  const world = await createWorld({ config: { allow_control: false }, createAll: false });
  t.after(() => world.stop());
  await world.fake.deviceCreated(world.hotWater());
  const content = await get(world, { device: world.hotWater().external_id });
  checkBudget(content);
  assert.ok(!content.components.some((c) => c.type === 'button'));
  const tiles = content.components.filter((c) => c.type === 'value');
  assert.equal(tiles.find((c) => c.value === 7.5)?.unit, '°C', 'outdoor as a plain value');
});

test('the widget says what is missing', async (t) => {
  const world = await createWorld();
  t.after(() => world.stop());
  const none = await get(world, {});
  assert.match(none.components[0].text.fr, /réglages du widget/);
  world.server.behaviour.mute = true;
  await world.cycle();
  const down = await get(world, { device: world.heatPump().external_id });
  checkBudget(down);
  assert.ok(down.components.some((c) => /ne répond pas/.test(c.text?.fr ?? '')));

  const empty = await createWorld({ server: false });
  t.after(() => empty.stop());
  const unconfigured = await get(empty, { device: 'x' });
  assert.match(unconfigured.components[0].text.fr, /adresse de la passerelle/);
});
