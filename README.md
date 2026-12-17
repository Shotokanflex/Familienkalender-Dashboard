# Familienkalender

Gemeinsamer Familienkalender als installierbare Web-App für PC, iPhone, iPad, Android und einen Küchen-Bildschirm.
Läuft ohne Claude: die App liegt auf GitHub Pages, Anmeldung und Daten liegen in Google Firebase (kostenloser Tarif).

## Was die App kann

- Übersicht (Dashboard) mit Heute, den nächsten 7 Tagen, Geburtstagen, Zielen und Monatsstatistik, im Glas-Look über wechselnden eigenen Fotos
- Monatsansicht mit Kategorien (Familie, Freizeit, Sport, Arzt, Geburtstag, Arbeit …) in eigenen Farben, Filter nach Kategorie und Person
- Termine mit Uhrzeit oder ganztägig, Wiederholung (wöchentlich, 14-täglich, monatlich, jährlich), Notiz, Rückgängig beim Löschen
- „Aus Nachricht“: Text aus WhatsApp oder Mail einfügen, die App erkennt Datum, Uhrzeit und Art. Auf Android auch über Teilen → Kalender
- Seite „Persönlich“: private Termine (nur für dich sichtbar), Aufgaben, Notizen und Ziele
- Kontakte (gemeinsam) mit Telefon, E-Mail, Adresse, Notiz und Geburtstag; Geburtstage erscheinen jedes Jahr im Kalender, mit Alter
- Wetter auf der Übersicht (Open-Meteo, ohne Anmeldung), Ort in den Einstellungen
- Ziele: Training pro Woche (zählt Termine einer Kategorie) und Messwerte wie Gewicht mit Verlauf. Ziele sind privat je Person
- Küchen-Modus: Vollbild, große Uhr, Bildschirm bleibt an, dimmt nach einer einstellbaren Zeit, geht nach 2 Minuten ohne Bedienung zurück zur Übersicht
- Funktioniert offline; Änderungen werden übertragen, sobald wieder Netz da ist
- Gesetzliche Feiertage in Deutschland (bundesweit)

## Einrichtung (einmalig, ca. 15 Minuten)

### 1. Firebase-Projekt anlegen
1. Auf https://console.firebase.google.com mit einem Google-Konto anmelden, **Projekt hinzufügen**, Name z. B. `familienkalender`. Google Analytics kann aus bleiben.
2. Links **Build → Authentication → Jetzt starten**. Unter *Anmeldemethode* **E-Mail/Passwort** aktivieren und speichern.
3. Links **Build → Firestore Database → Datenbank erstellen**. Standort `eur3 (europe-west)` oder `europe-west3 (Frankfurt)`, im **Produktionsmodus** starten.
4. In Firestore auf den Reiter **Regeln** gehen, den Inhalt durch den Inhalt der Datei [`firestore.rules`](firestore.rules) ersetzen und **Veröffentlichen**.
5. Oben links auf das Zahnrad → **Projekteinstellungen**. Unten bei *Meine Apps* auf das Web-Symbol `</>` klicken, Spitzname `Kalender`, Hosting **nicht** anhaken, **App registrieren**.
6. Es erscheint ein Block `const firebaseConfig = { apiKey: "...", authDomain: "...", projectId: "...", ... }`. Diese Werte werden in `docs/config.js` eingetragen (sie sind nicht geheim; die Daten schützen die Regeln aus Schritt 4).
7. **Authentication → Einstellungen → Autorisierte Domains → Domain hinzufügen**: `DEIN-GITHUB-NAME.github.io`.

### 2. Veröffentlichen
Die App liegt im Ordner `docs/`. GitHub Pages: *Settings → Pages → Branch `main`, Ordner `/docs`*. Die Adresse ist dann `https://DEIN-GITHUB-NAME.github.io/familienkalender-dashboard/`.

### 3. Auf den Geräten installieren
- **PC (Chrome oder Edge):** Adresse öffnen, in der Adressleiste auf das Installieren-Symbol klicken. Die App bekommt ein eigenes Fenster und ein Symbol im Startmenü.
- **iPhone/iPad:** Adresse in **Safari** öffnen → Teilen-Knopf → **Zum Home-Bildschirm**.
- **Samsung/Android:** Adresse in **Chrome** öffnen → Menü ⋮ → **App installieren**. Danach erscheint „Kalender“ auch im Teilen-Menü von WhatsApp.

### 4. Familie verbinden (Felix, Lara, Lion)
1. Die erste Person registriert sich und tippt **Neuen Familienkalender anlegen**.
2. Bei „Wer bist du?“ wählt jede Person ihren Namen. In **Einstellungen** steht ein Einladungscode, mit **Einladung senden** geht er per WhatsApp raus.
3. Alle anderen registrieren sich mit eigener E-Mail und tippen den Code bei **Beitreten** ein (oder öffnen den Einladungslink).

### 5. Küchen-Bildschirm
Empfohlen: Android-Tablet (11–13 Zoll) an einer Wandhalterung mit Dauerstrom und der App **Fully Kiosk Browser**.
1. Auf dem Tablet anmelden (eigenes Konto oder eines der Familie) und in **Einstellungen → Dieses Gerät** „Küchen-Bildschirm“ anhaken.
2. In Fully Kiosk die Start-Adresse `https://DEIN-GITHUB-NAME.github.io/familienkalender-dashboard/#kueche` eintragen, *Bildschirm anlassen* und ggf. *Bewegungserkennung* einschalten.

Ohne Fully Kiosk geht es auch mit der installierten App im Vollbild; dann regelt das Tablet selbst, wann der Bildschirm ausgeht.

## Entwicklung
```
npm install
npm run build   # baut src/ → docs/app.js
```
Nach Änderungen an den App-Dateien in `docs/sw.js` die `VERSION` erhöhen, damit installierte Apps das Update laden.
