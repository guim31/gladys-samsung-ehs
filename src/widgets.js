// -----------------------------------------------------------------------------
// The "Samsung EHS heat pump" dashboard widget: the heat pump at a glance.
// Live tiles (outdoor, flow, return and hot water temperatures), then what a
// plain device box does not say: mode, compressor frequency, where the 3-way
// valve sends the heat, defrost, backup heater, water flow, faults. One
// optional button starts a forced hot water heating.
//
// Budget of the core: 8 components, 2 texts at most, 1 status list (10 rows).
// -----------------------------------------------------------------------------

import { WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { THERMOSTAT_MODE } from './devices.js';
import { formatNumber, pick } from './i18n.js';

export const WIDGET_KEY = 'heat_pump';

export const TEXT = {
  notConfigured: {
    en: 'Enter the address of the gateway in the integration settings.',
    fr: "Saisissez l'adresse de la passerelle dans les réglages de l'intégration.",
    de: 'Gib die Adresse des Gateways in den Einstellungen der Integration ein.',
    es: 'Introduzca la dirección de la pasarela en los ajustes de la integración.',
  },
  pick: {
    en: 'Choose the Samsung EHS heat pump in the widget settings.',
    fr: 'Choisissez la PAC Samsung EHS dans les réglages du widget.',
    de: 'Wähle die Samsung-EHS-Wärmepumpe in den Einstellungen des Widgets.',
    es: 'Elija la bomba de calor Samsung EHS en los ajustes del widget.',
  },
  unreachable: {
    en: 'The MIM-B19N module does not answer.',
    fr: 'Le module MIM-B19N ne répond pas.',
    de: 'Das MIM-B19N-Modul antwortet nicht.',
    es: 'El módulo MIM-B19N no responde.',
  },
  commError: {
    en: 'The MIM-B19N module lost the communication with the indoor unit.',
    fr: "Le module MIM-B19N a perdu la communication avec l'unité intérieure.",
    de: 'Das MIM-B19N-Modul hat die Verbindung zur Inneneinheit verloren.',
    es: 'El módulo MIM-B19N perdió la comunicación con la unidad interior.',
  },
  waiting: {
    en: 'Waiting for the heat pump (module tracking in progress).',
    fr: 'En attente de la PAC (recherche du module en cours).',
    de: 'Warte auf die Wärmepumpe (Modul sucht noch).',
    es: 'Esperando a la bomba de calor (búsqueda del módulo en curso).',
  },
  outdoor: { en: 'Outdoor', fr: 'Extérieur', de: 'Außen', es: 'Exterior' },
  flow: { en: 'Flow', fr: 'Départ', de: 'Vorlauf', es: 'Impulsión' },
  return: { en: 'Return', fr: 'Retour', de: 'Rücklauf', es: 'Retorno' },
  hotWater: { en: 'Hot water', fr: 'Eau chaude', de: 'Warmwasser', es: 'Agua caliente' },
  mode: { en: 'Mode', fr: 'Mode', de: 'Modus', es: 'Modo' },
  modes: {
    en: ['Off', 'Heating', 'Cooling', 'Auto'],
    fr: ['Arrêt', 'Chauffage', 'Rafraîchissement', 'Auto'],
    de: ['Aus', 'Heizen', 'Kühlen', 'Auto'],
    es: ['Apagado', 'Calefacción', 'Refrigeración', 'Auto'],
  },
  compressor: { en: 'Compressor', fr: 'Compresseur', de: 'Verdichter', es: 'Compresor' },
  stopped: { en: 'Stopped', fr: 'Arrêté', de: 'Aus', es: 'Parado' },
  valve: { en: '3-way valve', fr: 'Vanne 3 voies', de: '3-Wege-Ventil', es: 'Válvula de 3 vías' },
  toHeating: { en: 'Heating', fr: 'Chauffage', de: 'Heizung', es: 'Calefacción' },
  toTank: { en: 'Hot water', fr: 'Eau chaude', de: 'Warmwasser', es: 'Agua caliente' },
  defrost: { en: 'Defrost', fr: 'Dégivrage', de: 'Abtauung', es: 'Desescarche' },
  backup: {
    en: 'Backup heater',
    fr: 'Appoint électrique',
    de: 'Zusatzheizung',
    es: 'Apoyo eléctrico',
  },
  active: { en: 'Running', fr: 'En marche', de: 'Läuft', es: 'En marcha' },
  flowRate: { en: 'Water flow', fr: 'Débit d’eau', de: 'Durchfluss', es: 'Caudal de agua' },
  fault: { en: 'Fault', fr: 'Défaut', de: 'Störung', es: 'Avería' },
  none: { en: 'None', fr: 'Aucun', de: 'Keine', es: 'Ninguna' },
  force: {
    en: 'Force hot water',
    fr: "Forcer l'eau chaude",
    de: 'Warmwasser erzwingen',
    es: 'Forzar agua caliente',
  },
};

const ttl = 60;
const text = (body) => ({
  ttl_seconds: ttl,
  components: [{ type: 'text', variant: 'body', text: body }],
});

/**
 * @param {import('./hub.js').EhsHub} hub
 * @param {object} gladys for the names and the devices the user added
 * @param {{ settings?: object, language?: string }} request
 */
export function widgetContent(hub, gladys, { settings = {}, language = 'en' } = {}) {
  const lang = ['en', 'fr', 'de', 'es'].includes(language) ? language : 'en';
  if (!hub.configured) {
    return text(TEXT.notConfigured);
  }
  if (!settings.device || !hub.isOurs(settings.device)) {
    return text(TEXT.pick);
  }
  const view = hub.view();
  const devices = gladys.devices ?? [];
  const heatPump = devices.find((device) => device.external_id === hub.ids.heatPump.device);
  const hotWater = devices.find((device) => device.external_id === hub.ids.hotWater.device);
  const chosen = devices.find((device) => device.external_id === settings.device);
  const components = [];
  if (chosen?.name) {
    components.push({ type: 'text', variant: 'heading', text: chosen.name.slice(0, 40) });
  }
  if (view.reachable === false) {
    components.push({ type: 'text', variant: 'body', text: TEXT.unreachable });
    return { ttl_seconds: ttl, components };
  }
  if (!view.ready) {
    components.push({
      type: 'text',
      variant: 'body',
      text: view.commError ? TEXT.commError : TEXT.waiting,
    });
    return { ttl_seconds: ttl, components };
  }

  // Tiles: live when the device is added, the last read otherwise.
  const tile = (device, ids, key, label) => {
    if (device) {
      return { type: 'value', label, icon: 'thermometer', device_feature: ids.feature(key) };
    }
    const value = view.readings[key];
    return value === undefined
      ? null
      : { type: 'value', label, icon: 'thermometer', value, unit: '°C' };
  };
  components.push(
    ...[
      tile(heatPump, hub.ids.heatPump, 'outdoor_temperature', TEXT.outdoor),
      tile(heatPump, hub.ids.heatPump, 'flow_temperature', TEXT.flow),
      tile(heatPump, hub.ids.heatPump, 'return_temperature', TEXT.return),
      tile(hotWater, hub.ids.hotWater, 'dhw_temperature', TEXT.hotWater),
    ].filter(Boolean),
  );

  const items = [];
  const { readings, extras, faults } = view;
  if (readings.mode !== undefined) {
    items.push({
      label: TEXT.mode,
      value: TEXT.modes[lang][readings.mode],
      icon: 'settings',
      color: readings.mode === THERMOSTAT_MODE.OFF ? WIDGET_COLORS.NEUTRAL : WIDGET_COLORS.SUCCESS,
    });
  }
  if (extras.compressorHz !== undefined) {
    items.push({
      label: TEXT.compressor,
      value: extras.compressorHz > 0 ? `${extras.compressorHz} Hz` : pick(TEXT.stopped, lang),
      icon: 'activity',
      color: extras.compressorHz > 0 ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.NEUTRAL,
    });
  }
  if (extras.valve === 0 || extras.valve === 1) {
    items.push({
      label: TEXT.valve,
      value: pick(extras.valve === 1 ? TEXT.toTank : TEXT.toHeating, lang),
      icon: 'git-branch',
      color: WIDGET_COLORS.INFO,
    });
  }
  if (extras.waterFlow !== undefined && extras.waterFlow >= 0) {
    items.push({
      label: TEXT.flowRate,
      value: `${formatNumber(extras.waterFlow, lang, 1)} L/min`,
      icon: 'droplet',
      color: WIDGET_COLORS.NEUTRAL,
    });
  }
  if (readings.defrost === 1) {
    items.push({
      label: TEXT.defrost,
      value: pick(TEXT.active, lang),
      icon: 'cloud-snow',
      color: WIDGET_COLORS.WARNING,
    });
  }
  if (readings.backup_heater === 1) {
    items.push({
      label: TEXT.backup,
      value: pick(TEXT.active, lang),
      icon: 'zap',
      color: WIDGET_COLORS.WARNING,
    });
  }
  items.push({
    label: TEXT.fault,
    value: faults.length > 0 ? faults.map((fault) => fault.code).join(', ') : pick(TEXT.none, lang),
    icon: faults.length > 0 ? 'alert-triangle' : 'check-circle',
    color: faults.length > 0 ? WIDGET_COLORS.DANGER : WIDGET_COLORS.SUCCESS,
  });
  components.push({ type: 'status', items });

  if (hotWater && hub.config.allow_control && settings.show_force_button !== false) {
    components.push({
      type: 'button',
      label: TEXT.force,
      icon: 'zap',
      style: 'secondary',
      device_feature: hub.ids.hotWater.feature('dhw_force'),
      value: 1,
    });
  }
  return { ttl_seconds: ttl, components };
}
