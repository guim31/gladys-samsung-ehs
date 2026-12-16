// -----------------------------------------------------------------------------
// Every text the container produces, in the four languages of the Gladys
// interface: feature and device names (in the `language` of the
// configuration: fixed once the device is added), connection statuses, the
// messages of the actions and of the writes. German says "du", Spanish
// "usted". test/i18n.test.js checks every table.
// -----------------------------------------------------------------------------

/** Feature names, by language then key (40 characters at most). */
export const NAMES = {
  en: {
    mode: 'Operating mode',
    room_setpoint: 'Room setpoint',
    water_setpoint: 'Flow setpoint',
    room_temperature: 'Room temperature',
    outdoor_temperature: 'Outdoor temperature',
    flow_temperature: 'Flow temperature',
    return_temperature: 'Return temperature',
    compressor: 'Compressor',
    defrost: 'Defrost',
    backup_heater: 'Backup heater',
    fault: 'Fault',
    fault_code: 'Fault code',
    quiet: 'Quiet mode',
    away: 'Away mode',
    zone2_power: 'Zone 2',
    zone2_room_setpoint: 'Zone 2 room setpoint',
    zone2_water_setpoint: 'Zone 2 flow setpoint',
    dhw_power: 'Hot water',
    dhw_mode: 'Hot water mode',
    dhw_setpoint: 'Hot water setpoint',
    dhw_temperature: 'Hot water temperature',
    dhw_heating: 'Hot water heating',
    dhw_force: 'Forced heating',
    booster_heater: 'Tank immersion heater',
  },
  fr: {
    mode: 'Mode de fonctionnement',
    room_setpoint: 'Consigne ambiante',
    water_setpoint: 'Consigne de départ',
    room_temperature: 'Température ambiante',
    outdoor_temperature: 'Température extérieure',
    flow_temperature: 'Température de départ',
    return_temperature: 'Température de retour',
    compressor: 'Compresseur',
    defrost: 'Dégivrage',
    backup_heater: 'Appoint électrique',
    fault: 'Défaut',
    fault_code: 'Code défaut',
    quiet: 'Mode silencieux',
    away: 'Mode absence',
    zone2_power: 'Zone 2',
    zone2_room_setpoint: 'Consigne ambiante zone 2',
    zone2_water_setpoint: 'Consigne de départ zone 2',
    dhw_power: 'Eau chaude',
    dhw_mode: 'Mode eau chaude',
    dhw_setpoint: 'Consigne eau chaude',
    dhw_temperature: 'Température eau chaude',
    dhw_heating: "Chauffe de l'eau",
    dhw_force: 'Chauffe forcée',
    booster_heater: 'Résistance du ballon',
  },
  de: {
    mode: 'Betriebsart',
    room_setpoint: 'Raum-Sollwert',
    water_setpoint: 'Vorlauf-Sollwert',
    room_temperature: 'Raumtemperatur',
    outdoor_temperature: 'Außentemperatur',
    flow_temperature: 'Vorlauftemperatur',
    return_temperature: 'Rücklauftemperatur',
    compressor: 'Verdichter',
    defrost: 'Abtauung',
    backup_heater: 'Zusatzheizung',
    fault: 'Störung',
    fault_code: 'Störungscode',
    quiet: 'Flüstermodus',
    away: 'Abwesenheitsmodus',
    zone2_power: 'Zone 2',
    zone2_room_setpoint: 'Raum-Sollwert Zone 2',
    zone2_water_setpoint: 'Vorlauf-Sollwert Zone 2',
    dhw_power: 'Warmwasser',
    dhw_mode: 'Warmwassermodus',
    dhw_setpoint: 'Warmwasser-Sollwert',
    dhw_temperature: 'Warmwassertemperatur',
    dhw_heating: 'Warmwasserbereitung',
    dhw_force: 'Zwangsladung',
    booster_heater: 'Heizstab im Speicher',
  },
  es: {
    mode: 'Modo de funcionamiento',
    room_setpoint: 'Consigna ambiente',
    water_setpoint: 'Consigna de impulsión',
    room_temperature: 'Temperatura ambiente',
    outdoor_temperature: 'Temperatura exterior',
    flow_temperature: 'Temperatura de impulsión',
    return_temperature: 'Temperatura de retorno',
    compressor: 'Compresor',
    defrost: 'Desescarche',
    backup_heater: 'Resistencia de apoyo',
    fault: 'Avería',
    fault_code: 'Código de avería',
    quiet: 'Modo silencioso',
    away: 'Modo ausente',
    zone2_power: 'Zona 2',
    zone2_room_setpoint: 'Consigna ambiente zona 2',
    zone2_water_setpoint: 'Consigna de impulsión zona 2',
    dhw_power: 'Agua caliente',
    dhw_mode: 'Modo de agua caliente',
    dhw_setpoint: 'Consigna de agua caliente',
    dhw_temperature: 'Temperatura del agua caliente',
    dhw_heating: 'Calentamiento del agua',
    dhw_force: 'Calentamiento forzado',
    booster_heater: 'Resistencia del depósito',
  },
};

