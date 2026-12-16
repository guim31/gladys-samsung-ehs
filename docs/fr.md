# Samsung EHS

Les pompes à chaleur air/eau Samsung EHS (Mono, Split, ClimateHub) dans
Gladys, via le module d'interface Modbus Samsung **MIM-B19N**, lues et pilotées
sur votre réseau local.

> **Développée sans le matériel : vos retours sont les bienvenus.**
> L'intégration suit le tableau des registres du manuel d'installation du
> MIM-B19N et a été testée contre un module simulé chargé de ce tableau, pas
> contre une vraie PAC. Dites-nous sur le forum Gladys comment elle se
> comporte avec la vôtre.

## Ce que vous obtenez

- Un appareil **PAC Samsung EHS** : mode de fonctionnement (arrêt,
  chauffage, rafraîchissement, auto), consigne ambiante, consigne de départ,
  températures ambiante, extérieure, de départ et de retour, compresseur,
  dégivrage, appoint électrique, défaut et code défaut, mode silencieux, mode
  absence, et la zone 2 si vous l'utilisez.
- Un appareil **Eau chaude Samsung EHS** : marche/arrêt, mode (éco,
  standard, puissance), consigne, température, chauffe en cours, chauffe
  forcée, résistance du ballon.
- Un widget de tableau de bord, un déclencheur de scène sur les défauts et
  une action de scène pour la consigne de départ.

## Prérequis

- Une PAC Samsung EHS équipée d'un module **MIM-B19N** (vendu par Samsung,
  installé dans l'unité extérieure ou près du module hydraulique, raccordé au
  bus F1/F2 par votre installateur).
- Une **passerelle RS-485 / TCP** sur votre réseau (Elfin EW11, Waveshare
  RS485 to ETH, USR-TCP232…), reliée aux bornes RS-485 du module.
- Gladys 5.2.0 ou plus récent.

### Câblage

Reliez les bornes A/B (D+/D-) de la passerelle aux bornes RS-485 du
MIM-B19N, A sur A et B sur B, avec une paire torsadée. Si rien ne répond,
inversez A et B : c'est sans danger.

### Réglages de la passerelle

Réglez le port série de la passerelle sur **9600 bauds, 8 bits de données,
parité paire, 1 bit de stop** (8E1), comme l'exige le module. Puis, au
choix :

- mode **Modbus TCP** (conversion « Modbus TCP vers RTU », port 502 le plus
  souvent) : choisissez « Modbus TCP » dans Gladys ;
- ou mode **transparent** (les octets passent tels quels) : choisissez « RTU
  sur TCP ».

Donnez à la passerelle une adresse IP fixe dans votre box.

## Configuration

1. **Adresse de la passerelle** et **port** : ceux de la passerelle RS-485 /
   TCP.
2. **Mode de la passerelle** : Modbus TCP ou RTU sur TCP, comme réglé sur la
   passerelle.
3. **Adresse du module** : l'adresse Modbus réglée par les interrupteurs DIP
   et la molette du MIM-B19N (1 à 247 ; 1 dans le doute).
4. **Numéro d'unité intérieure** : 0 pour une seule PAC.
5. **La zone 2 est utilisée** : ajoute la zone 2 à l'appareil PAC.
6. **Intervalle de rafraîchissement** : 30 secondes par défaut (10 à 600).
7. **Autoriser le pilotage depuis Gladys** : activé par défaut ; désactivé,
   tout est en lecture seule.
8. **Consigne de départ maximale** : le plus haut que l'action de scène peut
   régler, 45 °C par défaut. Gardez 45 °C ou moins avec un plancher chauffant.
9. Enregistrez, cliquez sur **Tester la connexion**, puis ajoutez les deux
   appareils depuis l'onglet **Découverte**.

## Appareils

Les noms des fonctionnalités suivent la **langue** de la configuration et
sont figés une fois les appareils ajoutés.

### Pompe à chaleur

| Fonctionnalité                   | Ce que c'est                                                       |
| -------------------------------- | ------------------------------------------------------------------ |
| Mode de fonctionnement           | Arrêt, chauffage, rafraîchissement ou auto (marche/arrêt et mode)  |
| Consigne ambiante                | Consigne de température ambiante de la zone 1, 16 à 30 °C          |
| Consigne de départ               | Consigne d'eau de départ de la zone 1 (affichée, voir plus bas)    |
| Température ambiante, extérieure | Sonde d'ambiance de la commande, sonde de l'unité extérieure       |
| Température de départ, de retour | Eau qui sort de la PAC et qui y revient                            |
| Compresseur                      | En marche ou non                                                   |
| Dégivrage, appoint électrique    | Cycle de dégivrage, résistance d'appoint du module hydraulique     |
| Défaut, code défaut              | Un défaut signalé par l'unité intérieure ou extérieure, son code E |
| Mode silencieux, mode absence    | Les deux modes de la commande Samsung                              |
| Zone 2 (option)                  | Marche/arrêt, consigne ambiante et consigne de départ de la zone 2 |

