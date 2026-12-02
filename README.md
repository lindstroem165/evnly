# evnly – faire Spielzeit im Jugendfußball

PWA für Trainer: Spielzeit jedes Kindes live tracken, Wechsel in 2 Taps,
automatischer Wechselplan für möglichst gleiche Spielzeit. Läuft komplett
offline, alle Daten bleiben auf dem Gerät (IndexedDB, Export/Import als JSON).

## Lokal starten

```bash
npm install
npm run dev          # http://localhost:5173 (+ Netzwerk-URL fürs Handy)
npm test             # Unit-Tests (Spielzeit, Pause, Halbzeit, Rückgängig, Wechselplan)
npm run build        # Produktions-Build nach dist/
npm run preview      # Build lokal ansehen (inkl. Service Worker/Offline)
```

**Auf dem Handy testen (gleiches WLAN):** `npm run dev` zeigt eine
„Network“-URL (z. B. `http://192.168.0.23:5173`). Wake Lock, Service Worker
und „Zum Homescreen“ brauchen aber HTTPS. Dafür:

```bash
HTTPS=1 npm run dev        # PowerShell: $env:HTTPS='1'; npm run dev
```

Dann die `https://…`-Adresse öffnen und die Zertifikatswarnung einmal bestätigen.
Am einfachsten ist aber: deployen (s. u.) und die echte HTTPS-URL nutzen.

## Deployen

**GitHub Pages (empfohlen, kostenlos):**
1. Repo auf GitHub anlegen und pushen (`main`).
2. Repo → Settings → Pages → Source: **GitHub Actions**.
3. Jeder Push auf `main` baut, testet und veröffentlicht automatisch
   (`.github/workflows/deploy.yml`). URL: `https://<user>.github.io/<repo>/`.

**Netlify (ohne Git):** `npm run build`, dann den Ordner `dist/` auf
<https://app.netlify.com/drop> ziehen.

Die App nutzt relative Pfade und Hash-Routing, läuft also in jedem Unterordner.

Auf dem Handy: Seite öffnen → „Zum Startbildschirm hinzufügen“. Danach
startet evnly wie eine App und funktioniert ohne Netz.

## Architektur

```
src/domain/   reine Logik, ohne React, vollständig getestet
  types.ts       Datenmodell (Player, Match, Event, Plan)
  state.ts       computeState(match, now): alles wird aus dem Event-Log berechnet
  plan.ts        Wechselplan-Algorithmus, Neuplanung, Fälligkeit
  suggest.ts     Live-Vorschläge, Planeintrag → Events
  formation.ts   Formationen & Positionen
  report.ts      Teilen-Text, Saisonstatistik
src/db/        IndexedDB (idb)
src/store.tsx  App-Zustand; jedes Event wird sofort gespeichert
src/screens/   Start, Kader, Vorbereitung, Spiel, Auswertung, Historie, Saison
scripts/gen-icons.mjs   erzeugt alle Icons aus design/evnly.svg (npm run icons)
```

**Zeitmessung:** Die Uhr zählt nie selbst hoch. Gespeichert werden nur Events
mit Zeitstempel (`clock_start`, `clock_stop`, `half_end`, `sub`, `swap`,
`goal`, `unavailable` …). Spielzeiten = Summe der Intervalle, in denen die Uhr
lief und das Kind auf dem Feld stand. Dadurch stimmt alles nach Sperren,
Hintergrund, Reload oder Absturz. **Rückgängig** entfernt einfach die letzte
Aktion (Event-Gruppe) aus dem Log.

**Faire Soll-Zeit (Ampel):** In jedem laufenden Intervall bekommt jedes
*verfügbare* Kind `Dauer × Plätze / verfügbare Kinder` gutgeschrieben.
Abweichung ≤ 2 min grün, ≤ 4 min gelb, sonst rot. TW-Minuten zählen als Spielzeit.

**Wechselplan:** gierig je Zeitpunkt: Wer am wenigsten gespielt hat, kommt rein,
wer am meisten gespielt hat, geht raus. Dabei gelten eine Mindestzeit am Stück
und die Lieblingspositionen. Der TW wechselt nur zur Halbzeit. Im Spiel
werden ungültige Planwechsel (Verletzung, schon getauscht) automatisch durch
den nächstbesten ersetzt. Zur Halbzeit kann der Plan mit den echten Zeiten neu
berechnet werden.