/** Device names (40 characters at most). */
export const DEVICE_NAMES = {
  heatPump: {
    en: 'Samsung EHS heat pump',
    fr: 'PAC Samsung EHS',
    de: 'Samsung EHS Wärmepumpe',
    es: 'Bomba de calor Samsung EHS',
  },
  hotWater: {
    en: 'Samsung EHS hot water',
    fr: 'Eau chaude Samsung EHS',
    de: 'Samsung EHS Warmwasser',
    es: 'Agua caliente Samsung EHS',
  },
};

/** Values shown as text (fault code feature, widget, scene variables). */
export const VALUES = {
  noFault: { en: 'None', fr: 'Aucun', de: 'Keine', es: 'Ninguna' },
  indoor: { en: 'indoor unit', fr: 'unité intérieure', de: 'Inneneinheit', es: 'unidad interior' },
  outdoor: {
    en: 'outdoor unit',
    fr: 'unité extérieure',
    de: 'Außeneinheit',
    es: 'unidad exterior',
  },
};

/** Statuses of the Configuration screen. */
export const STATUS = {
  noHost: {
    en: 'Enter the address of the RS-485 to TCP gateway connected to the MIM-B19N module.',
    fr: "Saisissez l'adresse de la passerelle RS-485 / TCP reliée au module MIM-B19N.",
    de: 'Gib die Adresse des RS-485/TCP-Gateways ein, das am MIM-B19N-Modul hängt.',
    es: 'Introduzca la dirección de la pasarela RS-485 / TCP conectada al módulo MIM-B19N.',
  },
  badHost: {
    en: 'The gateway address is not valid: an IP address or a host name, without http:// or port.',
    fr: "L'adresse de la passerelle n'est pas valide : une adresse IP ou un nom d'hôte, sans http:// ni port.",
    de: 'Die Gateway-Adresse ist ungültig: eine IP-Adresse oder ein Hostname, ohne http:// und Port.',
    es: 'La dirección de la pasarela no es válida: una dirección IP o un nombre de host, sin http:// ni puerto.',
  },
  unreachable: {
    en: 'The gateway or the MIM-B19N module does not answer: check the address, the port, the unit id and the serial settings (9600 bauds, 8E1).',
    fr: "La passerelle ou le module MIM-B19N ne répond pas : vérifiez l'adresse, le port, l'identifiant d'esclave et la liaison série (9600 bauds, 8E1).",
    de: 'Das Gateway oder das MIM-B19N-Modul antwortet nicht: Prüfe Adresse, Port, Unit-ID und die serielle Verbindung (9600 Baud, 8E1).',
    es: 'La pasarela o el módulo MIM-B19N no responde: compruebe la dirección, el puerto, el identificador de esclavo y el enlace serie (9600 baudios, 8E1).',
  },
  notReady: {
    en: 'The MIM-B19N module answers, but the indoor unit is not ready yet (tracking in progress, or wrong indoor unit number).',
    fr: "Le module MIM-B19N répond, mais l'unité intérieure n'est pas encore prête (recherche en cours, ou mauvais numéro d'unité intérieure).",
    de: 'Das MIM-B19N-Modul antwortet, aber die Inneneinheit ist noch nicht bereit (Suche läuft oder falsche Nummer der Inneneinheit).',
    es: 'El módulo MIM-B19N responde, pero la unidad interior aún no está lista (búsqueda en curso o número de unidad interior erróneo).',
  },
  moduleError: {
    en: 'The MIM-B19N module reports a communication error with the heat pump (F1/F2 or R1/R2 wiring, address): the values may be stale.',
    fr: 'Le module MIM-B19N signale une erreur de communication avec la pompe à chaleur (câblage F1/F2 ou R1/R2, adresse) : les valeurs peuvent être anciennes.',
    de: 'Das MIM-B19N-Modul meldet einen Kommunikationsfehler mit der Wärmepumpe (Verkabelung F1/F2 oder R1/R2, Adresse): Die Werte können veraltet sein.',
    es: 'El módulo MIM-B19N señala un error de comunicación con la bomba de calor (cableado F1/F2 o R1/R2, dirección): los valores pueden estar desfasados.',
  },
  initFailed: {
    en: 'The integration could not start: see the logs of the container.',
    fr: "L'intégration n'a pas pu démarrer : consultez les journaux du conteneur.",
    de: 'Die Integration konnte nicht starten: Sieh in die Protokolle des Containers.',
    es: 'La integración no pudo iniciarse: consulte los registros del contenedor.',
  },
};

