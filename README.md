# Public Transport Live – Version 2

Neubau der [Live-Karte](https://janheisig.github.io/rhein-main-live/) mit MapLibre (Vektorkarte, drehen und kippen) und deck.gl (WebGL-Fahrzeuge). Gleicher Funktionsumfang wie Version 1: Bahnen, Trams, Regio und Busse mit Verspätungsfarben, Infofenster mit Fahrtverlauf, fest eingebautes Rhein-Main-Netz und selbstmalendes Netz überall sonst.

Neu in Version 2:
- **Teilbare Links:** Kartenausschnitt und ausgewählte Bahn stehen in der Adresse. „Link teilen“ im Infofenster oder der Teilen-Knopf an der Karte schickt genau diese Ansicht weiter.
- **Mitfahren:** Die Karte folgt der ausgewählten Bahn, die schon gefahrene Strecke wird blasser. Verschieben der Karte beendet das Mitfahren.

**Vorschau:** https://janheisig.github.io/rhein-main-live/v2/

## Entwickeln
```
npm install
npm run dev        # lokale Vorschau
npm test           # Unit-Tests (Fahrzeugposition, Bahnsteig-Halt, Polyline)
npm run build && npm run preview & npm run e2e   # Browser-Test mit echten Daten, Screenshots in tests/out/
```

## Datenquellen
- Echtzeit: [Transitous](https://transitous.org) (DELFI/RMV)
- Karte: [OpenFreeMap](https://openfreemap.org), © OpenMapTiles, Daten von OpenStreetMap

Positionen zwischen den Haltestellen werden aus Ist-Abfahrts- und Ankunftszeiten berechnet, es sind keine GPS-Daten.
