<!-- German README (09, D13): the English README.md comes first and is the reference. -->
<div align="center">

# vault-player

### Deine verschlüsselten Cloud-Filme, in jedem Browser

**Ein Web-Player für die Tresore eines [CryptBridge](https://github.com/burnersen/CryptBridge)-Linux-Servers: anmelden, Tresor öffnen, abspielen, am PC und auf dem iPhone. Administratoren verwalten außerdem Dateien, schneiden Filme und machen aus MKV ein MP4.** Reines PHP, eine Datei zum Installieren, läuft auf einfachem Webspace oder direkt auf dem Server.

[![CI](https://github.com/burnersen/vault-player/actions/workflows/ci.yml/badge.svg)](https://github.com/burnersen/vault-player/actions/workflows/ci.yml)
[![PHP 7.4+](https://img.shields.io/badge/PHP-7.4%2B-777BB4?logo=php&logoColor=white)](#voraussetzungen)
[![Lizenz: AGPLv3](https://img.shields.io/badge/Lizenz-AGPLv3-blue)](#lizenz)
[![Ko-fi](https://img.shields.io/badge/Ko--fi-Unterst%C3%BCtze%20mich-FF5E5B?logo=kofi&logoColor=white)](https://ko-fi.com/burnersen)

**[⬇️ Neuestes Release](https://github.com/burnersen/vault-player/releases/latest)** · **[☕ Spendier mir einen Kaffee](https://ko-fi.com/burnersen)**

[English](README.md) · **Deutsch**

*Kostenlos für alle, privat und im Beruf. Open Source unter der [AGPLv3](#lizenz).*

</div>

> 💜 **Gefällt dir vault-player?** Ein ⭐ auf GitHub ist die einfachste Art, mir das zu sagen. Sterne sind der Weg, über den andere kleine Projekte wie dieses finden. Oder [erzähl mir, wofür du es nutzt](https://github.com/burnersen/vault-player/issues/new), ich lese jede Nachricht.

---

## ⚡ 30 Sekunden, ohne Anleitung

1. `vault-player-install.php` aus dem [neuesten Release](https://github.com/burnersen/vault-player/releases/latest) herunterladen.
2. In einen leeren Ordner deines Webspace hochladen und im Browser öffnen.
3. "Jetzt installieren" klicken, dann das erste Konto anlegen. Es ist der Administrator.
4. Auf dem CryptBridge-Server `sudo cryptbridge player add` ausführen, die Adresse dieses Web-Players eintippen und den angezeigten Kopplungscode unter *Menü > Server > Server hinzufügen* einfügen. Deine Tresore erscheinen sofort.

Ein Update geht genauso: den neuen Installer in denselben Ordner laden und öffnen. Deine Daten bleiben unangetastet.

## ✨ Was es kann

- **Spielt deine Filme im Browser**, direkt von deinem CryptBridge-Server: keine App, kein Download, kein Film läuft über den Webspace. Sofort an jede Stelle springen, Vollbild, Bild im Bild.
- **Eine App auf jedem Gerät (PWA)**: *Menü > Als App installieren* legt sie auf den Home-Bildschirm des Handys oder, in Chrome und Edge, in ein eigenes Fenster am Desktop, mit eigenem Symbol, ohne die Leisten des Browsers. Braucht https.
- **Auch auf iPhone und iPad**: gemacht für kleine Bildschirme und Touch, spielt in der Seite, lässt sich auf den Home-Bildschirm legen. Sagt klar, wenn eine Datei dort nicht läuft (MKV, AC-3-Ton), und macht mit einem Klick ein MP4 daraus.
- **Weiterschauen**: jedes Konto merkt sich, wo es aufgehört hat, auf jedem Gerät; die Startseite zeigt die angefangenen Filme; ab 90 % gilt ein Film als gesehen und verschwindet aus der Liste. Einen nimmst du mit seinem × raus, oder du klappst die ganze Reihe weg.
- **Wie ein Dateimanager**: eine Zeile *Hoch zu …* steht immer über den Dateien und bleibt beim Scrollen sichtbar. Am Desktop: Pfeiltasten durch die Liste, Enter öffnet, Rücktaste oder Alt+↑ geht einen Ordner hoch, `/` springt in die Suche.
- **Suche**: Teile eines Namens reichen, in der Reihenfolge, in der du sie tippst; Groß und klein, Akzente und Punkte sind egal (`break bad` findet `Breaking.Bad.S01E01.mkv`). In diesem Ordner, oder mit einem Klick durch den **ganzen Tresor** mit allen Unterordnern (ganz oben auf einem Server durch alle seine Tresore): Ordner oben, sortiert wie ein Ordner, jeder Treffer mit seinem Ordner. Player schließen oder zurück drücken, und die Treffer sind noch da; *Ordner öffnen* im Player springt dorthin, wo die Datei liegt.
- **Untertitel** neben dem Film (`Film.srt`, `Film.vtt`, `Film.de.srt`) erscheinen von selbst.
- **Videos aus dem Netz laden** (Administratoren): die Adresse einer Videodatei oder einer Seite eines Videoportals einfügen, und dein Server lädt sie direkt in den Ordner, auch bei geschlossener Seite. Ankommen tut nur ein echtes Video ab 5 MB; ein misslungener Download hinterlässt nichts. Für Videos, die man nur angemeldet sieht, einmal den Login des Portals unter *Portal-Logins* speichern (siehe [die Browser-Erweiterung](#-browser-erweiterung-cookiestxt)). Braucht CryptBridge ab 0.18.0.
- **Ordner so, wie du sie magst**: Liste, kompakte Tabelle oder große Kacheln, sortiert nach Name, Datum, Größe oder Dateityp; Ordner bleiben oben und "Folge 2" kommt vor "Folge 10". Jedes Gerät merkt sich deine Wahl.
- **Zwei Arten von Konten**: Nutzer schauen nur; Administratoren legen auch Ordner an, benennen um, verschieben, laden hoch (große Dateien in Teilen, ein abgebrochener Upload macht dort weiter, wo er stand) und löschen.
- **Du bestimmst, was jedes Konto sieht**: Ordner und einzelne Filme pro Konto anhaken, alles was es gibt oder nichts. Wie im Dateimanager in einen Ordner gehen und einzelne Unterordner oder Filme weglassen; jeder Ordner zeigt, ob er frei, teilweise frei oder verborgen ist. Ein angehakter Ordner bringt seine Filme mit, auch neue; ein Ordner, der später entsteht, bleibt verborgen, bis du ihn anhakst. Umbenennen und Verschieben behalten die Haken. Neue Konten sehen nichts, bis du es festlegst.
- **Löschen ist endgültig, deine Cloud behält eine Kopie**: ab CryptBridge 0.19.0 entfernt *Löschen* Dateien und Ordner sofort (zweimal tippen oder drücken, oder eine Rückfrage im Menü); Clouds wie pCloud behalten sie eine Weile in ihrem eigenen Papierkorb, dort holst du sie zurück. *Neu einlesen* in einem Ordner lässt den Server ihn frisch aus der Cloud lesen, so taucht eine zurückgeholte Datei sofort auf. Eine Datei, die der Server noch in die Cloud hochlädt, ist in der Liste markiert; Umbenennen, Verschieben oder Löschen geht, sobald das fertig ist. Was noch im alten Papierkorb eines Tresors liegt, lässt sich unter *Papierkorb* zurückholen oder leeren; mit einem älteren CryptBridge verschiebt Löschen wie bisher dorthin, mit *Rückgängig* für 10 Sekunden.
- **Filme schneiden ohne Qualitätsverlust**: Teile zum Behalten oder Entfernen markieren und auf einer Leiste unter dem Film sehen (Grün bleibt, Rot fliegt raus, Ränder ziehen, Tippen springt hin), der Server schneidet mit ffmpeg (ohne neu zu kodieren, in Sekunden) und speichert `Film-cut.mp4`; das Original kann gleich in den Papierkorb. **MKV zu MP4** genauso mit einem Klick.
- **Spielt deine Filme im Browser mit großer Leiste**: Zeitleiste, 10 Sekunden zurück und vor, vorherige und nächste Datei im Ordner, Ton, Lautstärke, Tempo, Untertitel, Bild im Bild, Vollbild. Am Desktop auch mit Tasten: Leertaste, ← →, ↑ ↓, M, F, C, < >, N und P, und 1 bis 9 springen auf 10 bis 90 % des Films; Lautstärke, Tempo und die Sprache der Untertitel merkt sich das Gerät. Ein Tipp auf die Zeit zeigt die Restzeit oder die Uhrzeit, zu der der Film endet.
- **Komfort im Player, alles freiwillig** (*Optionen* in der Leiste, aus, bis du es einschaltest): die nächste Datei im Ordner von selbst abspielen (mit 8 Sekunden zum Abbrechen), ein Doppeltipp links oder rechts auf den Film springt am Handy und Tablet 10 Sekunden, nach einer Pause von über einer Minute geht es 3 Sekunden früher weiter, und ein Einschlaf-Timer pausiert nach 15 bis 90 Minuten oder am Ende der Datei. Auf dem Sperrbildschirm, im Kontrollzentrum, mit Kopfhörern und Medientasten siehst du die Datei und kannst pausieren und springen. In der Bildansicht wechselt ein Wischen zum Bild davor oder danach.
- **Mist gleich im Player aussortieren**: zweimal *Löschen* (oder zweimal Entf) löscht den Film, und der nächste startet.
- **Dateien verwalten überall**: Administratoren benennen um, verschieben und löschen auch in den Treffern einer Suche, mehrere auf einmal (*Mehrere auswählen*) und mit zweimal Entf.
- **Mehrere Server** in einem Web-Player, Deutsch oder Englisch, hell, dunkel oder schwarz (reines Schwarz für OLED-Bildschirme), oder wie das System, jederzeit umschaltbar mit einem Knopf in der Leiste. Der ganze Web-Player folgt der Wahl: Seiten, Einstellungen, der Player, das Schneiden.
- **Deine Daten bleiben deine:** nichts wird von fremden Servern geladen, kein Tracking. Der Browser spricht nur mit diesem Web-Player und mit deinem eigenen CryptBridge-Server.

## 🖥️ Zwei Wege

| | Auf deinem Webspace | Direkt auf dem CryptBridge-Server |
|---|---|---|
| Adresse | zum Beispiel `https://player.example.org` | `https://dein-server` |
| Du brauchst | Webspace mit PHP 7.4+ und pdo_sqlite | nichts weiter |
| Installieren | `vault-player-install.php` hochladen und öffnen | `sudo cryptbridge player web` auf dem Server |
| Koppeln | `sudo cryptbridge player add` auf dem Server, Code einfügen | entfällt, koppelt sich selbst |
| Update | neuen Installer hochladen | `sudo cryptbridge player web` noch einmal |

**Auf dem Server selbst** lädt der Befehl das neueste Release (geprüft gegen `SHA256SUMS.txt`), installiert PHP-FPM und stellt den Web-Player unter `https://dein-server/.web/` bereit; ein Browser, der `https://dein-server` öffnet, landet dort, Video-Player wie Infuse nutzen weiter WebDAV unter derselben Adresse. Lege gleich nach dem Befehl das erste Konto an: das erste Konto ist der Administrator.

## ▶️ Was abspielt

Das entscheidet der Browser. Als Faustregel:

| | Chrome, Edge (PC, Android) | Firefox | Safari (Mac), jeder Browser auf iPhone und iPad |
|---|---|---|---|
| MP4 / MOV mit H.264 | ✅ | ✅ | ✅ |
| MP4 mit H.265 (HEVC) | ✅ (mit Hardware-Unterstützung) | ✅ unter Windows mit Hardware-Unterstützung | ✅ |
| AV1, VP9, WebM | ✅ | ✅ | ✅ auf neueren Geräten |
| MKV | ✅ | ✅ | ❌ in MP4 umwandeln |
| AC-3- / DTS-Ton | ❌ meist | ❌ | AC-3 ✅, DTS ❌ |

Bevor ein Film startet, prüft der Player die Datei und sagt, welchen Teil dein Browser nicht abspielen kann. *Mehr Details* unter dem Film zeigt die Datei (Größe, Länge, Bitrate), das Bild (Codec, Profil, Auflösung, Bildrate, 8 oder 10 Bit, HDR), jede Tonspur (Codec, 5.1 oder Stereo, Sprache, Name) und die Untertitel; Bildrate, HDR und Abtastrate brauchen CryptBridge 0.19.0 oder neuer. *In MP4 umwandeln* lässt das Bild, wie es ist, und wandelt nur Ton, den der Browser nicht kann, in AAC.

## 🔒 Sicherheit

- **Der Web-Player kennt kein Passwort deines Servers.** Beim Koppeln bekommt er einen eigenen Schlüssel (verschlüsselt mit dem Geheimnis dieser Installation gespeichert). Damit stellt er für das angemeldete Konto Pässe aus: 6 Stunden zum Schauen, 15 Minuten zum Ändern. Der Browser zeigt sie dem Server, der jede Anfrage prüft.
- **Was ein Konto nicht bekommen hat, erreicht es nicht**: seine Pässe tragen die Liste seiner Ordner, und der Server selbst lehnt alles andere ab, auch wenn jemand ihn direkt statt über die Seite fragt. Ein zurückgenommener Ordner verschwindet aus offenen Seiten innerhalb von 15 Minuten.
- **Dateien ändern braucht zwei Ja**: ein Administratorkonto hier **und** eine Kopplung, die es auf dem Server erlaubt (`sudo cryptbridge player admin ADRESSE off` macht diesen Web-Player sofort schreibgeschützt).
- Der Server antwortet nur gekoppelten Seiten, zählt gefälschte Pässe für fail2ban wie falsche Passwörter, zeigt nie etwas außerhalb seiner Tresore (auch nicht über Links) und entfernt die Pässe aus seinem Protokoll.
- Passwörter liegen nur als `password_hash`, Sitzungen nur als Prüfsumme ihres Tokens. Eine Bremse verlangsamt jeden, der Passwörter rät.
- Jede Änderung braucht das Token der Sitzung. Die Seiten führen nur ihre eigenen Skripte aus (strenge Content-Security-Policy, die deine Server nennt und sonst nichts).
- Filme und Downloads kommen direkt von deinem Server über eine unterschriebene Adresse (HMAC-SHA256 mit dem Schlüssel der Kopplung, nicht zu fälschen und nicht zu erraten). Die Adresse eines Downloads öffnet nur diese eine Datei; in der iPhone App gilt der Link, den du an Safari gibst, 30 Minuten.
- Alles Geheime liegt in `data/`, von außen gesperrt.

## 🍪 Browser-Erweiterung: cookies.txt

Für die *Portal-Logins* braucht der Server den Login eines Videoportals als `cookies.txt`. Die kleine Erweiterung von vault-player macht sie mit einem Klick, für die Seite des Tabs, auf dem du bist, und schickt nichts irgendwohin: du lädst die Datei selbst unter *Menü > Portal-Logins*.

- **Chrome, Edge**: `vault-player-cookies-chromium.zip` aus dem [neuesten Release](https://github.com/burnersen/vault-player/releases/latest) laden, entpacken, `chrome://extensions` öffnen, *Entwicklermodus* an, *Entpackte Erweiterung laden*, den Ordner wählen.
- **Firefox**: `vault-player-cookies-firefox.xpi` aus dem Release (von Mozilla signiert) öffnet sich mit einem Klick. Fehlt sie im Release, lädt `vault-player-cookies-firefox.zip` unter `about:debugging` bis zum nächsten Neustart.
- Beim Installieren fragt der Browser nach Zugriff auf die Webseiten: die Erweiterung braucht ihn, um die Cookies der Seite zu lesen, auf der du bist (sie liest sie nur, wenn du auf ihr Symbol klickst, und schickt nichts irgendwohin).
- Dann: beim Portal anmelden, auf das Keks-Symbol klicken, *cookies.txt speichern* oder *Als Text kopieren*. Das Fenster zeigt den Text auch selbst, zum Kopieren von Hand. Die Datei ist wie ein Passwort: nach dem Laden löschen.
- Jeder andere Exporter im Netscape-Format geht auch, zum Beispiel "Get cookies.txt LOCALLY".

## 📁 Wo die Dateien liegen

| Was | Wo |
|---|---|
| Programm | `index.php` und `app/` (jedes Update ersetzt sie) |
| Daten, Einstellungen, Datenbank | `data/` (fasst ein Update nie an; bitte sichern): Konten, gekoppelte Server, wo jeder beim Schauen stehen geblieben ist |
| Protokoll | `data/logs/app.log`, höchstens 2 MB, drei ältere Teile bleiben |

## Voraussetzungen

PHP 7.4 oder neuer mit `pdo_sqlite` und `openssl` (auf fast jedem Webspace) und ein [CryptBridge](https://github.com/burnersen/CryptBridge)-Linux-Server ab Version 0.17.0 mit seinen Tresoren. Schneiden und Umwandeln brauchen ffmpeg auf diesem Server; CryptBridge installiert es. Laden aus dem Netz braucht CryptBridge ab 0.18.0 (mit yt-dlp für Videoportale, das es installiert). Apache liest die mitgelieferten `.htaccess`. Unter nginx den Zugriff auf `app/` und `data/` in den Servereinstellungen sperren. HTTPS dringend empfohlen.

## Lizenz

AGPL-3.0-only, siehe [LICENSE](LICENSE). Wer eine geänderte Fassung für andere übers Netz betreibt, muss ihnen den Quelltext anbieten. Alles Weitere steht in der [englischen README](README.md).
