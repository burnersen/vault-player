<div align="center">

# vault-player

### Your encrypted cloud films, in any browser

**A web player for the vaults of a [CryptBridge](https://github.com/burnersen/CryptBridge) Linux server: sign in, open a vault, play, on the PC and the iPhone. Administrators also manage files, cut films and turn MKV into MP4.** Plain PHP, one file to install, runs on simple web space or right on the server.

[![CI](https://github.com/burnersen/vault-player/actions/workflows/ci.yml/badge.svg)](https://github.com/burnersen/vault-player/actions/workflows/ci.yml)
[![PHP 7.4+](https://img.shields.io/badge/PHP-7.4%2B-777BB4?logo=php&logoColor=white)](#-requirements)
[![License: AGPLv3](https://img.shields.io/badge/License-AGPLv3-blue)](#-license)
[![Ko-fi](https://img.shields.io/badge/Ko--fi-Support%20me-FF5E5B?logo=kofi&logoColor=white)](https://ko-fi.com/burnersen)

**[⬇️ Download the latest release](https://github.com/burnersen/vault-player/releases/latest)** · **[☕ Buy me a coffee](https://ko-fi.com/burnersen)**

**English** · [Deutsch](README.de.md)

*Free for everyone, at home or at work. Open source under the [AGPLv3](#-license).*

</div>

> 💜 **Using vault-player and happy with it?** A ⭐ on GitHub is the easiest way to let me know,
> and it does more than you'd think: stars are how other people find small projects like this one. Or
> [tell me what you use it for](https://github.com/burnersen/vault-player/issues/new), I read every message.
> Thanks for being here!

---

## ⚡ 30 seconds, no manual

1. Download `vault-player-install.php` from the [latest release](https://github.com/burnersen/vault-player/releases/latest).
2. Upload it into an empty folder of your web space and open it in the browser.
3. Click "Install now", then create the first account. It is the administrator.
4. On your CryptBridge server run `sudo cryptbridge player add`, type the address of this web player and paste the pairing code it shows into *Menu > Servers > Add a server*. Your vaults appear at once.

An update works the same way: upload the new installer into the same folder and open it. Your data stays untouched.

## ✨ What it does

- **Plays your films in the browser**, straight from your CryptBridge server: no app, no download, no film goes through the web space. A big bar under the film: time line, 10 seconds back and ahead, previous and next file of the folder, sound, volume, speed, subtitles, picture in picture, full screen. On the desktop the keys too: Space, ← →, ↑ ↓, M, F, C, < >, N and P, and 1 to 9 jump to 10 to 90 % of the film; volume, speed and the subtitle language stay on the device. A tap on the time shows the time left or the time the film ends.
- **Comfort in the player, all optional** (*Options* in the bar, off until you switch them on): play the next file of the folder by itself (with 8 seconds to cancel), a double tap on the left or right of the film skips 10 seconds on phones and tablets, after a pause of more than a minute the film goes on 3 seconds earlier, and a sleep timer pauses after 15 to 90 minutes or at the end of the file. On the lock screen, in the Control Center, with headphones and media keys you see the file and can pause and skip. In the picture viewer a swipe goes to the picture before or after.
- **Throw out what is bad, right in the player**: *Delete* twice (or Delete twice on the keyboard) deletes the film and the next one starts.
- **An app on every device (PWA)**: *Menu > Install as app* puts it on the home screen of the phone or, in Chrome and Edge, into a window of its own on the desktop, with its own icon, without the bars of the browser. Needs https.
- **On the iPhone and iPad too**: made for small screens and touch, plays inline, can be added to the home screen. It tells you plainly when a file cannot play there (MKV, AC-3 sound) and turns it into MP4 with one click.
- **Continue watching**: every account remembers where it stopped, on every device; the start page lists the films you have not finished; past 90 % a film counts as seen and leaves the list. Take one out with its ×, or fold the whole row away.
- **Like a file manager**: a row *Up to …* always sits over the files and stays in sight while you scroll. On the desktop: arrow keys through the list, Enter opens, Backspace or Alt+↑ goes one folder up, `/` jumps into the search.
- **Search**: parts of a name are enough, in the order you type them; case, accents and dots do not matter (`break bad` finds `Breaking.Bad.S01E01.mkv`). In this folder, or with one click through the **whole vault** with all subfolders (at the top of a server through all its vaults): folders on top, sorted like a folder, each hit with its folder. Close the player or press back, and the hits are still there; *Open the folder* in the player goes to where the file lies.
- **Subtitles** next to the film (`Film.srt`, `Film.vtt`, `Film.de.srt`) are shown by themselves.
- **Load videos from the internet** (administrators): paste the address of a video file or of a page of a video portal, and your server loads it straight into the folder, also with the page closed. Only a real video of at least 5 MB arrives; a failed download leaves nothing behind. For videos you only see when logged in, save the portal's login once under *Portal logins* (see [the browser extension](MANUAL.md#-browser-extension-cookiestxt)). Needs CryptBridge 0.18.0 or newer.
- **Your folders your way**: list, compact table or big tiles, sorted by name, date, size or type; folders stay on top and "Episode 2" comes before "Episode 10". Every device keeps your choice.
- **Two kinds of accounts**: users only watch; administrators also create folders, rename, move, upload (large files in parts, an interrupted upload goes on where it stopped) and delete, also in the hits of a search, several at once (*Choose several*) and with Delete pressed twice.
- **You decide what every account sees**: tick folders and single films per account, everything there is or nothing. Go into a folder as in the file manager and leave single subfolders or films out; every folder shows whether it is shared, partly or hidden. A ticked folder brings its films along, also new ones; a folder made later stays hidden until you tick it. Renaming or moving keeps the ticks. New accounts see nothing until you choose.
- **Deleting is for good, your cloud keeps a copy**: from CryptBridge 0.19.0 on, *Delete* removes files and folders at once (twice to tap or press, or a question in the menu); clouds like pCloud keep them in their own trash for a while, from where you restore them. *Read afresh* in a folder makes the server read it fresh from the cloud, so a restored file shows up at once. A file the server still uploads to the cloud says so in the list; renaming, moving or deleting it waits until it is done. What is still in the old trash of a vault can be restored or emptied under *Trash*; with an older CryptBridge, deleting moves into that trash as before, with *Undo* for 10 seconds.
- **Cut films without loss of quality**: mark the parts to keep or to remove and see them on a bar under the film (green stays, red goes, drag the edges, tap to jump), the server cuts them with ffmpeg (no re-encoding, done in seconds) and saves `Film-cut.mp4`; the original can go to the trash right away. **MKV to MP4** in one click the same way.
- **Several servers** in one web player, and German or English, light, dark or black (pure black for OLED screens), or like the system, switchable at any time with one button in the bar. The whole web player follows the choice: pages, settings, the player, cutting.
- **Your data stays yours:** nothing is loaded from other servers, no tracking. The browser talks only to this web player and to your own CryptBridge server.

## 💻 Requirements

PHP 7.4 or newer with `pdo_sqlite` and `openssl` (on almost every web space), and a [CryptBridge](https://github.com/burnersen/CryptBridge) Linux server, version 0.17.0 or newer, with its vaults. Cutting and converting need ffmpeg on that server; CryptBridge installs it. Loading from the internet needs CryptBridge 0.18.0 or newer (with yt-dlp for video portals, which it installs). Apache reads the shipped `.htaccess` files; on nginx deny access to `app/` and `data/` in the server settings. HTTPS strongly recommended.

## 📖 More

**[Full guide](MANUAL.md):** the two ways to run it, what plays, security, the browser extension for cookies.txt, where the files live, and building it yourself.

## 📜 License

AGPL-3.0-only, see [LICENSE](LICENSE). Free to use, at home and at work. If you run a changed version for others over the network, you have to offer them its source code.

## 💬 Feedback

Found a bug or have an idea? [Open an issue](https://github.com/burnersen/vault-player/issues). Please say what you did, what happened, and the lines of `data/logs/app.log` from that moment.