/** Why a command was refused (toast of the dashboard, scene log). */
export const WRITE_ERRORS = {
  controlOff: {
    en: 'Control is off in the integration settings: the heat pump is read only.',
    fr: "Le pilotage est désactivé dans les réglages de l'intégration : la PAC est en lecture seule.",
    de: 'Die Steuerung ist in den Einstellungen der Integration aus: Die Wärmepumpe wird nur gelesen.',
    es: 'El control está desactivado en los ajustes de la integración: la bomba de calor es de solo lectura.',
  },
  notReady: STATUS.notReady,
  unreachable: STATUS.unreachable,
  unknownFeature: {
    en: 'This feature cannot be changed from Gladys.',
    fr: 'Cette fonctionnalité ne se modifie pas depuis Gladys.',
    de: 'Diese Funktion lässt sich nicht aus Gladys ändern.',
    es: 'Esta función no se puede modificar desde Gladys.',
  },
  badValue: {
    en: (value) => `Value ${value} refused: not a valid value for this feature.`,
    fr: (value) =>
      `Valeur ${value} refusée : ce n'est pas une valeur valide pour cette fonctionnalité.`,
    de: (value) => `Wert ${value} abgelehnt: kein gültiger Wert für diese Funktion.`,
    es: (value) => `Valor ${value} rechazado: no es un valor válido para esta función.`,
  },
  outOfRange: {
    en: (value, min, max) => `${value} °C refused: the allowed range is ${min} to ${max} °C.`,
    fr: (value, min, max) => `${value} °C refusé : la plage autorisée va de ${min} à ${max} °C.`,
    de: (value, min, max) => `${value} °C abgelehnt: Erlaubt sind ${min} bis ${max} °C.`,
    es: (value, min, max) => `${value} °C rechazado: el rango permitido va de ${min} a ${max} °C.`,
  },
  coolingRefused: {
    en: 'Cooling and auto (which may switch to cooling) are only set from the Samsung controller (condensation on underfloor heating).',
    fr: "Le rafraîchissement et le mode auto (qui peut passer en rafraîchissement) ne se règlent que depuis la commande Samsung (condensation d'un plancher chauffant).",
    de: 'Kühlen und Auto (das selbst auf Kühlen wechseln kann) werden nur am Samsung-Bedienteil eingestellt (Kondenswasser an einer Fußbodenheizung).',
    es: 'La refrigeración y el modo auto (que puede pasar a refrigeración) solo se ajustan desde el mando Samsung (condensación en un suelo radiante).',
  },
  zone2Off: {
    en: 'Zone 2 is not enabled in the integration settings.',
    fr: "La zone 2 n'est pas activée dans les réglages de l'intégration.",
    de: 'Zone 2 ist in den Einstellungen der Integration nicht aktiviert.',
    es: 'La zona 2 no está activada en los ajustes de la integración.',
  },
  refused: {
    en: 'The MIM-B19N module refused the command (register not supported by this unit or value refused).',
    fr: 'Le module MIM-B19N a refusé la commande (registre non géré par cette unité ou valeur refusée).',
    de: 'Das MIM-B19N-Modul hat den Befehl abgelehnt (Register von dieser Einheit nicht unterstützt oder Wert abgelehnt).',
    es: 'El módulo MIM-B19N rechazó la orden (registro no admitido por esta unidad o valor rechazado).',
  },
  notConfirmed: {
    en: 'Sent, but the heat pump has not confirmed it yet: it may refuse it (installer settings, mode). The next read shows the real value; nothing is sent again.',
    fr: "Envoyé, mais la PAC ne l'a pas encore confirmé : elle peut le refuser (réglages installateur, mode). La prochaine lecture montre la vraie valeur ; rien n'est renvoyé.",
    de: 'Gesendet, aber die Wärmepumpe hat es noch nicht bestätigt, vielleicht lehnt die Pumpe es ab (Installateur-Einstellungen, Modus). Die nächste Abfrage zeigt den echten Wert; nichts wird erneut gesendet.',
    es: 'Enviado, pero la bomba de calor aún no lo ha confirmado: puede rechazarlo (ajustes del instalador, modo). La próxima lectura muestra el valor real; no se reenvía nada.',
  },
  tooMany: {
    en: 'Too many commands in a short time (a scene loop?): this one is refused, wait a few minutes.',
    fr: 'Trop de commandes en peu de temps (une scène qui boucle ?) : celle-ci est refusée, attendez quelques minutes.',
    de: 'Zu viele Befehle in kurzer Zeit (eine Szene in einer Schleife?): Dieser wird abgelehnt, warte ein paar Minuten.',
    es: 'Demasiadas órdenes en poco tiempo (¿una escena en bucle?): esta se rechaza, espere unos minutos.',
  },
  unknownDevice: {
    en: 'Choose a Samsung EHS device of this integration.',
    fr: 'Choisissez un appareil Samsung EHS de cette intégration.',
    de: 'Wähle ein Samsung-EHS-Gerät dieser Integration.',
    es: 'Elija un dispositivo Samsung EHS de esta integración.',
  },
  mappingMissing: {
    en: 'The MIM-B19N module refused the additional registers (table 3 of the manual): zone 2 cannot be read nor changed.',
    fr: 'Le module MIM-B19N a refusé les registres supplémentaires (tableau 3 du manuel) : la zone 2 ne peut être ni lue ni modifiée.',
    de: 'Das MIM-B19N-Modul hat die zusätzlichen Register abgelehnt (Tabelle 3 des Handbuchs): Zone 2 lässt sich weder lesen noch ändern.',
    es: 'El módulo MIM-B19N rechazó los registros adicionales (tabla 3 del manual): la zona 2 no se puede leer ni modificar.',
  },
};

