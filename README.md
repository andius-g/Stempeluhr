# ⏱️ Stempeluhr & Wochenübersicht (v2.0.6)

Offline-fähige **Progressive Web App (PWA)** zur Erfassung von Arbeitszeiten, Pausen, Gleitzeitsaldo und Monatsnachweisen – optimiert für Smartphone-Touch und statisches Hosting (z. B. GitHub Pages)[span_0](start_span)[span_0](end_span).

---

## ✨ Funktionen

- **Start-Screen & 4-Wege-Wischsteuerung:** Schnelles Ein- und Ausstempeln (*Kommen* / *Gehen* inkl. Feierabend-Orb), Statusanzeige, rotierende Sprüche, Hintergrund-Scribbles sowie optionale Live-Widgets (*Sollzeit-Pille* & *Pausenwächter*)[span_1](start_span)[span_1](end_span).
- **Tagesansicht („Uhr“):** Manuelle Erfassung und Korrektur mehrerer Zeitblöcke (`K` / `G` im Format `hh:mm` mit Plausibilitätsprüfung), Raucherpausen-Zähler sowie Netto- und Saldo-Berechnung[span_2](start_span)[span_2](end_span).
- **Wochenübersicht & GLZ-Ampel:** Wochenansicht (Mo–So) mit KW-Navigation, Tages-Editor (*Arbeit*, *Urlaub*, *Krank*, *Feiertag*, *Frei*), Feiertagserkennung (Niedersachsen 2026–2028) und GLZ-Ampelkonto (GBV § 5)[span_3](start_span)[span_3](end_span).
- **Design & Tastatur:** Stufenlose Farbharmonie, klassisches oder asymmetrisches Design, wählbares App-Icon (*Blau* / *Rosé*), Push-Pausenvorwarnung sowie ausgelagerte App- oder System-Zahlentastatur[span_4](start_span)[span_4](end_span).
- **Offline, Backup & PDF:** Lokale Datenspeicherung (`localStorage`), JSON-Backup/Restore und DIN-A4-Monats-PDF-Export[span_5](start_span)[span_5](end_span).

---

## 📁 Dateien

```text
├── index.html            # Hauptstruktur & Views
├── styles.css            # Layout, Farbharmonie & Design-Modi
├── app.js                # Kernlogik (Stempeln, Wochenansicht, GLZ, Gesten)
├── keypad.js             # Modul: Zahlentastatur & Uhrzeit-Validierung
├── phrases.js            # Modul: Begrüßungs- und Abschiedssprüche
├── scribbles.js          # Modul: 32 SVG-Hintergrundmotive
├── holidays-nds.js       # Modul: Feiertage Niedersachsen (2026–2028)
├── pdf-export.js         # Modul: DIN-A4-Monatsübersicht (jsPDF)
├── sw.js                 # Service Worker für Offline-Caching
├── manifest*.json        # PWA-Manifeste (Blau / Rosé)
└── favicon*.png          # App-Icons