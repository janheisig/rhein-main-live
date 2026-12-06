# Public Transport Live – Hinweise für Claude

Live-Karte von S-/U-Bahn, Tram, Regio und Bus. Antworten und UI-Texte auf Deutsch.

## Aufbau
- `src/config.ts` – Verkehrsmittel, Farben, Konstanten, localStorage-Helfer (Präfix `rml.`, kompatibel zur alten Version)
- `src/geo.ts` – Polyline-Kodierung, Strecken-Interpolation
- `src/trips.ts` – Datenmodell aus Transitous `/api/v1/map/trips`, `vehicleNow()` mit Bahnsteig-Halt (60 s)
- `src/network.ts` – fest eingebautes Rhein-Main-Netz (`public/network.json`) + selbstmalendes Netz
- `src/mapLayers.ts` – MapLibre-Ebenen (Netz mit Parallel-Versatz, Stationen, Route, Standort)
- `src/vehicles.ts` – Fahrzeuge als deck.gl-Ebenen (Text-Plaketten, Richtungspfeile, Verspätungs-Badges)
- `src/hash.ts` – teilbare Adresse `#zoom/lat/lng[/bearing/pitch]&t=<tripId>&f=1` (f = Mitfahren)
- `src/main.ts` – Panel, Infofenster, Mitfahren, Teilen, Datenabruf, Start
- `tools/update_network.py` – erzeugt `network.json` aus dem Fahrplan neu

## Regeln
- Keine API-Keys im Browser. Kartenkacheln: OpenFreeMap (frei), Daten: Transitous (CORS erlaubt).
- Positionen sind aus Ab-/Ankunftszeiten interpoliert, keine GPS-Daten – nicht anders darstellen.
- Vor jedem „fertig“: `npm test`, `npm run build`, `npm run preview` + `npm run e2e` (Desktop + iPhone, echte Daten) und Screenshots in `tests/out/` ansehen.
- Veröffentlichung: statischer Build (`base: "./"`), läuft auf GitHub Pages ohne Server.
