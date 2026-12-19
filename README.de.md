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
- **Videos aus dem Netz laden** (Administratoren): die Adresse einer Videodatei oder einer Seite eines Videoportals einfügen, und dein Server lädt sie direkt in den Ordner, auch bei geschlossener Seite. Ankommen tut nur ein echtes Video ab 5 MB; ein misslungener Download hinterlässt nichts. Für Videos, die man nur angemeldet sieht, einmal den Login des Portals unter *Portal-Logins* speichern (siehe [die Browser-Erweiterung](ANLEITUNG.md#-browser-erweiterung-cookiestxt)). Braucht CryptBridge ab 0.18.0.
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

## Voraussetzungen

PHP 7.4 oder neuer mit `pdo_sqlite` und `openssl` (auf fast jedem Webspace) und ein [CryptBridge](https://github.com/burnersen/CryptBridge)-Linux-Server ab Version 0.17.0 mit seinen Tresoren. Schneiden und Umwandeln brauchen ffmpeg auf diesem Server; CryptBridge installiert es. Laden aus dem Netz braucht CryptBridge ab 0.18.0 (mit yt-dlp für Videoportale, das es installiert). Apache liest die mitgelieferten `.htaccess`. Unter nginx den Zugriff auf `app/` und `data/` in den Servereinstellungen sperren. HTTPS dringend empfohlen.

## 📖 Mehr

**[Ausführliche Anleitung](ANLEITUNG.md):** die zwei Wege, was abspielt, Sicherheit, die Browser-Erweiterung für cookies.txt und wo die Dateien liegen.

## Lizenz

AGPL-3.0-only, siehe [LICENSE](LICENSE). Wer eine geänderte Fassung für andere übers Netz betreibt, muss ihnen den Quelltext anbieten. Alles Weitere steht in der [englischen README](README.md).
