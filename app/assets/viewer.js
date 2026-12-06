/* vault-player (https://github.com/burnersen/vault-player)
   Copyright (C) 2026 burnersen
   SPDX-License-Identifier: AGPL-3.0-only

   The player: a video, a song or a picture over the page, straight from the
   CryptBridge server (Range requests, so seeking works). Subtitles next to
   the video (.srt, .vtt) come along, the place where the user stopped is
   kept, and before playing the page checks whether this browser can play
   the picture and the sound at all. Administrators can cut here: the marks
   go to the server, which cuts there with ffmpeg without re-encoding.

   app.js calls VaultViewer.open(ctx); ctx holds what the page knows (see
   there). No innerHTML: text only with textContent. */
"use strict";

window.VaultViewer = (function () {
  /** An element with class and text, and children appended. */
  function h(tag, cls, text, ...children) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null && text !== "") n.textContent = text;
    children.forEach((c) => c && n.append(c));
    return n;
  }

  function button(cls, text, onClick) {
    const b = h("button", cls, text);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  }

  /** 3725.4 -> "1:02:05", 65 -> "1:05". */
  function clock(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    const s = Math.floor(sec % 60), m = Math.floor(sec / 60) % 60, hrs = Math.floor(sec / 3600);
    const two = (x) => String(x).padStart(2, "0");
    return hrs > 0 ? hrs + ":" + two(m) + ":" + two(s) : m + ":" + two(s);
  }

  /** "1:02:05.5", "62:05" or "3725" -> seconds, NaN if it is no time. */
  function parseClock(text) {
    const parts = String(text).trim().replace(",", ".").split(":");
    if (!parts.length || parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return NaN;
    return parts.reduce((sum, p) => sum * 60 + parseFloat(p), 0);
  }

  /**
   * Whether a place in a film counts as "not finished": past the first
   * seconds and before the credits (the last 5 %, at most a minute).
   */
  function unfinished(pos, dur) {
    // Past 90 % a film counts as seen: it leaves "continue watching" and starts from the beginning.
    return dur > 0 && pos >= 10 && pos < dur * 0.9 && pos < dur - Math.max(5, Math.min(60, dur * 0.05));
  }

  /** SubRip to WebVTT: a header and dots instead of commas in the times. */
  function srtToVtt(text) {
    const body = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n")
      .replace(/(\d\d:\d\d:\d\d),(\d\d\d)/g, "$1.$2");
    return "WEBVTT\n\n" + body;
  }

  /* --- can this browser play it? --------------------------------------- */

  // How browsers name the codecs that ffprobe names.
  const VIDEO_CODECS = {
    h264: ["avc1.640028", "avc1.4d401f", "avc1.42e01e"], hevc: ["hvc1.1.6.L120.B0", "hev1.1.6.L120.B0"],
    av1: ["av01.0.08M.08", "av01.0.05M.08"], vp9: ["vp09.00.40.08", "vp9"], vp8: ["vp8"],
  };
  const AUDIO_CODECS = {
    aac: ["mp4a.40.2"], mp3: ["mp4a.6B", "mp3"], opus: ["opus"], flac: ["flac"], vorbis: ["vorbis"],
    ac3: ["ac-3"], eac3: ["ec-3"], dts: ["dtsc"], truehd: ["mlpa"],
  };
  const NAMES = { h264: "H.264", hevc: "H.265 (HEVC)", av1: "AV1", vp9: "VP9", vp8: "VP8", aac: "AAC", mp3: "MP3", opus: "Opus",
    flac: "FLAC", vorbis: "Vorbis", ac3: "Dolby Digital (AC3)", eac3: "Dolby Digital Plus (E-AC3)", dts: "DTS", truehd: "Dolby TrueHD",
    mpeg2video: "MPEG-2", mpeg4: "MPEG-4", pcm_s16le: "PCM" };

  function browserPlays(kind, codec) {
    const table = kind === "video" ? VIDEO_CODECS : AUDIO_CODECS;
    const names = table[codec];
    if (!names) return false;
    const probe = document.createElement(kind === "video" ? "video" : "audio");
    return names.some((c) => {
      const mime = (kind === "video" ? "video/mp4" : "audio/mp4") + '; codecs="' + c + '"';
      const webm = (kind === "video" ? "video/webm" : "audio/webm") + '; codecs="' + c + '"';
      try {
        if (window.MediaSource && (MediaSource.isTypeSupported(mime) || MediaSource.isTypeSupported(webm))) return true;
      } catch (e) {
        /* an odd codec string: try the next way */
      }
      return probe.canPlayType(mime) !== "" || probe.canPlayType(webm) !== "";
    });
  }

  /**
   * Safari's engine, which every browser on the iPhone and iPad uses
   * (Chrome and Firefox there too). It plays no MKV, AVI or WMV at all,
   * whatever is inside; MP4 and MOV with H.264, H.265 and Dolby sound it does.
   */
  const WEBKIT = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (/AppleWebKit/.test(navigator.userAgent) && !/Chrome\/|Chromium|Edg\/|OPR\//.test(navigator.userAgent)) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); // an iPad that says it is a Mac
  const NO_WEBKIT_CONTAINER = /\.(mkv|avi|wmv|flv|mpe?g|ts|m2ts|mts|ogv|3gp)$/i;

  function containerFails(name) {
    return WEBKIT && NO_WEBKIT_CONTAINER.test(name);
  }

  /** Lines for the user about what plays and what does not. */
  function judge(info, T, name) {
    const out = { lines: [], bad: false, sound: true };
    if (name && containerFails(name)) {
      out.bad = true;
      out.lines.push("✗ " + T("Safari, and every browser on the iPhone and iPad, cannot open {0} files. \"Convert to MP4\" makes the film play here, without losing quality.", name.replace(/^.*\./, "").toUpperCase()));
    }
    const video = info.streams.find((s) => s.type === "video");
    const audio = info.streams.filter((s) => s.type === "audio");
    if (video) {
      const ok = browserPlays("video", video.codec);
      const size = video.width && video.height ? " " + video.width + "×" + video.height : "";
      out.lines.push((ok ? "✓ " : "✗ ") + T("Picture: {0}", (NAMES[video.codec] || video.codec) + size));
      if (!ok) {
        out.bad = true;
        out.lines.push(T("This browser cannot show this picture. Try another browser (Chrome, Edge or Safari), or a player like Infuse or VLC."));
      }
    }
    if (audio.length) {
      const playable = audio.filter((a) => browserPlays("audio", a.codec));
      const list = audio.map((a) => (NAMES[a.codec] || a.codec) + (a.lang && a.lang !== "und" ? " " + a.lang : "")).join(", ");
      out.lines.push((playable.length ? "✓ " : "✗ ") + T("Sound: {0}", list));
      if (!playable.length) {
        out.sound = false;
        out.lines.push(T("This browser cannot play this sound, the film would stay silent. \"Convert to MP4\" turns the sound into AAC, the picture stays as it is."));
      } else if (playable.length < audio.length) {
        out.lines.push(T("Not every sound track plays in this browser."));
      }
    }
    return out;
  }

  /** 1500000 -> "1.4 MB" (the same steps as the file list). */
  function bytes(n) {
    if (!(n > 0)) return "";
    const units = ["B", "KB", "MB", "GB", "TB"];
    let i = 0;
    while (n >= 1024 && i < units.length - 1) {
      n /= 1024;
      i++;
    }
    return (i ? n.toFixed(n < 10 ? 1 : 0) : String(n)) + " " + units[i];
  }

  /**
   * The details of a film from the server's check (ffprobe), as rows of
   * [label, text]. Fields that an older CryptBridge does not send are left out.
   */
  function detailRows(info, T, name, subFiles) {
    const rows = [];
    const lang = (s) => (s.lang && s.lang !== "und" ? s.lang : "");
    const num = (x, digits) => x.toLocaleString(document.documentElement.lang || undefined, { maximumFractionDigits: digits });
    const file = [name.replace(/^.*\./, "").toUpperCase()];
    if (info.size) file.push(bytes(info.size));
    if (info.duration) file.push(clock(info.duration));
    const rate = info.bit_rate || (info.size && info.duration ? (info.size * 8) / info.duration : 0);
    if (rate) file.push(num(rate / 1e6, 1) + " Mbit/s");
    rows.push([T("File"), file.join(" · ")]);
    info.streams.filter((s) => s.type === "video").forEach((v) => {
      const parts = [NAMES[v.codec] || v.codec];
      if (v.profile) parts.push(v.profile);
      if (v.width && v.height) {
        const p = Math.min(v.width, v.height);
        const label = v.width >= 3800 ? "4K" : v.width >= 2500 ? "1440p" : p >= 1000 || v.width >= 1900 ? "1080p" : p >= 700 || v.width >= 1270 ? "720p" : p >= 470 ? "480p" : "";
        parts.push(v.width + "×" + v.height + (label ? " (" + label + ")" : ""));
      }
      if (v.fps) parts.push(num(v.fps, 2) + " " + T("frames/s"));
      const depth = /1[02]le|1[02]be|p010/.test(v.pix_fmt || "") ? (/12/.test(v.pix_fmt) ? 12 : 10) : v.pix_fmt ? 8 : 0;
      if (depth) parts.push(depth + " bit");
      if (v.color_transfer === "smpte2084") parts.push("HDR10");
      else if (v.color_transfer === "arib-std-b67") parts.push("HLG");
      if (/^dv/.test(v.tag || "")) parts.push("Dolby Vision");
      rows.push([T("Picture"), (browserPlays("video", v.codec) ? "✓ " : "✗ ") + parts.join(" · ")]);
    });
    info.streams.filter((s) => s.type === "audio").forEach((a, i, all) => {
      const ch = { 1: "Mono", 2: "Stereo", 6: "5.1", 8: "7.1" }[a.channels] || (a.channels ? a.channels + " " + T("channels") : "");
      const parts = [NAMES[a.codec] || a.codec, ch, lang(a), a.title, a.sample_rate ? num(a.sample_rate / 1000, 1) + " kHz" : ""];
      rows.push([all.length > 1 ? T("Sound {0}", i + 1) : T("Sound"), (browserPlays("audio", a.codec) ? "✓ " : "✗ ") + parts.filter(Boolean).join(" · ")]);
    });
    const inside = info.streams.filter((s) => s.type === "subtitle");
    if (inside.length) {
      rows.push([T("Subtitles in the file"), inside.map((s) => [lang(s) || "?", s.title].filter(Boolean).join(" ")).join(", ") +
        " (" + T("the browser does not show these; files next to the film it does") + ")"]);
    }
    if (subFiles.length) rows.push([T("Subtitles next to it"), subFiles.join(", ")]);
    return rows;
  }

  /** A link "Details" under the check that opens the table; open or shut is kept per device. */
  function detailsPart(info, ctx) {
    const T = ctx.T;
    const stem = ctx.name.replace(/\.[^.]+$/, "");
    const subFiles = ctx.siblings.filter((e) => !e.dir && /\.(srt|vtt)$/i.test(e.name) && e.name.startsWith(stem + "."))
      .map((e) => e.name.slice(stem.length + 1));
    const table = h("dl", "viewer-details");
    detailRows(info, T, ctx.name, subFiles).forEach(([k, v]) => table.append(h("dt", "", k), h("dd", "selectable", v)));
    const open = store.get("vp-details") === "1";
    table.hidden = !open;
    const toggle = button("link", open ? T("Fewer details") : T("More details"), () => {
      table.hidden = !table.hidden;
      store.set("vp-details", table.hidden ? "0" : "1");
      toggle.textContent = table.hidden ? T("More details") : T("Fewer details");
    });
    return h("div", "", null, toggle, table);
  }

  /* --- the viewer ------------------------------------------------------- */

  let current = null; // the open viewer, at most one

  /**
   * ctx: T, toast(text, bad), fileUrl(path, download) -> Promise<url>,
   * download(path) (saves the file), fetchText(path) -> Promise<text>, probe(path) -> Promise<info|null>,
   * server {id, name, admin, ffmpeg}, path, name, kind (video|audio|image),
   * siblings [entries of the folder], progress(path) -> {pos, dur}|null,
   * saveProgress(path, pos, dur), forgetProgress(path), startJob(kind, path, params) -> Promise,
   * onClose(), openFolder() or null (a button "Open the folder" for a file from elsewhere),
   * neighbour(step) -> the entry before (-1) or after (1) in the folder, or null,
   * openOther(entry), trash() -> Promise<bool> or null (deletes the file, see trashEntries in app.js).
   */
  function open(ctx) {
    // The back button (phone, mouse, browser) closes the player and leaves
    // the page as it was, with a search and its hits.
    const already = !!current;
    close("stay");
    if (!already && !(history.state && history.state.vpViewer)) history.pushState({ vpViewer: true }, "");
    const T = ctx.T;
    const overlay = h("div", "viewer");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-label", ctx.name);
    const title = h("div", "viewer-title selectable", ctx.name);
    const closer = button("tool accent viewer-close", "✕", () => close());
    closer.setAttribute("aria-label", T("Close"));
    closer.title = T("Close");
    const bar = h("div", "viewer-bar", null, title);
    const tools = h("div", "viewer-tools");
    bar.append(tools, closer);
    const stage = h("div", "viewer-stage");
    const info = h("div", "viewer-info");
    info.hidden = true;
    const cutPanel = h("div", "cut card");
    cutPanel.hidden = true;
    overlay.append(bar, stage, info, cutPanel);
    document.body.append(overlay);
    // The keys belong to the player now, not to the row of the list that opened it.
    overlay.tabIndex = -1;
    overlay.focus({ preventScroll: true });
    document.body.classList.add("no-scroll");

    const state = { ctx, overlay, media: null, timer: 0, saved: 0, closed: false };
    current = state;

    const canChange = ctx.server.admin && ctx.server.ffmpeg && ctx.kind === "video";
    if (canChange) {
      tools.append(button("tool", T("Cut"), () => toggleCut(state)));
      if (!/\.mp4$/i.test(ctx.name)) {
        tools.append(button("tool", T("Convert to MP4"), () => convert(state)));
      }
    }
    // Before and after in the folder: buttons, Page Up and Page Down (also P and N).
    const before = ctx.neighbour ? ctx.neighbour(-1) : null;
    const after = ctx.neighbour ? ctx.neighbour(1) : null;
    if (before || after) {
      const prev = button("tool icon-tool", "", () => before && ctx.openOther(before));
      const next = button("tool icon-tool", "", () => after && ctx.openOther(after));
      prev.append(icon("prev"));
      next.append(icon("next"));
      prev.disabled = !before;
      next.disabled = !after;
      prev.title = before ? T("Before: {0}", before.name) + " (Page Up)" : "";
      next.title = after ? T("Next: {0}", after.name) + " (Page Down)" : "";
      prev.setAttribute("aria-label", T("Previous file"));
      next.setAttribute("aria-label", T("Next file"));
      // Next to the play button for films and sound (controlsFor), in the bar for pictures.
      state.nav = [prev, next];
    }
    // Delete twice within 3 seconds (button or Delete key): into the trash, then on to the next file.
    let armedUntil = 0;
    let deleter = null;
    const deleteNow = async () => {
      const then = after || before;
      if (!(await ctx.trash())) return;
      if (current !== state) return;
      if (then) ctx.openOther(then);
      else close();
    };
    const arm = () => {
      if (Date.now() < armedUntil) {
        armedUntil = 0;
        deleter.disabled = true;
        deleteNow().finally(() => { deleter.disabled = false; });
        return;
      }
      armedUntil = Date.now() + 3000;
      deleter.classList.add("armed");
      deleter.textContent = T("Really delete?");
      setTimeout(() => {
        if (Date.now() < armedUntil) return;
        deleter.classList.remove("armed");
        deleter.textContent = T("Delete");
      }, 3050);
    };
    if (ctx.trash) {
      deleter = button("tool delete-tool", T("Delete"), arm);
      deleter.title = T("Delete for good: tap twice (or press Delete twice).");
    }
    state.keys = { before, after, arm: ctx.trash ? arm : null };

    if (ctx.openFolder) {
      const folder = button("tool", T("Open the folder"), () => {
        close("stay");
        ctx.openFolder();
      });
      folder.title = T("Open the folder");
      tools.append(folder);
    }
    tools.append(button("tool", T("Download"), () => ctx.download(ctx.path)));
    if (deleter) tools.append(deleter);

    state.onKey = (ev) => {
      if (ev.key === "Escape" && !document.querySelector(".overlay")) close();
      if (document.querySelector(".overlay") || ev.target.closest("input, textarea, select") || ev.altKey || ev.ctrlKey || ev.metaKey) return;
      const k = state.keys;
      const typed = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
      if ((typed === "PageDown" || (typed === "n" && cutPanel.hidden)) && k.after) {
        ev.preventDefault();
        ctx.openOther(k.after);
        return;
      }
      if ((typed === "PageUp" || (typed === "p" && cutPanel.hidden)) && k.before) {
        ev.preventDefault();
        ctx.openOther(k.before);
        return;
      }
      if (typed === "Delete" && k.arm) {
        ev.preventDefault();
        k.arm();
        return;
      }
      if (!state.media) return;
      if (!cutPanel.hidden && typed === "i") markStart(state);
      if (!cutPanel.hidden && typed === "o") markEnd(state);
      if (ev.defaultPrevented || ev.target.closest(".cut") || !state.controls) return;
      const c = state.controls;
      if (typed === " " || typed === "k") {
        if (ev.target.closest(".viewer button")) return; // Space on a button of the player presses it
        ev.preventDefault();
        c.play();
      } else if (typed === "ArrowLeft" || typed === "j") {
        ev.preventDefault();
        c.jump(ev.shiftKey ? -60 : -10);
      } else if (typed === "ArrowRight" || typed === "l") {
        ev.preventDefault();
        c.jump(ev.shiftKey ? 60 : 10);
      } else if (typed === "ArrowUp" || typed === "ArrowDown") {
        ev.preventDefault();
        c.volume(typed === "ArrowUp" ? 0.1 : -0.1);
      } else if (typed === "m") {
        c.mute();
      } else if (typed === "f") {
        c.fullscreen();
      } else if (typed === "c") {
        c.subtitles();
      } else if (typed === ">" || typed === "<") {
        c.speed(typed === ">" ? 1 : -1);
      } else if (/^[0-9]$/.test(typed) && isFinite(state.media.duration)) {
        state.media.currentTime = state.media.duration * Number(typed) / 10;
        c.osd(clock(state.media.currentTime));
      }
    };
    document.addEventListener("keydown", state.onKey);

    if (ctx.kind === "image") {
      if (state.nav) tools.prepend(...state.nav);
      const img = h("img", "viewer-image");
      img.alt = ctx.name;
      stage.append(img);
      // Swipe with one finger: the picture before or after. Two fingers (zoom),
      // a zoomed page and the edges of the screen (system gestures) stay untouched.
      let sx = 0, sy = 0, st = 0, multi = false;
      img.addEventListener("touchstart", (ev) => {
        multi = multi || ev.touches.length > 1;
        if (ev.touches.length === 1 && !multi) {
          sx = ev.touches[0].clientX;
          sy = ev.touches[0].clientY;
          st = Date.now();
        }
      }, { passive: true });
      img.addEventListener("touchend", (ev) => {
        if (ev.touches.length) return;
        const was = multi;
        multi = false;
        const t = ev.changedTouches[0];
        if (was || !t || Date.now() - st > 700 || sx < 25 || sx > window.innerWidth - 25) return;
        if (window.visualViewport && window.visualViewport.scale > 1.01) return;
        const dx = t.clientX - sx, dy = t.clientY - sy;
        if (Math.abs(dx) < 60 || Math.abs(dx) < 2 * Math.abs(dy)) return;
        const other = dx < 0 ? after : before;
        if (other && current === state) ctx.openOther(other);
      }, { passive: true });
      ctx.fileUrl(ctx.path, false).then((u) => { img.src = u; }).catch((e) => ctx.toast(e.message, true));
      return;
    }
    playMedia(state, stage, info);
  }

  /* --- the bar under the film: big buttons, the same as the keys -------- */

  const RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  const store = {
    get(key) {
      try {
        return localStorage.getItem(key);
      } catch (e) {
        return null;
      }
    },
    set(key, value) {
      try {
        localStorage.setItem(key, String(value));
      } catch (e) {
        // no storage: only for this film
      }
    },
  };

  // Options of this device, all off until switched on in the panel "Options".
  const opt = (name) => store.get("vp-" + name) === "1";

  // iPhone and iPad keep the volume to the buttons of the device: a page
  // that sets it reads 1 back. Then the volume slider would do nothing.
  let volumeFixed = null;
  function volumeIsFixed() {
    if (volumeFixed === null) {
      try {
        const a = document.createElement("audio");
        a.volume = 0.5;
        volumeFixed = a.volume !== 0.5;
      } catch (e) {
        volumeFixed = false;
      }
    }
    return volumeFixed;
  }

  // The sleep timer goes on from one file to the next, until the player is closed.
  const sleep = { timer: 0, until: 0, endOfFile: false };
  function sleepStop() {
    clearTimeout(sleep.timer);
    sleep.timer = 0;
    sleep.until = 0;
    sleep.endOfFile = false;
    if (current && current.optsBtn) current.optsBtn.classList.remove("on");
  }
  function sleepFire() {
    const state = current;
    sleepStop();
    if (!state || !state.media || state.media.paused) return;
    state.media.pause();
    const T = state.ctx.T;
    state.ctx.toast(T("Sleep timer: paused."));
  }

  // Small drawn icons (SVG through the DOM, the CSP stays strict).
  const ICONS = {
    play: "M8 5v14l11-7z",
    prev: "M5 5h2.5v14H5zM20 5v14L9 12z",
    next: "M16.5 5H19v14h-2.5zM4 5v14l11-7z",
    pause: "M7 5h4v14H7zM13 5h4v14h-4z",
    back: "M11 18V6l-8.5 6zM21 18V6l-8.5 6z",
    fwd: "M13 6v12l8.5-6zM3 6v12l8.5-6z",
    sound: "M4 9v6h4l5 4V5L8 9zM16 8.5a4.5 4.5 0 0 1 0 7M18.5 6a8 8 0 0 1 0 12",
    mute: "M4 9v6h4l5 4V5L8 9zM16.5 9.5l5 5M21.5 9.5l-5 5",
    full: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
    subs: "M3 5h18v14H3zM7 11h3M12 11h5M7 15h7M16 15h1",
    pip: "M3 5h18v14H3zM12 12h7v5h-7z",
    opts: "M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4",
  };
  function icon(name) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", "svg-icon" + (["play", "pause", "back", "fwd", "prev", "next"].includes(name) ? " filled" : ""));
    const p = document.createElementNS(ns, "path");
    p.setAttribute("d", ICONS[name]);
    svg.append(p);
    return svg;
  }

  /**
   * controlsFor builds the bar under the film and gives the functions the
   * keys use too: play, jump(seconds), volume(step), mute, speed(step),
   * fullscreen, osd(text). Volume, mute and speed stay on this device.
   */
  function controlsFor(state, media, stage) {
    const T = state.ctx.T;
    const vol = parseFloat(store.get("vp-volume"));
    if (vol >= 0 && vol <= 1) media.volume = vol;
    media.muted = store.get("vp-muted") === "1";
    const rate = parseFloat(store.get("vp-rate"));
    if (RATES.includes(rate)) media.defaultPlaybackRate = media.playbackRate = rate;

    const osdBox = h("div", "viewer-osd");
    osdBox.hidden = true;
    stage.append(osdBox);
    let osdTimer = 0;
    const osd = (text) => {
      osdBox.textContent = text;
      osdBox.hidden = false;
      clearTimeout(osdTimer);
      osdTimer = setTimeout(() => { osdBox.hidden = true; }, 900);
    };
    const iconButton = (name, label, fn) => {
      const b = button("tool icon-tool", "", fn);
      b.append(icon(name));
      b.title = label;
      b.setAttribute("aria-label", label);
      return b;
    };

    const play = () => {
      if (media.paused || media.ended) media.play().catch(() => { /* the browser says why */ });
      else media.pause();
    };
    const jump = (s) => {
      if (!isFinite(media.duration)) return;
      media.currentTime = Math.max(0, Math.min(media.duration - 0.1, media.currentTime + s));
      osd((s > 0 ? "+" : "−") + Math.abs(s) + " s · " + clock(media.currentTime));
    };
    const volume = (step) => {
      media.muted = false;
      media.volume = Math.max(0, Math.min(1, Math.round((media.volume + step) * 10) / 10));
      osd(T("Volume {0} %", Math.round(media.volume * 100)));
    };
    const mute = () => {
      media.muted = !media.muted;
      osd(media.muted ? T("Sound off") : T("Sound on"));
    };
    const speed = (step) => {
      const i = Math.max(0, Math.min(RATES.length - 1, RATES.indexOf(media.playbackRate) + step));
      media.playbackRate = RATES[i < 0 ? 2 : i];
      osd(T("Speed {0}×", String(media.playbackRate).replace(".", ",")));
    };
    const fullscreen = () => {
      const fs = document.fullscreenElement || document.webkitFullscreenElement;
      if (fs) {
        (document.exitFullscreen || document.webkitExitFullscreen).call(document);
        return;
      }
      // The iPhone lets only the video itself go full screen (the system's own player).
      const go = media.requestFullscreen || media.webkitRequestFullscreen || media.webkitEnterFullscreen;
      if (!go) return;
      try {
        const p = go.call(media);
        if (p && p.catch) p.catch(() => {});
      } catch (e) {
        // no full screen here
      }
    };

    const playBtn = iconButton("play", T("Play or pause (Space)"), play);
    const muteBtn = iconButton("sound", T("Sound on or off (M)"), mute);
    const slider = document.createElement("input");
    slider.type = "range";
    slider.min = "0";
    slider.max = "1";
    slider.step = "0.05";
    slider.className = "viewer-volume";
    slider.setAttribute("aria-label", T("Volume"));
    slider.addEventListener("input", () => {
      media.muted = false;
      media.volume = parseFloat(slider.value);
    });
    if (volumeIsFixed()) slider.hidden = true;
    const rateBtn = button("tool rate-tool", "1×", () => {
      const i = RATES.indexOf(media.playbackRate);
      media.playbackRate = RATES[(i + 1) % RATES.length];
    });
    rateBtn.title = T("Speed (< and >)");
    // The time line: drag or tap to jump.
    const seek = document.createElement("input");
    seek.type = "range";
    seek.min = "0";
    seek.max = "1000";
    seek.value = "0";
    seek.className = "viewer-seek";
    seek.setAttribute("aria-label", T("Position in the film"));
    let dragging = false;
    seek.addEventListener("input", () => {
      dragging = true;
      if (isFinite(media.duration)) {
        media.currentTime = media.duration * seek.value / 1000;
        osd(clock(media.currentTime));
      }
    });
    seek.addEventListener("change", () => { dragging = false; });
    // Subtitles: off, then each track in turn.
    const subsBtn = iconButton("subs", T("Subtitles (C)"), () => subtitles());
    const subtitles = () => {
      const tracks = [...media.textTracks].filter((t) => t.kind === "subtitles" || t.kind === "captions");
      if (!tracks.length) return;
      const on = tracks.findIndex((t) => t.mode === "showing");
      tracks.forEach((t) => { t.mode = "disabled"; });
      const next = on + 1 < tracks.length ? tracks[on + 1] : null;
      if (next) next.mode = "showing";
      // The choice stays on this device: the next film starts with the same language, or without.
      store.set("vp-subs", next ? next.label : "off");
      osd(next ? T("Subtitles: {0}", next.label || next.language || "1") : T("Subtitles off"));
      sync();
    };
    // A click on the film plays or pauses it, a double click goes full screen.
    // With the option "double tap" a finger tapping twice on the left or right
    // third skips 10 seconds (more taps, more seconds); the middle stays as it is.
    let clickTimer = 0;
    let tap = { at: 0, side: 0 };
    let skippedAt = 0;
    media.addEventListener("pointerup", (ev) => {
      let side = 0;
      if (ev.pointerType === "touch" && opt("doubletap")) {
        const r = media.getBoundingClientRect();
        const x = r.width ? (ev.clientX - r.left) / r.width : 0.5;
        side = x < 1 / 3 ? -1 : x > 2 / 3 ? 1 : 0;
      }
      const now = Date.now();
      if (side && side === tap.side && now - tap.at < 350) {
        clearTimeout(clickTimer);
        skippedAt = now;
        jump(side * 10);
      }
      tap = { at: side ? now : 0, side };
    });
    media.addEventListener("click", () => {
      clearTimeout(clickTimer);
      if (Date.now() - skippedAt < 400) return;
      clickTimer = setTimeout(play, tap.side ? 350 : 220);
    });
    media.addEventListener("dblclick", () => {
      clearTimeout(clickTimer);
      if (Date.now() - skippedAt < 400) return;
      fullscreen();
    });
    // The time: a tap switches between "played / length", the time left and the time it ends.
    let timeMode = parseInt(store.get("vp-time"), 10);
    if (!(timeMode >= 0 && timeMode <= 2)) timeMode = 0;
    const timeBtn = button("viewer-time", "", () => {
      timeMode = (timeMode + 1) % 3;
      store.set("vp-time", timeMode);
      sync();
    });
    timeBtn.title = T("Tap: time played, time left or the time it ends");
    const timeText = () => {
      const left = Math.max(0, media.duration - media.currentTime);
      if (timeMode === 1) return clock(media.currentTime) + " / −" + clock(left);
      if (timeMode === 2) {
        const end = new Date(Date.now() + 1000 * left / (media.playbackRate || 1));
        return clock(media.currentTime) + " · " + T("ends {0}", end.toLocaleTimeString(document.documentElement.lang || undefined, { hour: "2-digit", minute: "2-digit" }));
      }
      return clock(media.currentTime) + " / " + clock(media.duration);
    };
    const optsBtn = iconButton("opts", T("Options"), () => {
      optsPanel.hidden = !optsPanel.hidden;
    });
    optsBtn.classList.toggle("on", !!(sleep.timer || sleep.endOfFile));
    state.optsBtn = optsBtn;
    const optsPanel = optionsPanel(state, media, osd);
    const nav = state.nav || [null, null];
    const bar = h("div", "viewer-controls", null, seek, nav[0],
      iconButton("back", T("10 seconds back (←, Shift: 1 minute)"), () => jump(-10)),
      playBtn,
      iconButton("fwd", T("10 seconds ahead (→, Shift: 1 minute)"), () => jump(10)), nav[1],
      timeBtn,
      h("span", "viewer-gap", ""),
      subsBtn, muteBtn, slider, rateBtn, optsBtn);
    if (media.tagName === "VIDEO" && document.pictureInPictureEnabled) {
      bar.append(iconButton("pip", T("Picture in picture"), () => {
        (document.pictureInPictureElement ? document.exitPictureInPicture() : media.requestPictureInPicture()).catch(() => {});
      }));
    }
    if (media.tagName === "VIDEO") bar.append(iconButton("full", T("Full screen (F)"), fullscreen));
    bar.append(h("div", "viewer-keys", T("Space pause · ← → 10 s · ↑ ↓ volume · M sound · F full screen · C subtitles · < > speed · N P next, previous · 1 to 9 jump to 10 to 90 % · Del twice delete")));
    stage.after(bar);
    bar.after(optsPanel);

    const time = bar.querySelector(".viewer-time");
    const sync = () => {
      playBtn.replaceChildren(icon(media.paused || media.ended ? "play" : "pause"));
      muteBtn.replaceChildren(icon(media.muted || media.volume === 0 ? "mute" : "sound"));
      slider.value = String(media.muted ? 0 : media.volume);
      rateBtn.textContent = String(media.playbackRate).replace(".", ",") + "×";
      time.textContent = isFinite(media.duration) ? timeText() : "";
      if (!dragging && isFinite(media.duration) && media.duration > 0) seek.value = String(Math.round(1000 * media.currentTime / media.duration));
      const tracks = [...media.textTracks].filter((t) => t.kind === "subtitles" || t.kind === "captions");
      subsBtn.hidden = !tracks.length;
      subsBtn.classList.toggle("on", tracks.some((t) => t.mode === "showing"));
    };
    ["play", "pause", "ended", "volumechange", "ratechange", "timeupdate", "seeked", "loadedmetadata"].forEach((ev) => media.addEventListener(ev, sync));
    media.textTracks.addEventListener("addtrack", sync);
    media.textTracks.addEventListener("change", sync);
    media.addEventListener("volumechange", () => {
      store.set("vp-volume", media.volume);
      store.set("vp-muted", media.muted ? "1" : "0");
    });
    media.addEventListener("ratechange", () => {
      store.set("vp-rate", media.playbackRate);
      media.defaultPlaybackRate = media.playbackRate;
    });
    // The option "go back after a pause": after more than a minute, 3 seconds back.
    let pausedAt = 0;
    media.addEventListener("pause", () => {
      if (!media.ended) pausedAt = Date.now();
    });
    media.addEventListener("play", () => {
      const long = pausedAt && Date.now() - pausedAt > 60000;
      pausedAt = 0;
      if (long && opt("rewind") && media.currentTime > 5) {
        media.currentTime -= 3;
        osd(T("3 seconds back"));
      }
    });
    sync();
    return { play, jump, volume, mute, speed, fullscreen, osd, subtitles };
  }

  /** The panel "Options" under the bar: switches of this device and the sleep timer. */
  function optionsPanel(state, media, osd) {
    const T = state.ctx.T;
    const panel = h("div", "viewer-opts card");
    panel.hidden = true;
    const toggle = (name, text) => {
      const c = checkbox(text, opt(name));
      c.input.addEventListener("change", () => store.set("vp-" + name, c.input.checked ? "1" : "0"));
      panel.append(c.label);
    };
    toggle("autonext", T("Play the next file of the folder by itself"));
    if (media.tagName === "VIDEO" && window.matchMedia && matchMedia("(pointer: coarse)").matches) {
      toggle("doubletap", T("Double tap left or right on the film: 10 seconds back or ahead"));
    }
    toggle("rewind", T("After a pause of more than a minute, go on 3 seconds earlier"));

    const select = document.createElement("select");
    select.setAttribute("aria-label", T("Sleep timer"));
    const choices = [["", T("Sleep timer: off")], ["15", T("Pause in {0} minutes", 15)], ["30", T("Pause in {0} minutes", 30)],
      ["45", T("Pause in {0} minutes", 45)], ["60", T("Pause in {0} minutes", 60)], ["90", T("Pause in {0} minutes", 90)],
      ["end", T("Pause at the end of this file")]];
    if (sleep.timer) {
      const at = new Date(sleep.until).toLocaleTimeString(document.documentElement.lang || undefined, { hour: "2-digit", minute: "2-digit" });
      choices.splice(1, 0, ["on", T("Pauses at {0}", at)]);
    }
    choices.forEach(([v, label]) => {
      const o = h("option", "", label);
      o.value = v;
      select.append(o);
    });
    select.value = sleep.endOfFile ? "end" : sleep.timer ? "on" : "";
    select.addEventListener("change", () => {
      if (select.value === "on") return;
      sleepStop();
      if (select.value === "end") {
        sleep.endOfFile = true;
        osd(T("Pause at the end of this file"));
      } else if (select.value) {
        const min = parseInt(select.value, 10);
        sleep.until = Date.now() + min * 60000;
        sleep.timer = setTimeout(sleepFire, min * 60000);
        osd(T("Pause in {0} minutes", min));
      }
      if (state.optsBtn) state.optsBtn.classList.toggle("on", !!(sleep.timer || sleep.endOfFile));
    });
    panel.append(h("label", "viewer-sleep", null, select));
    return panel;
  }

  /** At the end of a film, with the option on: the next file of the folder after a few seconds. */
  function offerNext(state, stage) {
    const ctx = state.ctx, T = ctx.T, next = state.keys && state.keys.after;
    if (!next) return;
    let left = 8;
    const label = h("span", "", "");
    const tick = () => { label.textContent = T("Next in {0} s: {1}", left, next.name); };
    const stop = () => {
      clearInterval(state.nextTimer);
      state.nextTimer = 0;
      box.remove();
      state.media.removeEventListener("play", stop);
    };
    const go = () => {
      stop();
      if (current === state) ctx.openOther(next);
    };
    const box = h("div", "viewer-next", null, label,
      button("tool accent", T("Play now"), go), button("tool", T("Cancel"), stop));
    tick();
    state.nextTimer = setInterval(() => {
      left--;
      if (left <= 0) go();
      else tick();
    }, 1000);
    // Played again (or jumped back and played): no next file.
    state.media.addEventListener("play", stop);
    stage.append(box);
  }

  /**
   * Lock screen, Control Center, headphones and media keys (where the
   * browser has the Media Session API): name of the file, play and pause,
   * 10 seconds back and ahead for films, previous and next for sound.
   */
  function mediaSession(state) {
    if (!("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession, ctx = state.ctx, media = state.media, c = state.controls, k = state.keys || {};
    try {
      ms.metadata = new MediaMetadata({ title: ctx.name.replace(/\.[^.]+$/, ""), artist: ctx.server.name || "",
        album: ctx.path.split("/").slice(-2, -1)[0] || "" });
    } catch (e) {
      // no metadata here; the buttons may still work
    }
    const set = (action, fn) => {
      try {
        ms.setActionHandler(action, fn ? (d) => { if (current === state) fn(d || {}); } : null);
      } catch (e) {
        // this browser does not know the action
      }
    };
    set("play", () => media.play().catch(() => {}));
    set("pause", () => media.pause());
    set("seekto", (d) => { if (isFinite(d.seekTime)) media.currentTime = d.seekTime; });
    // iPhone shows either the skip buttons or the track buttons, not both.
    const sound = ctx.kind === "audio";
    set("seekbackward", sound ? null : (d) => c.jump(-(d.seekOffset || 10)));
    set("seekforward", sound ? null : (d) => c.jump(d.seekOffset || 10));
    set("previoustrack", sound && k.before ? () => ctx.openOther(k.before) : null);
    set("nexttrack", sound && k.after ? () => ctx.openOther(k.after) : null);
    const pos = () => {
      try {
        if (current === state && isFinite(media.duration) && media.duration > 0) {
          ms.setPositionState({ duration: media.duration, playbackRate: media.playbackRate || 1, position: Math.min(media.currentTime, media.duration) });
        }
      } catch (e) {
        // not every browser has a position
      }
    };
    ["loadedmetadata", "seeked", "ratechange"].forEach((ev) => media.addEventListener(ev, pos));
    media.addEventListener("play", () => {
      if (current !== state) return;
      ms.playbackState = "playing";
      pos();
    });
    media.addEventListener("pause", () => {
      if (current === state) ms.playbackState = "paused";
    });
  }

  function mediaSessionEnd() {
    if (!("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    try {
      ms.metadata = null;
      ms.playbackState = "none";
      ["play", "pause", "seekto", "seekbackward", "seekforward", "previoustrack", "nexttrack"].forEach((a) => {
        try {
          ms.setActionHandler(a, null);
        } catch (e) {
          // unknown action
        }
      });
    } catch (e) {
      // nothing to clean
    }
  }

  async function playMedia(state, stage, info) {
    const ctx = state.ctx, T = ctx.T;
    const media = document.createElement(ctx.kind === "audio" ? "audio" : "video");
    // The bar under the film (controlsFor) replaces the browser's own controls.
    media.controls = false;
    media.autoplay = true;
    media.preload = "auto";
    media.setAttribute("playsinline", "");
    media.className = "viewer-media";
    stage.append(media);
    state.media = media;
    state.controls = controlsFor(state, media, stage);

    let probed = null;
    const checking = ctx.server.ffmpeg && ctx.kind === "video" ? ctx.probe(ctx.path) : Promise.resolve(null);
    checking.then((p) => {
      if (state.closed || !p) return;
      probed = p;
      const verdict = judge(p, T, ctx.name);
      showInfo(info, verdict.lines, verdict.bad || !verdict.sound);
      if (p.streams && p.streams.length) info.append(detailsPart(p, ctx));
      state.duration = p.duration;
    }).catch(() => { /* no check: the browser simply tries */ });

    try {
      media.src = await ctx.fileUrl(ctx.path, false);
    } catch (e) {
      showInfo(info, [e.message], true);
      return;
    }
    addSubtitles(state).catch(() => { /* subtitles are a bonus; the film plays without */ });
    mediaSession(state);

    const saved = ctx.progress(ctx.path);
    media.addEventListener("loadedmetadata", () => {
      if (saved && unfinished(saved.pos, media.duration || saved.dur)) {
        media.currentTime = opt("rewind") ? Math.max(0, saved.pos - 3) : saved.pos;
        const again = button("link", T("Start from the beginning"), () => {
          media.currentTime = 0;
          again.remove();
        });
        const note = h("span", "", T("Continued at {0}.", clock(saved.pos)) + " ");
        note.append(again);
        info.prepend(h("div", "", null, note));
        info.hidden = false;
      }
    }, { once: true });

    media.addEventListener("timeupdate", () => {
      if (Date.now() - state.saved > 15000 && media.currentTime > 5) save(state);
    });
    media.addEventListener("pause", () => save(state));
    // The iPhone ends a page without warning when it is swiped away: keep the place first.
    state.onHide = () => save(state);
    window.addEventListener("pagehide", state.onHide);
    document.addEventListener("visibilitychange", state.onHide);
    if (containerFails(ctx.name) && !ctx.server.ffmpeg) {
      showInfo(info, judge({ streams: [] }, T, ctx.name).lines, true);
    }
    media.addEventListener("ended", () => {
      state.ended = true;
      ctx.forgetProgress(ctx.path);
      if (state.closed) return;
      // The sleep timer "at the end of this file" is done: nothing starts by itself.
      if (sleep.endOfFile) sleepStop();
      else if (opt("autonext")) offerNext(state, stage);
    });
    // After hours, a seek can meet an expired token: get a new address and go on at the same place.
    let retried = 0;
    media.addEventListener("error", async () => {
      if (state.closed) return;
      const err = media.error;
      if (err && err.code === err.MEDIA_ERR_NETWORK && retried < 2) {
        retried++;
        const at = media.currentTime;
        try {
          media.src = await ctx.fileUrl(ctx.path, false, true);
          media.currentTime = at;
          media.play().catch(() => {});
          return;
        } catch (e) {
          /* explained below */
        }
      }
      const lines = [T("The browser cannot play this file.")];
      if (probed) {
        lines.push(...judge(probed, T, ctx.name).lines);
      } else if (containerFails(ctx.name)) {
        lines.push(...judge({ streams: [] }, T, ctx.name).lines);
      } else if (!/\.(mp4|m4v|webm|mov)$/i.test(ctx.name)) {
        lines.push(T("Many browsers play only MP4 and WebM. \"Convert to MP4\" helps, or a player like Infuse or VLC."));
      }
      showInfo(info, lines, true);
    });
  }

  function showInfo(info, lines, bad) {
    info.replaceChildren(...lines.map((l) => h("div", "", l)));
    info.classList.toggle("bad", !!bad);
    info.hidden = false;
  }

  /** Sidecar subtitles: "Film.srt", "Film.de.srt", "Film.en.vtt" next to "Film.mkv". */
  async function addSubtitles(state) {
    const ctx = state.ctx, T = ctx.T;
    const stem = ctx.name.replace(/\.[^.]+$/, "");
    const subs = ctx.siblings.filter((e) => !e.dir && /\.(srt|vtt)$/i.test(e.name) &&
      (e.name.startsWith(stem + ".")));
    // The language chosen last on this device (or "off"), else German as before.
    const pref = store.get("vp-subs");
    const langOf = (s) => s.name.slice(stem.length + 1).replace(/\.(srt|vtt)$/i, "");
    const labelOf = (s) => langOf(s) || T("Subtitles");
    const few = subs.slice(0, 12);
    let chosen = -1;
    if (pref && pref !== "off") chosen = few.findIndex((s) => labelOf(s).toLowerCase() === pref.toLowerCase());
    if (chosen < 0 && pref !== "off" && few.length && /^(de|ger|deu)$/i.test(langOf(few[0]))) chosen = 0;
    for (const [i, s] of few.entries()) {
      const text = await ctx.fetchText(s.path);
      if (state.closed) return;
      const vtt = /\.srt$/i.test(s.name) ? srtToVtt(text) : text;
      const track = document.createElement("track");
      track.kind = "subtitles";
      const lang = s.name.slice(stem.length + 1).replace(/\.(srt|vtt)$/i, "");
      track.label = labelOf(s);
      if (/^[a-z]{2,3}$/i.test(lang)) track.srclang = lang.toLowerCase();
      track.src = URL.createObjectURL(new Blob([vtt], { type: "text/vtt" }));
      if (i === chosen) track.default = true;
      state.media.append(track);
    }
  }

  function save(state) {
    const m = state.media;
    if (!m || state.ended || !isFinite(m.duration) || m.currentTime < 5) return;
    state.saved = Date.now();
    state.ctx.saveProgress(state.ctx.path, m.currentTime, m.duration);
  }

  // how: "back" when the back button closed it, "stay" when the page moves on by
  // itself (another file, another folder); else the extra history step goes.
  function close(how) {
    const state = current;
    if (!state) return;
    current = null;
    if (how !== "back" && history.state && history.state.vpViewer) {
      if (how === "stay") history.replaceState(null, "");
      else history.back();
    }
    state.closed = true;
    clearInterval(state.nextTimer);
    if (how !== "stay") sleepStop();
    mediaSessionEnd();
    save(state);
    if (state.media) {
      state.media.pause();
      state.media.querySelectorAll("track").forEach((t) => URL.revokeObjectURL(t.src));
      state.media.removeAttribute("src");
      state.media.load();
    }
    document.removeEventListener("keydown", state.onKey);
    if (state.onHide) {
      window.removeEventListener("pagehide", state.onHide);
      document.removeEventListener("visibilitychange", state.onHide);
    }
    state.overlay.remove();
    document.body.classList.remove("no-scroll");
    state.ctx.onClose();
  }

  /* --- converting and cutting (administrators) --------------------------- */

  async function convert(state) {
    const ctx = state.ctx, T = ctx.T;
    try {
      await ctx.startJob("remux", ctx.path, {});
      ctx.toast(T("The server converts the file now. You find it next to the original as {0}.", ctx.name.replace(/\.[^.]+$/, "") + ".mp4"));
    } catch (e) {
      ctx.toast(e.message, true);
    }
  }

  function toggleCut(state) {
    const panel = state.overlay.querySelector(".cut");
    if (!panel.hidden) {
      panel.hidden = true;
      return;
    }
    if (!state.cut) state.cut = { segments: [], start: null, mode: "keep" };
    if (!state.tl) state.tl = makeTimeline(state);
    renderCut(state);
    panel.hidden = false;
  }

  /* --- the cut bar: the whole film, what stays and what goes ------------- */

  const length = (state) => state.media.duration || state.duration || 0;

  /**
   * A bar over the whole length of the film under the video: what stays is
   * green, what goes is red, the marked parts have handles to drag, a line
   * shows where the film is. A click or a drag on the bar seeks. Built once
   * per viewer and kept, so a drag survives a new drawing of the panel.
   */
  function makeTimeline(state) {
    const T = state.ctx.T, media = state.media;
    const tl = {};
    tl.el = h("div", "cut-bar");
    tl.track = h("div", "cut-track");
    tl.track.tabIndex = 0;
    tl.track.setAttribute("role", "slider");
    tl.track.setAttribute("aria-label", T("Position in the film"));
    tl.kept = h("div", "cut-layer");
    tl.marks = h("div", "cut-layer");
    tl.pending = h("div", "cut-pending");
    tl.playhead = h("div", "cut-playhead");
    tl.tip = h("div", "cut-tip");
    tl.tip.hidden = true;
    tl.track.append(tl.kept, tl.pending, tl.marks, tl.playhead, tl.tip);
    tl.left = h("span", "", clock(0));
    tl.now = h("span", "cut-now", "");
    tl.right = h("span", "", "");
    tl.legend = h("span", "cut-legend");
    tl.el.append(tl.track, h("div", "cut-scale", null, tl.left, tl.now, tl.legend, tl.right));

    const timeAt = (clientX) => {
      const r = tl.track.getBoundingClientRect();
      const f = Math.min(1, Math.max(0, (clientX - r.left) / Math.max(1, r.width)));
      return Math.round(f * length(state) * 10) / 10;
    };
    const seek = (t) => {
      if (typeof media.fastSeek === "function" && Math.abs(media.currentTime - t) > 5) media.fastSeek(t);
      else media.currentTime = t;
      drawPlayhead(state, t);
    };
    // A click or a drag on the bar: the film follows.
    tl.track.addEventListener("pointerdown", (ev) => {
      if (ev.target.closest(".cut-handle") || !length(state)) return;
      ev.preventDefault();
      tl.track.setPointerCapture(ev.pointerId);
      seek(timeAt(ev.clientX));
      const move = (e) => seek(timeAt(e.clientX));
      const up = () => {
        tl.track.removeEventListener("pointermove", move);
        tl.track.removeEventListener("pointerup", up);
        tl.track.removeEventListener("pointercancel", up);
      };
      tl.track.addEventListener("pointermove", move);
      tl.track.addEventListener("pointerup", up);
      tl.track.addEventListener("pointercancel", up);
    });
    tl.track.addEventListener("keydown", (ev) => {
      const step = ev.shiftKey ? 30 : 5;
      if (ev.key === "ArrowLeft") seek(Math.max(0, media.currentTime - step));
      else if (ev.key === "ArrowRight") seek(Math.min(length(state), media.currentTime + step));
      else return;
      ev.preventDefault();
    });
    tl.seek = seek;
    tl.timeAt = timeAt;
    ["timeupdate", "seeking", "loadedmetadata", "durationchange"].forEach((n) => media.addEventListener(n, () => {
      if (state.tl && !state.overlay.querySelector(".cut").hidden) drawPlayhead(state);
    }));
    return tl;
  }

  /** Where a time is on the bar, in percent. */
  function pct(state, t) {
    const d = length(state);
    return d ? Math.min(100, Math.max(0, (t / d) * 100)) : 0;
  }

  function drawPlayhead(state, at) {
    const tl = state.tl, cut = state.cut;
    const t = at === undefined ? state.media.currentTime : at;
    tl.playhead.style.left = pct(state, t) + "%";
    tl.track.setAttribute("aria-valuetext", clock(t));
    tl.now.textContent = clock(t);
    tl.right.textContent = clock(length(state));
    // A start is set: the part grows from there to where the film is now.
    if (cut.start === null) {
      tl.pending.hidden = true;
    } else {
      const a = Math.min(cut.start, t), b = Math.max(cut.start, t);
      tl.pending.hidden = false;
      tl.pending.style.left = pct(state, a) + "%";
      tl.pending.style.width = Math.max(0.4, pct(state, b) - pct(state, a)) + "%";
      tl.pending.classList.toggle("from-start", t >= cut.start);
    }
  }

  /** Draws what stays, what goes and the handles of the marked parts. */
  function drawTimeline(state) {
    const tl = state.tl, cut = state.cut, T = state.ctx.T;
    const segs = cut.segments;
    tl.track.classList.toggle("has-parts", segs.length > 0);
    tl.track.classList.toggle("drop", cut.mode === "drop");
    tl.legend.textContent = !segs.length ? T("Set a start and an end below. A tap on the bar jumps there.")
      : cut.mode === "keep" ? T("Green stays, red goes.") : T("Red goes, green stays.");

    const kept = segs.length ? keptParts(state) : [];
    while (tl.kept.children.length > kept.length) tl.kept.lastChild.remove();
    while (tl.kept.children.length < kept.length) tl.kept.append(h("div", "cut-kept"));
    kept.forEach(([a, b], i) => {
      const el = tl.kept.children[i];
      el.style.left = pct(state, a) + "%";
      el.style.width = Math.max(0.3, pct(state, b) - pct(state, a)) + "%";
    });

    // The marked parts are rebuilt only when their number changes: a handle being dragged stays the same element.
    if (tl.marks.children.length !== segs.length) {
      tl.marks.replaceChildren();
      segs.forEach((_, i) => {
        const box = h("div", "cut-mark");
        [0, 1].forEach((k) => {
          const handle = h("button", "cut-handle " + (k ? "end" : "start"));
          handle.type = "button";
          handle.setAttribute("aria-label", k ? T("End of part {0}", i + 1) : T("Start of part {0}", i + 1));
          handleDrag(state, handle, i, k);
          box.append(handle);
        });
        tl.marks.append(box);
      });
    }
    segs.forEach(([a, b], i) => {
      const box = tl.marks.children[i];
      box.style.left = pct(state, a) + "%";
      box.style.width = Math.max(0.3, pct(state, b) - pct(state, a)) + "%";
      box.title = clock(a) + " " + T("to") + " " + clock(b);
    });
    drawPlayhead(state);
  }

  /** Dragging the start (k = 0) or the end (k = 1) of part i; the film shows the frame there. */
  function handleDrag(state, handle, i, k) {
    const limits = () => {
      const segs = state.cut.segments, seg = segs[i];
      return k === 0
        ? [i > 0 ? segs[i - 1][1] : 0, seg[1] - 0.5]
        : [seg[0] + 0.5, i < segs.length - 1 ? segs[i + 1][0] : length(state)];
    };
    const set = (t) => {
      const [lo, hi] = limits();
      const v = Math.round(Math.min(hi, Math.max(lo, t)) * 10) / 10;
      state.cut.segments[i][k] = v;
      state.tl.seek(v);
      state.tl.tip.hidden = false;
      state.tl.tip.textContent = clock(v);
      state.tl.tip.style.left = pct(state, v) + "%";
      drawTimeline(state);
    };
    handle.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      handle.setPointerCapture(ev.pointerId);
      handle.classList.add("dragging");
      state.media.pause();
      const move = (e) => set(state.tl.timeAt(e.clientX));
      const up = () => {
        handle.classList.remove("dragging");
        state.tl.tip.hidden = true;
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", up);
        handle.removeEventListener("pointercancel", up);
        renderCut(state); // the times in the list follow
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", up);
      handle.addEventListener("pointercancel", up);
    });
    handle.addEventListener("keydown", (ev) => {
      const step = ev.shiftKey ? 1 : 0.1;
      if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight") return;
      ev.preventDefault();
      set(state.cut.segments[i][k] + (ev.key === "ArrowLeft" ? -step : step));
      state.tl.tip.hidden = true;
      // The times in the list follow once the keys rest (the handle keeps the focus: the bar is not rebuilt).
      clearTimeout(state.tl.later);
      state.tl.later = setTimeout(() => { if (!state.closed) renderCut(state); }, 400);
    });
  }

  function now(state) {
    return Math.round(state.media.currentTime * 1000) / 1000;
  }

  function markStart(state) {
    state.cut.start = now(state);
    renderCut(state);
  }

  function markEnd(state) {
    const T = state.ctx.T;
    const end = now(state);
    const start = state.cut.start === null ? 0 : state.cut.start;
    if (end - start < 0.5) {
      state.ctx.toast(T("The end must come after the start."), true);
      return;
    }
    state.cut.segments.push([start, end]);
    state.cut.segments.sort((a, b) => a[0] - b[0]);
    state.cut.start = null;
    renderCut(state);
  }

  /** The parts that are kept, as the server should cut them. */
  function keptParts(state) {
    const segs = state.cut.segments;
    if (state.cut.mode === "keep") return segs.slice();
    const duration = state.media.duration || state.duration || 0;
    const kept = [];
    let from = 0;
    segs.forEach(([a, b]) => {
      if (a - from >= 0.5) kept.push([from, a]);
      from = Math.max(from, b);
    });
    if (duration - from >= 0.5) kept.push([from, duration]);
    return kept;
  }

  function renderCut(state) {
    const ctx = state.ctx, T = ctx.T, cut = state.cut;
    const panel = state.overlay.querySelector(".cut");
    panel.replaceChildren(state.tl.el);

    const head = h("div", "row wrap between");
    head.append(h("strong", "", T("Cut without losing quality")));
    const mode = document.createElement("select");
    [["keep", T("Keep the marked parts")], ["drop", T("Remove the marked parts (adverts, say)")]].forEach(([v, label]) => {
      const o = h("option", "", label);
      o.value = v;
      o.selected = cut.mode === v;
      mode.append(o);
    });
    mode.addEventListener("change", () => {
      cut.mode = mode.value;
      renderCut(state);
    });
    head.append(mode);
    panel.append(head);

    const marks = h("div", "row wrap");
    marks.append(button("primary", T("Start here (I)"), () => markStart(state)));
    marks.append(button("primary", T("End here (O)"), () => markEnd(state)));
    marks.append(h("span", "muted", cut.start === null ? T("Play to the start of a part, then mark it.") : T("Start at {0}. Now play to its end.", clock(cut.start))));
    panel.append(marks);

    const list = h("ol", "cut-list");
    cut.segments.forEach((seg, i) => {
      const li = h("li", "row");
      const from = document.createElement("input");
      const to = document.createElement("input");
      [from, to].forEach((input, k) => {
        input.value = clock(seg[k]);
        input.className = "time";
        input.setAttribute("aria-label", k ? T("End") : T("Start"));
        input.addEventListener("change", () => {
          const v = parseClock(input.value);
          if (isNaN(v)) {
            input.value = clock(seg[k]);
            return;
          }
          seg[k] = Math.min(length(state) || v, Math.max(0, v));
          if (seg[1] - seg[0] < 0.5) ctx.toast(T("The end must come after the start."), true);
          cut.segments.sort((a, b) => a[0] - b[0]);
          renderCut(state);
        });
      });
      li.append(from, h("span", "", T("to")), to);
      li.append(button("link", T("Show"), () => {
        state.media.currentTime = seg[0];
        state.media.play().catch(() => {});
      }));
      li.append(button("link danger-text", T("Remove"), () => {
        cut.segments.splice(i, 1);
        renderCut(state);
      }));
      list.append(li);
    });
    panel.append(list);

    const summary = h("div", "muted");
    panel.append(summary);

    const options = h("div", "row wrap");
    const join = checkbox(T("Join the parts into one file"), true);
    const trashBox = checkbox(T("Then delete the original"), false);
    const format = document.createElement("select");
    [["", T("Same format as the original")], ["mp4", "MP4"], ["mkv", "MKV"]].forEach(([v, label]) => {
      const o = h("option", "", label);
      o.value = v;
      format.append(o);
    });
    options.append(join.label, trashBox.label, format);
    panel.append(options);

    const go = button("accent", T("Cut on the server"), async () => {
      const parts = keptParts(state).filter(([a, b]) => b - a >= 0.5);
      if (!parts.length) {
        ctx.toast(T("Mark at least one part first."), true);
        return;
      }
      go.disabled = true;
      try {
        await ctx.startJob("cut", ctx.path, { segments: parts, join: join.input.checked, format: format.value, delete_original: trashBox.input.checked });
        ctx.toast(T("The server cuts now. The new file ends in -cut and lands next to the original."));
        cut.segments = [];
        renderCut(state);
      } catch (e) {
        ctx.toast(e.message, true);
        go.disabled = false;
      }
    });
    panel.append(h("div", "row wrap between", null,
      h("span", "hint", T("Every part starts at the key frame before its start, so it can begin a few seconds early. Nothing is re-encoded.")), go));

    function renderSummary() {
      const parts = keptParts(state);
      const total = parts.reduce((s, [a, b]) => s + Math.max(0, b - a), 0);
      summary.textContent = parts.length ? T("Kept: {0} parts, {1} in all.", parts.length, clock(total)) : "";
      join.label.hidden = parts.length < 2;
      drawTimeline(state);
    }
    renderSummary();
  }

  function checkbox(text, checked) {
    const label = h("label", "check");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = checked;
    label.append(input, h("span", "", text));
    return { label, input };
  }

  window.addEventListener("popstate", () => close("back"));

  return { open, close, clock, parseClock, srtToVtt, judge, containerFails, unfinished };
})();
