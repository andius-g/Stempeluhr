# ⏱️ Stempeluhr & Wochenübersicht (v2.1.2)

Offline-fähige **Progressive Web App (PWA)** zur Erfassung von Arbeitszeiten, Pausen, Gleitzeitsaldo und Monatsnachweisen – optimiert für Smartphone-Touch und statisches Hosting (z. B. GitHub Pages).

---

## ✨ Funktionen

- **Start-Screen & 4-Wege-Wischsteuerung:** Schnelles Ein- und Ausstempeln (*Kommen* / *Gehen* inkl. snappy Feierabend-Orb), Statusanzeige, rotierende Sprüche, Hintergrund-Scribbles (auf Startscreen & allen Ansichten) sowie optionale Live-Widgets (*Sollzeit-Pille* & *Pausenwächter* für >06:29:59 / >09:44:59).
- **Tagesansicht („Uhr“):** Manuelle Erfassung und Korrektur mehrerer Zeitblöcke (`K` / `G` im Format `hh:mm` mit Plausibilitätsprüfung & automatischer Anrechnung ausgestempelter Pausen), Raucherpausen-Zähler sowie Netto- und Saldo-Berechnung.
- **Wochenübersicht & GLZ-Ampel:** Wochenansicht (Mo–So) mit KW-Navigation, Tages-Editor (*Arbeit*, *Urlaub*, *Krank*, *Feiertag*, *Frei*), Feiertagserkennung (Niedersachsen) und GLZ-Ampelkonto (GBV § 5).
- **Design & Tastatur:** Stufenlose OKLCH-Farbharmonie (Triade `0° / +120° / +240°`), klassisches oder asymmetrisches Design, wählbares App-Icon (*Blau* / *Rosé*), Push-Pausenvorwarnung sowie ausgelagerte App- oder System-Zahlentastatur.
- **Offline, Backup & PDF:** Lokale Datenspeicherung (`localStorage`), validiertes JSON-Backup/Restore und DIN-A4-Monats-PDF-Export (komplett offline mit lokalem, on-demand geladenem `jsPDF`).

---

## 📁 Dateien

```text
├── index.html                  # Hauptstruktur & Views
├── styles.css                  # Layout, OKLCH-Farbharmonie & Design-Modi
├── app.js                      # Kernlogik (Stempeln, Wochenansicht, GLZ, Gesten)
├── keypad.js                   # Modul: Zahlentastatur & Uhrzeit-Validierung
├── phrases.js                  # Modul: Begrüßungs- und Abschiedssprüche
├── scribbles.js                # Modul: 32 SVG-Hintergrundmotive
├── holidays-nds.js             # Modul: Feiertage Niedersachsen (dynamisch)
├── pdf-export.js               # Modul: DIN-A4-Monatsübersicht (jsPDF)
├── jspdf.umd.min.js            # Lokales jsPDF-Bundle (v4.2.1, Lazy-Load)
├── sw.js                       # Service Worker für Offline-Caching
├── manifest*.json              # PWA-Manifeste (Blau / Rosé)
└── favicon*.png                # App-Icons
```