### Eau chaude

| Fonctionnalité         | Ce que c'est                                                 |
| ---------------------- | ------------------------------------------------------------ |
| Eau chaude             | Production d'eau chaude en marche ou à l'arrêt               |
| Mode eau chaude        | Éco, Standard (affiché Auto), Puissance (affiché Boost)      |
| Consigne eau chaude    | 30 à 70 °C                                                   |
| Température eau chaude | Température du ballon                                        |
| Chauffe de l'eau       | La vanne 3 voies envoie la chaleur au ballon, et il chauffe  |
| Chauffe forcée         | Mode « Force » de Samsung : chauffer le ballon tout de suite |
| Résistance du ballon   | La résistance électrique du ballon                           |

## Pilotage et sécurité

- Chaque valeur écrite est vérifiée par rapport aux bornes du manuel Samsung
  avant l'envoi, puis **confirmée en la relisant**. Une valeur que la PAC ne
  prend pas est signalée en erreur et **jamais renvoyée**.
- Une valeur que la PAC a déjà n'est pas envoyée du tout, et au-delà de 20
  commandes en 10 minutes, les suivantes sont refusées (une scène qui boucle
  s'arrête là).
- Le **rafraîchissement** et le mode **auto** (qui peut passer seul en
  rafraîchissement) ne se règlent que depuis la commande Samsung : le
  rafraîchissement pourrait faire condenser un plancher chauffant.
- Les **consignes de départ** ne sont jamais une commande du tableau de bord
  ni un thermostat qu'un assistant vocal pourrait atteindre : elles ne
  changent que par l'action de scène, sous la consigne de départ maximale que
  vous avez choisie.

## Actions

**Tester la connexion** lit le module et indique quelle unité il a trouvée et
si elle est prête.

## Scènes

- Déclencheur **Défaut de la PAC** : un nouveau code défaut apparaît.
  Variables : le code (E101…), l'unité en défaut, le nom de la PAC.
- Action **Régler la consigne de départ** : zone 1 ou 2, température en °C,
  bornée par le manuel (15 à 65 °C en chauffage ; en
  rafraîchissement, 18 à 25 °C contre la condensation) et par la consigne de départ maximale des réglages. Elle
  renvoie la consigne appliquée.
- Les autres valeurs (mode, consignes, mode silencieux, eau chaude…) sont des
  fonctionnalités d'appareil : utilisez les blocs habituels « Contrôler un
  appareil » et « État d'un appareil ».

## Tableau de bord

Le widget **PAC Samsung EHS** affiche les températures extérieure, de départ,
de retour et d'eau chaude en tuiles en direct, puis le mode, la fréquence du
compresseur, la position de la vanne 3 voies, le débit d'eau, le dégivrage,
l'appoint électrique et les défauts. Son bouton **Forcer l'eau chaude** peut
être masqué dans ses réglages.

## Dépannage

- **Le module ne répond pas** : vérifiez l'adresse et le port de la
  passerelle, sa liaison série (9600 8E1), l'adresse du module, et inversez A
  et B.
- **L'unité intérieure n'est pas prête** : le module recherche les unités
  quelques minutes après sa mise sous tension ; vérifiez ensuite le numéro
  d'unité intérieure.
- **Température extérieure ou zone 2 absentes** : certains modules refusent
  les registres supplémentaires (tableau 3 du manuel) ; les journaux le
  disent.
- **Une commande n'est pas confirmée** : la PAC l'a refusée (réglages
  installateur, mode en cours). Rien n'est renvoyé.
- `node scripts/probe.mjs --host <passerelle>` (depuis le dépôt) lit le
  module depuis un ordinateur, sans rien écrire.

## Limites

- Les registres supplémentaires sont déclarés par l'intégration aux adresses
  6000 et 7000 (en lecture seule aussi : cela choisit ce que le module affiche,
  ce n'est pas une commande à la PAC), une fois l'unité intérieure prête et
  reconnue comme EHS, et de nouveau après un redémarrage du module : un autre
  maître Modbus qui y écrirait une autre correspondance sur le même module
  entrerait en conflit avec elle.
- Pas de réglage de la loi d'eau ni de programmation : ils restent sur la
  commande Samsung.
- Le MIM-B19N répond à son rythme : une commande met quelques secondes à être
  confirmée.
- Samsung EHS est une marque de Samsung. Cette intégration n'est pas affiliée
  à Samsung.
