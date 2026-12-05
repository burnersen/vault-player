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
    return dur > 0 && pos >= 10 && pos < dur - Math.max(5, Math.min(60, dur * 0.05));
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
      const list = audio.map((a) => (NAMES[a.codec] || a.codec) + (a.lang ? " " + a.lang : "")).join(", ");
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

  /* --- the viewer ------------------------------------------------------- */

  let current = null; // the open viewer, at most one

  /**
   * ctx: T, toast(text, bad), fileUrl(path, download) -> Promise<url>,
   * fetchText(path) -> Promise<text>, probe(path) -> Promise<info|null>,
   * server {id, name, admin, ffmpeg}, path, name, kind (video|audio|image),
   * siblings [entries of the folder], progress(path) -> {pos, dur}|null,
   * saveProgress(path, pos, dur), forgetProgress(path), startJob(kind, path, params) -> Promise,
   * onClose(), openFolder() or null (a button "Open the folder" for a file from elsewhere).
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
    if (ctx.openFolder) {
      const folder = button("tool", T("Open the folder"), () => {
        close("stay");
        ctx.openFolder();
      });
      folder.title = T("Open the folder");
      tools.append(folder);
    }
    tools.append(button("tool", T("Download"), async () => {
      try {
        location.href = await ctx.fileUrl(ctx.path, true);
      } catch (e) {
        ctx.toast(e.message, true);
      }
    }));

    state.onKey = (ev) => {
      if (ev.key === "Escape" && !document.querySelector(".overlay")) close();
      if (!state.media || ev.target.closest("input, textarea, select")) return;
      if (!cutPanel.hidden && (ev.key === "i" || ev.key === "I")) markStart(state);
      if (!cutPanel.hidden && (ev.key === "o" || ev.key === "O")) markEnd(state);
    };
    document.addEventListener("keydown", state.onKey);

    if (ctx.kind === "image") {
      const img = h("img", "viewer-image");
      img.alt = ctx.name;
      stage.append(img);
      ctx.fileUrl(ctx.path, false).then((u) => { img.src = u; }).catch((e) => ctx.toast(e.message, true));
      return;
    }
    playMedia(state, stage, info);
  }

  async function playMedia(state, stage, info) {
    const ctx = state.ctx, T = ctx.T;
    const media = document.createElement(ctx.kind === "audio" ? "audio" : "video");
    media.controls = true;
    media.autoplay = true;
    media.preload = "auto";
    media.setAttribute("playsinline", "");
    media.className = "viewer-media";
    stage.append(media);
    state.media = media;

    let probed = null;
    const checking = ctx.server.ffmpeg && ctx.kind === "video" ? ctx.probe(ctx.path) : Promise.resolve(null);
    checking.then((p) => {
      if (state.closed || !p) return;
      probed = p;
      const verdict = judge(p, T, ctx.name);
      showInfo(info, verdict.lines, verdict.bad || !verdict.sound);
      state.duration = p.duration;
    }).catch(() => { /* no check: the browser simply tries */ });

    try {
      media.src = await ctx.fileUrl(ctx.path, false);
    } catch (e) {
      showInfo(info, [e.message], true);
      return;
    }
    addSubtitles(state).catch(() => { /* subtitles are a bonus; the film plays without */ });

    const saved = ctx.progress(ctx.path);
    media.addEventListener("loadedmetadata", () => {
      if (saved && unfinished(saved.pos, media.duration || saved.dur)) {
        media.currentTime = saved.pos;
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
    let first = true;
    for (const s of subs.slice(0, 12)) {
      const text = await ctx.fetchText(s.path);
      if (state.closed) return;
      const vtt = /\.srt$/i.test(s.name) ? srtToVtt(text) : text;
      const track = document.createElement("track");
      track.kind = "subtitles";
      const lang = s.name.slice(stem.length + 1).replace(/\.(srt|vtt)$/i, "");
      track.label = lang || T("Subtitles");
      if (/^[a-z]{2,3}$/i.test(lang)) track.srclang = lang.toLowerCase();
      track.src = URL.createObjectURL(new Blob([vtt], { type: "text/vtt" }));
      if (first && /^(de|ger|deu)$/i.test(lang)) track.default = true;
      first = false;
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
    const trashBox = checkbox(T("Then move the original to the trash"), false);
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
        await ctx.startJob("cut", ctx.path, { segments: parts, join: join.input.checked, format: format.value, trash_original: trashBox.input.checked });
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