/** Results of the "Test the connection" action. */
export const ACTION_TEXT = {
  ok: {
    en: (family, ready) =>
      `The MIM-B19N module answers. Indoor unit: ${family}, ${ready ? 'ready' : 'not ready yet'}.`,
    fr: (family, ready) =>
      `Le module MIM-B19N répond. Unité intérieure : ${family}, ${ready ? 'prête' : 'pas encore prête'}.`,
    de: (family, ready) =>
      `Das MIM-B19N-Modul antwortet. Inneneinheit: ${family}, ${ready ? 'bereit' : 'noch nicht bereit'}.`,
    es: (family, ready) =>
      `El módulo MIM-B19N responde. Unidad interior: ${family}, ${ready ? 'lista' : 'aún no lista'}.`,
  },
  notHydro: {
    en: 'This indoor unit is not a Samsung EHS hydro unit: check the indoor unit number.',
    fr: "Cette unité intérieure n'est pas un module hydraulique Samsung EHS : vérifiez le numéro d'unité intérieure.",
    de: 'Diese Inneneinheit ist keine Samsung-EHS-Hydroeinheit: Prüfe die Nummer der Inneneinheit.',
    es: 'Esta unidad interior no es un módulo hidráulico Samsung EHS: compruebe el número de unidad interior.',
  },
};

/** Unit families, as the test action names them. */
export const FAMILIES = {
  ehs: { en: 'Samsung EHS', fr: 'Samsung EHS', de: 'Samsung EHS', es: 'Samsung EHS' },
  ht: { en: 'Hydro HT', fr: 'Hydro HT', de: 'Hydro HT', es: 'Hydro HT' },
  he: { en: 'Hydro HE', fr: 'Hydro HE', de: 'Hydro HE', es: 'Hydro HE' },
  other: {
    en: 'not a hydro unit',
    fr: 'pas un module hydraulique',
    de: 'keine Hydroeinheit',
    es: 'no es un módulo hidráulico',
  },
  unknown: {
    en: 'unknown type',
    fr: 'type inconnu',
    de: 'unbekannter Typ',
    es: 'tipo desconocido',
  },
};
