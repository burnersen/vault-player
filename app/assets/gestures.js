/* vault-player (https://github.com/burnersen/vault-player)
   Copyright (C) 2026 burnersen
   SPDX-License-Identifier: AGPL-3.0-only

   Fingers on a film, for phones and tablets only: up and down on the left
   half makes the picture lighter or darker; sideways seeks, with the time
   to come shown big; a double tap on a side jumps 10 seconds; two fingers
   apart or together fill the screen or show the whole picture. Held
   sideways the film fills the screen (the cinema mode), and a tap shows or
   hides the buttons: over the film only the title and the close button,
   the bar to play; delete, cut and the others stay in the upright view.
   A button that just came into view takes no tap for a moment, so the
   tap that called the buttons cannot press one of them.

   Only real fingers count: every event is checked for pointerType "touch",
   and on a computer (a mouse that hovers) nothing of this is even set up.
   While the cut bar is open there are no gestures and no cinema mode.

   viewer.js calls VaultTouch.attach(...) for a film. No innerHTML. */
"use strict";

window.VaultTouch = (function () {
  const query = (q) => !!(window.matchMedia && window.matchMedia(q).matches);
  // An iPad with a keyboard and trackpad says it hovers, but it is still a tablet.
  const IPAD = /iPad/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  /** A phone or a tablet: fingers, no mouse that hovers. A laptop with a touch screen is no. */
  function isTouchDevice() {
    return (query("(hover: none) and (pointer: coarse)") || IPAD) && navigator.maxTouchPoints > 0;
  }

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

  function h(tag, cls, text, ...children) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null && text !== "") n.textContent = text;
    children.forEach((c) => c && n.append(c));
    return n;
  }

  const ICONS = {
    sun: "M12 8a4 4 0 1 0 0 8a4 4 0 1 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  };
  function icon(name) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", "svg-icon");
    const p = document.createElementNS(ns, "path");
    p.setAttribute("d", ICONS[name]);
    svg.append(p);
    return svg;
  }

  function clock(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    const s = Math.floor(sec % 60), m = Math.floor(sec / 60) % 60, hrs = Math.floor(sec / 3600);
    const two = (x) => String(x).padStart(2, "0");
    return hrs > 0 ? hrs + ":" + two(m) + ":" + two(s) : m + ":" + two(s);
  }

  const BRIGHT_MIN = 0.2, BRIGHT_MAX = 1.5;
  const EDGE = 24;      // px at the top and bottom of the screen that belong to the system
  const MOVE = 12;      // px before a touch counts as a swipe
  const DOUBLE_MS = 260; // a second tap within this is a double tap
  const HIDE_MS = 3000;  // the buttons of the cinema mode go after this, while the film plays
  const GUARD_MS = 450;  // a button that just came into view takes no tap for this long

  /**
   * attach: o = {overlay, stage, media, T, toast(text), osd(text), jump(seconds), play(),
   * cutting() -> bool}. Returns null on a computer, else
   * {fullscreen() -> bool (false: let the viewer do its own), cutChanged(), close()}.
   */
  function attach(o) {
    if (!isTouchDevice()) return null;
    const { overlay, stage, media, T } = o;
    overlay.classList.add("touch");

    /* --- lighter and darker: the picture itself (a page cannot set the screen) --- */
    let bright = parseFloat(store.get("vp-bright"));
    if (!(bright >= BRIGHT_MIN && bright <= BRIGHT_MAX)) bright = 1;
    const applyBright = () => {
      media.style.filter = Math.abs(bright - 1) < 0.01 ? "" : "brightness(" + bright.toFixed(2) + ")";
    };
    applyBright();

    /* --- the signs while a finger moves --- */
    const level = h("div", "touch-level");
    const levelIcon = h("span", "");
    const levelFill = h("div", "touch-level-fill");
    const levelValue = h("div", "touch-level-value");
    level.append(levelIcon, h("div", "touch-level-bar", null, levelFill), levelValue);
    level.hidden = true;
    const seekTime = h("div", "touch-seek-time");
    const seekDelta = h("div", "touch-seek-delta");
    const seekFill = h("div", "touch-seek-fill");
    const seekWas = h("div", "touch-seek-was");
    const seekBox = h("div", "touch-seek", null, seekTime, seekDelta, h("div", "touch-seek-bar", null, seekFill, seekWas));
    seekBox.hidden = true;
    stage.append(level, seekBox);
    const showLevel = (side, name, fraction, text) => {
      level.className = "touch-level " + side;
      levelIcon.replaceChildren(icon(name));
      levelFill.style.height = Math.round(Math.max(0, Math.min(1, fraction)) * 100) + "%";
      levelValue.textContent = text;
      level.hidden = false;
    };

    /* --- the cinema mode: the film fills the screen, the buttons come with a tap --- */
    let cinema = false;
    let byButton = false;
    let real = false; // the browser's real full screen is on too
    let hideTimer = 0;
    const realFull = overlay.requestFullscreen || overlay.webkitRequestFullscreen;
    const standalone = query("(display-mode: standalone)") || navigator.standalone === true;
    const landscape = window.matchMedia ? window.matchMedia("(orientation: landscape)") : null;

    let shownAt = 0;
    const chrome = (show) => {
      clearTimeout(hideTimer);
      const off = cinema && !show;
      if (!off && overlay.classList.contains("chrome-off")) shownAt = Date.now();
      overlay.classList.toggle("chrome-off", off);
      if (cinema && show && !media.paused) hideTimer = setTimeout(() => chrome(false), HIDE_MS);
    };
    const enterReal = () => {
      if (!realFull || document.fullscreenElement || document.webkitFullscreenElement) return;
      try {
        const p = realFull.call(overlay, { navigationUI: "hide" });
        // Turned without a tap, the browser may say no: the cinema mode stays all the same.
        if (p && p.then) p.then(() => { real = true; }, () => {});
        else real = true;
      } catch (e) {
        // no real full screen here
      }
    };
    const leaveReal = () => {
      const fs = document.fullscreenElement || document.webkitFullscreenElement;
      if (fs === overlay) {
        const exit = document.exitFullscreen || document.webkitExitFullscreen;
        try {
          const p = exit.call(document);
          if (p && p.catch) p.catch(() => {});
        } catch (e) {
          // already out
        }
      }
      real = false;
    };
    const setCinema = (on, button) => {
      if (on && o.cutting()) on = false;
      if (on === cinema) return;
      cinema = on;
      byButton = on && !!button;
      overlay.classList.toggle("cinema", on);
      // Safari on the iPhone keeps its bars over a page; only the app from the home screen has none. Said once.
      if (on && !realFull && !standalone && o.toast && !store.get("vp-cinema-hint")) {
        store.set("vp-cinema-hint", "1");
        o.toast(T("Without the bars of the browser: Share > Add to Home Screen, then open vault-player from there."));
      }
      if (on) enterReal();
      else leaveReal();
      chrome(true);
    };
    const onTurn = () => {
      if (landscape.matches) setCinema(true, false);
      else if (!byButton) setCinema(false);
    };
    if (landscape) {
      if (landscape.addEventListener) landscape.addEventListener("change", onTurn);
      else landscape.addListener(onTurn);
      if (landscape.matches) setCinema(true, false);
    }
    // The system's back gesture or button ends the real full screen: the cinema mode goes with it.
    const onFullChange = () => {
      const fs = document.fullscreenElement || document.webkitFullscreenElement;
      if (real && fs !== overlay) {
        real = false;
        if (cinema) setCinema(false);
      }
    };
    document.addEventListener("fullscreenchange", onFullChange);
    document.addEventListener("webkitfullscreenchange", onFullChange);
    const onPlayState = () => chrome(true);
    media.addEventListener("play", onPlayState);
    media.addEventListener("pause", onPlayState);
    // A finger on the buttons keeps them there a little longer.
    const onChromeTouch = (ev) => {
      if (cinema && ev.pointerType === "touch" && !ev.target.closest(".viewer-stage")) chrome(true);
    };
    overlay.addEventListener("pointerdown", onChromeTouch);
    // A button pressed while hidden, or in the first moment after it came into view, was not meant.
    const guard = (ev) => {
      if (!cinema || !ev.target.closest || !ev.target.closest("button, input, select, a")) return;
      if (overlay.classList.contains("chrome-off") || Date.now() - shownAt < GUARD_MS) {
        ev.preventDefault();
        ev.stopPropagation();
      }
    };
    overlay.addEventListener("click", guard, true);
    overlay.addEventListener("input", guard, true);

    /* --- the fingers --- */
    const fingers = new Map(); // pointerId -> {x, y}
    let g = null; // the gesture of one finger: {x, y, t, kind, side, from, target}
    let pinch = null; // {d}
    let lastTap = null; // {t, side, timer}

    const sideOf = (x) => {
      const r = stage.getBoundingClientRect();
      return x - r.left < r.width / 2 ? "left" : "right";
    };
    const distance = () => {
      const [a, b] = [...fingers.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    // How far a swipe across the whole width goes: a quarter of the film, between 1.5 and 15 minutes
    // (a short clip: all of it); short swipes are fine, the distance counts to the power 1.5.
    const seekSpan = () => {
      const d = media.duration || 0;
      return Math.max(Math.min(90, d), Math.min(900, d / 4));
    };

    const onDown = (ev) => {
      if (ev.pointerType !== "touch") return;
      media.dataset.touchAt = String(Date.now());
      if (o.cutting()) return;
      if (ev.clientY < EDGE || ev.clientY > window.innerHeight - EDGE) return;
      fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      try {
        stage.setPointerCapture(ev.pointerId);
      } catch (e) {
        // the finger is followed without capture as well
      }
      if (fingers.size === 2) {
        g = null;
        level.hidden = true;
        seekBox.hidden = true;
        if (!cinema) return; // the whole picture or the full screen: only in the cinema mode
        pinch = { d: distance(), done: false };
        return;
      }
      if (fingers.size > 2) return;
      g = { x: ev.clientX, y: ev.clientY, t: Date.now(), kind: null, side: sideOf(ev.clientX) };
    };

    const onMove = (ev) => {
      if (ev.pointerType !== "touch" || !fingers.has(ev.pointerId)) return;
      fingers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (pinch) {
        if (pinch.done || fingers.size < 2 || !cinema) return;
        const ratio = distance() / Math.max(1, pinch.d);
        if (ratio > 1.15 || ratio < 0.87) {
          pinch.done = true;
          const fill = ratio > 1;
          overlay.classList.toggle("fill", fill);
          o.osd(fill ? T("Fill the screen") : T("The whole picture"));
        }
        return;
      }
      if (!g) return;
      const dx = ev.clientX - g.x, dy = ev.clientY - g.y;
      if (!g.kind) {
        if (Math.hypot(dx, dy) < MOVE) return;
        if (Math.abs(dx) > Math.abs(dy)) {
          if (!isFinite(media.duration) || !media.duration) {
            g.kind = "none";
            return;
          }
          g.kind = "seek";
          g.from = media.currentTime;
        } else if (g.side === "left") {
          g.kind = "bright";
          g.from = bright;
        } else {
          g.kind = "none"; // the right half up and down: nothing, on purpose
        }
      }
      const box = stage.getBoundingClientRect();
      // Held upright the film is small: the way up and down is measured on the screen.
      const ht = Math.max(box.height, window.innerHeight * 0.6);
      const w = box.width || window.innerWidth;
      if (g.kind === "bright") {
        bright = Math.max(BRIGHT_MIN, Math.min(BRIGHT_MAX, g.from - (dy / (ht * 0.75)) * (BRIGHT_MAX - BRIGHT_MIN)));
        if (Math.abs(bright - 1) < 0.04) bright = 1; // normal is easy to find again
        applyBright();
        showLevel("left", "sun", (bright - BRIGHT_MIN) / (BRIGHT_MAX - BRIGHT_MIN), Math.round(bright * 100) + " %");
      } else if (g.kind === "seek") {
        const f = dx / w;
        const secs = Math.sign(f) * Math.pow(Math.abs(f), 1.5) * seekSpan();
        g.target = Math.max(0, Math.min(media.duration - 0.5, g.from + secs));
        const diff = g.target - g.from;
        seekTime.textContent = clock(g.target) + " / " + clock(media.duration);
        seekDelta.textContent = (diff < 0 ? "−" : "+") + clock(Math.abs(diff));
        seekFill.style.width = (100 * g.target / media.duration).toFixed(2) + "%";
        seekWas.style.left = (100 * g.from / media.duration).toFixed(2) + "%";
        seekBox.hidden = false;
      }
    };

    const tap = (side) => {
      const now = Date.now();
      if (lastTap && now - lastTap.t < DOUBLE_MS) {
        clearTimeout(lastTap.timer);
        lastTap = null;
        o.jump(side === "left" ? -10 : 10);
        return;
      }
      lastTap = {
        t: now,
        timer: setTimeout(() => {
          lastTap = null;
          // In the cinema mode a tap shows or hides the buttons, else it plays or pauses as with a mouse.
          if (cinema) chrome(overlay.classList.contains("chrome-off"));
          else o.play();
        }, DOUBLE_MS),
      };
    };

    const onUp = (ev) => {
      if (ev.pointerType !== "touch" || !fingers.has(ev.pointerId)) return;
      fingers.delete(ev.pointerId);
      media.dataset.touchAt = String(Date.now());
      if (pinch) {
        if (!fingers.size) pinch = null;
        return;
      }
      if (!g) return;
      const done = g;
      g = null;
      level.hidden = true;
      seekBox.hidden = true;
      if (ev.type === "pointercancel") return;
      if (done.kind === "bright") store.set("vp-bright", bright.toFixed(2));
      if (done.kind === "seek" && done.target !== undefined && Math.abs(done.target - done.from) >= 1) {
        if (typeof media.fastSeek === "function" && Math.abs(done.target - done.from) > 30) media.fastSeek(done.target);
        else media.currentTime = done.target;
        o.osd(clock(done.target));
      }
      if (!done.kind && Date.now() - done.t < 400) tap(done.side);
    };

    stage.addEventListener("pointerdown", onDown);
    stage.addEventListener("pointermove", onMove);
    stage.addEventListener("pointerup", onUp);
    stage.addEventListener("pointercancel", onUp);
    // The long press menu of the iPhone ("save video") would get in the way of a swipe.
    const noMenu = (ev) => {
      if (Date.now() - Number(media.dataset.touchAt || 0) < 1500) ev.preventDefault();
    };
    stage.addEventListener("contextmenu", noMenu);

    return {
      /**
       * fullscreen: the button "Full screen" on a phone or tablet. The cinema
       * mode with the real full screen where the browser has one for the
       * page; false on an iPhone in Safari, where only the system's own player
       * fills the screen (the viewer opens that one instead).
       */
      fullscreen() {
        if (cinema) {
          setCinema(false);
          return true;
        }
        if (!realFull && !standalone) return false;
        setCinema(true, true);
        return true;
      },
      /** cutChanged: the cut bar opened or closed. Open, the film needs the room and the buttons. */
      cutChanged() {
        if (o.cutting()) setCinema(false);
        else if (landscape && landscape.matches) setCinema(true, false);
      },
      /** close: the viewer goes (or shows another file). */
      close() {
        clearTimeout(hideTimer);
        if (lastTap) clearTimeout(lastTap.timer);
        if (landscape) {
          if (landscape.removeEventListener) landscape.removeEventListener("change", onTurn);
          else landscape.removeListener(onTurn);
        }
        document.removeEventListener("fullscreenchange", onFullChange);
        document.removeEventListener("webkitfullscreenchange", onFullChange);
        leaveReal();
      },
    };
  }

  return { attach, isTouchDevice };
})();
