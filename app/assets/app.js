/* vault-player (https://github.com/burnersen/vault-player)
   Copyright (C) 2026 burnersen
   SPDX-License-Identifier: AGPL-3.0-only

   The main page: the servers, their vaults and folders, the file manager
   of the administrators, accounts and jobs. The page asks this web space
   only for its own data and for short-lived tokens; folders, files and
   changes go straight to the CryptBridge server (its player service), so
   no video ever passes through here.

   Every text goes through T() (English source, the table of the page's
   language comes from the JSON block "texts"). No innerHTML with data:
   text goes in with textContent only. */
"use strict";

(function () {
  const texts = JSON.parse(document.getElementById("texts").textContent || "{}");
  const csrf = document.body.dataset.csrf;

  /** Text in the page's language; {0}, {1} ... are filled in. */
  function T(s, ...args) {
    const t = texts[s] || s;
    return t.replace(/\{(\d+)\}/g, (m, i) => (args[i] !== undefined ? String(args[i]) : m));
  }

  const el = (id) => document.getElementById(id);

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

  let toastTimer = 0;
  /** Short note at the bottom. An error stays longer and shows its hint on a second line. */
  function toast(text, bad) {
    const n = el("toast");
    n.textContent = text;
    n.classList.toggle("bad", !!bad);
    n.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { n.hidden = true; }, bad ? 8000 : 3500);
  }

  /** One JSON action of this web space. Throws an Error whose message is the text for the user (message, then hint). */
  async function api(action, body, params, keepalive) {
    // keepalive: the request finishes even if the page is closed right now (the place in a film).
    const opt = { method: body ? "POST" : "GET", headers: {}, credentials: "same-origin", keepalive: !!keepalive };
    if (body) {
      opt.headers["Content-Type"] = "application/json";
      opt.headers["X-CSRF"] = csrf;
      opt.body = JSON.stringify(body);
    }
    let url = "?action=" + encodeURIComponent(action);
    Object.entries(params || {}).forEach(([k, v]) => { url += "&" + encodeURIComponent(k) + "=" + encodeURIComponent(v); });
    let res;
    try {
      res = await fetch(url, opt);
    } catch (e) {
      throw new Error(T("The server does not answer. Please check the connection."));
    }
    let data = null;
    try {
      data = await res.json();
    } catch (e) {
      data = null; // not JSON: the line below says so in words
    }
    if (res.status === 401) {
      location.reload(); // signed out elsewhere: back to the sign in page
    }
    if (!res.ok || !data) {
      const msg = data && data.error ? data.error : T("Something went wrong on the server.");
      throw new Error(data && data.hint ? msg + "\n" + data.hint : msg);
    }
    return data;
  }

  /* --- files and sizes ---------------------------------------------------- */

  const VIDEO = /\.(mp4|m4v|mov|mkv|webm|avi|ts|m2ts|mts|mpe?g|wmv|ogv|3gp|flv)$/i;
  const AUDIO = /\.(mp3|m4a|aac|flac|ogg|opus|wav)$/i;
  const IMAGE = /\.(jpe?g|png|webp|gif)$/i;

  function kindOf(entry) {
    if (entry.dir) return "folder";
    if (VIDEO.test(entry.name)) return "video";
    if (AUDIO.test(entry.name)) return "audio";
    if (IMAGE.test(entry.name)) return "image";
    return "file";
  }

  function size(bytes) {
    if (!bytes) return "";
    const units = ["B", "KB", "MB", "GB", "TB"];
    let i = 0;
    while (bytes >= 1000 && i < units.length - 1) {
      bytes /= 1000;
      i++;
    }
    return (i ? bytes.toFixed(bytes < 10 ? 1 : 0) : bytes) + " " + units[i];
  }

  function date(unix) {
    return unix ? new Date(unix * 1000).toLocaleDateString(document.documentElement.lang || undefined) : "";
  }

  // Order and view of a folder: browse.js.
  const browse = VaultBrowse({ T, h, button, kindOf, size, date });
  const redrawFolder = () => {
    renderToolbar();
    renderEntries();
  };

  const join = (dir, name) => (dir === "/" ? "" : dir) + "/" + name;
  const parent = (path) => path.replace(/\/[^/]*$/, "") || "/";
  const baseName = (path) => path.slice(path.lastIndexOf("/") + 1);
  const encodePath = (path) => path.split("/").map(encodeURIComponent).join("/");

  /* --- state -------------------------------------------------------------- */

  let me = null;
  let servers = [];
  let progress = new Map(); // "server|path" -> {pos, dur, at}
  let here = { server: null, path: "/" };
  let entries = [];
  const tokens = new Map(); // "server|scope" or "server|r|file" -> {token, exp, url}
  const serverInfo = new Map(); // server id -> answer of /v1/ping

  const serverById = (id) => servers.find((s) => s.id === id) || null;

  /* --- talking to a CryptBridge server ------------------------------------- */

  /**
   * A token for a server. With file: one for that file only (a plain
   * account carries its whole list of folders in its token, too long for
   * the address of a video); administrators use their token for everything.
   */
  async function token(serverId, scope, fresh, file) {
    const one = file && !me.admin ? file : "";
    const key = serverId + "|" + scope + (one ? "|" + one : "");
    const t = tokens.get(key);
    if (!fresh && t && t.exp - Date.now() / 1000 > 120) return t;
    const params = { server: serverId, scope };
    if (one) params.file = one;
    const n = await api("token", null, params);
    if (tokens.size > 200) tokens.clear(); // file tokens pile up while browsing
    tokens.set(key, n);
    return n;
  }

  // The server's short English reasons, in the user's words.
  const REASONS = {
    "no such file": T("The file is not there (any more)."),
    "no such folder": T("The folder is not there (any more)."),
    "no such file or folder": T("The file is not there (any more)."),
    "a file or folder of that name exists already": T("There is something of that name here already."),
    "a file of that name exists already": T("There is something of that name here already."),
    "files can only be moved inside one vault": T("Files can only be moved inside one vault."),
    "the folder of a vault itself cannot be changed here": T("A vault itself cannot be changed here, only what is in it."),
    "invalid name": T("This name is not allowed (no / and no dot at the start)."),
    "this player may only read": T("This server lets this player only read. On the server: sudo cryptbridge player admin ADDRESS on"),
    "unknown player": T("The server does not know this player (any more). Pair it again with a new code."),
    "wrong signature": T("The server does not accept the key of this player. Pair it again with a new code."),
    "ffmpeg is not installed": T("ffmpeg is missing on the server. On the server: sudo cryptbridge player on"),
    "cannot move there": T("It cannot be moved there."),
    "choose a folder in a vault": T("Open a folder in a vault first."),
    "invalid address": T("This is not a valid address."),
    "only http and https addresses can be loaded": T("Only addresses with https:// or http:// can be loaded."),
    "addresses in the own network are not loaded": T("Addresses in your own network are not loaded, only from the internet."),
    "the site of this address is not known (check the address)": T("The site of this address is not known. Please check the address."),
    "the download is smaller than 5 MB, so it did not work (deleted)": T("The download was smaller than 5 MB, so it did not work. It was deleted."),
    "the download is no video (deleted)": T("The download is no video. It was deleted."),
    "the download broke off": T("The download broke off. Nothing was kept, please try again."),
    "the site only shows this video to logged-in users": T("The site shows this video only to logged-in users. Save your login under Menu, Portal logins, and try again."),
    "the video is protected against copying (DRM)": T("The video is protected against copying (DRM) and cannot be loaded."),
    "the video is not available in the country of the server": T("The video is not available in the country of your server."),
    "no video found at this address": T("No video was found at this address."),
    "the video is gone or the address is wrong": T("The video is gone or the address is wrong."),
    "the job is still running: stop it first": T("The job is still running. Stop it first."),
    "this server keeps no logins (update CryptBridge)": T("This server keeps no logins yet. Update CryptBridge on the server."),
    "no cookies found: export them as cookies.txt (Netscape format)": T("No cookies found in it. Export them as cookies.txt (Netscape format)."),
  };

  /** A reason of the server in words of the page's language, or null if there are none for it. */
  function reasonText(reason) {
    reason = reason || "";
    if (REASONS[reason]) return REASONS[reason];
    if (/^not enough free disk space/.test(reason)) return T("The server has not enough free disk space for this job.");
    if (/^the address is a web page/.test(reason)) return T("The address is a web page, not a video file. For video portals the server needs yt-dlp: sudo cryptbridge player tools");
    if (/^the site answered /.test(reason)) return T("The site refused: {0}", reason.slice(18));
    if (/^the site did not answer/.test(reason)) return T("The site did not answer. Please check the address.");
    if (/^the download broke off/.test(reason)) return REASONS["the download broke off"];
    if (reason === "cancelled") return T("cancelled");
    if (reason === "original moved to the trash") return T("The original is in the trash now.");
    return null;
  }

  function serverError(status, reason) {
    return reasonText(reason) || T("The server refused: {0}", reason || status);
  }

  /** A request to the player service of a server. Gives the JSON answer. */
  async function srv(serverId, scope, method, route, body) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const t = await token(serverId, scope, attempt > 0);
      const opt = { method, headers: { Authorization: "Bearer " + t.token }, credentials: "omit", mode: "cors" };
      if (body !== undefined) {
        if (body instanceof Blob || body instanceof ArrayBuffer) {
          opt.body = body;
        } else {
          opt.headers["Content-Type"] = "application/json";
          opt.body = JSON.stringify(body);
        }
      }
      let res;
      try {
        res = await fetch(t.url + route, opt);
      } catch (e) {
        throw new Error(T("The server {0} does not answer.", (serverById(serverId) || {}).name || "") + "\n" +
          T("Is it running, is streaming on, and was this player paired with exactly this address ({0})?", location.origin));
      }
      let data = null;
      try {
        data = await res.json();
      } catch (e) {
        data = null;
      }
      if (res.status === 403 && data && data.error === "token expired" && attempt === 0) continue;
      if (!res.ok) {
        const err = new Error(serverError(res.status, data && data.error));
        err.status = res.status;
        err.data = data;
        throw err;
      }
      return data || {};
    }
    throw new Error(T("Something went wrong on the server."));
  }

  async function fileUrl(serverId, path, download, fresh) {
    const t = await token(serverId, "r", fresh, path);
    return t.url + "/v1/file" + encodePath(path) + "?t=" + encodeURIComponent(t.token) + (download ? "&dl=1" : "");
  }

  async function ping(serverId) {
    if (serverInfo.has(serverId)) return serverInfo.get(serverId);
    const info = await srv(serverId, "r", "GET", "/v1/ping");
    serverInfo.set(serverId, info);
    return info;
  }

  const canChange = (serverId) => {
    const s = serverById(serverId);
    const info = serverInfo.get(serverId);
    return !!(me.admin && s && s.admin && info && info.admin);
  };

  /* --- where we are: #/SERVER/PATH ------------------------------------------ */

  function readHash() {
    const m = /^#\/(\d+)(\/.*)?$/.exec(location.hash);
    if (!m) return { server: null, path: "/" };
    let path = "/";
    try {
      path = (m[2] || "/").split("/").map(decodeURIComponent).join("/") || "/";
    } catch (e) {
      path = "/";
    }
    return { server: parseInt(m[1], 10), path: path.length > 1 ? path.replace(/\/+$/, "") : "/" };
  }

  function go(server, path) {
    const target = server === null ? "#/" : "#/" + server + encodePath(path === "/" ? "" : path);
    if (location.hash === target) show();
    else location.hash = target;
  }

  /* --- the page ------------------------------------------------------------ */

  function message(text) {
    el("message").textContent = text || "";
    el("message").hidden = !text;
  }

  async function show() {
    closeMenu();
    here = readHash();
    if (here.server !== null && !serverById(here.server)) here = { server: null, path: "/" };
    if (here.server === null && servers.length === 1) {
      go(servers[0].id, "/");
      return;
    }
    el("filter").value = "";
    el("entries").replaceChildren();
    el("entries").className = "entries";
    el("toolbar").hidden = true;
    renderCrumbs();
    renderContinue();
    if (here.server === null) {
      showServers();
      return;
    }
    message(T("Loading …"));
    try {
      await ping(here.server);
      const data = await srv(here.server, "r", "GET", "/v1/list?path=" + encodeURIComponent(here.path));
      entries = data.entries.map((e) => Object.assign(e, { path: join(here.path, e.name) }));
      message(entries.length ? "" : T("This folder is empty."));
      renderToolbar();
      renderEntries();
    } catch (e) {
      entries = [];
      message(e.message);
    }
  }

  function renderCrumbs() {
    const nav = el("crumbs");
    nav.replaceChildren();
    const add = (text, server, path, last) => {
      if (nav.childElementCount) nav.append(h("span", "sep", "›"));
      nav.append(last ? h("strong", "", text) : button("link", text, () => go(server, path)));
    };
    if (servers.length !== 1) add(T("Servers"), null, "/", here.server === null);
    if (here.server === null) return;
    const s = serverById(here.server);
    add(s ? s.name : "?", here.server, "/", here.path === "/");
    let path = "";
    here.path.split("/").filter(Boolean).forEach((part, i, all) => {
      path += "/" + part;
      add(part, here.server, path, i === all.length - 1);
    });
  }

  function showServers() {
    entries = [];
    if (!servers.length) {
      if (me.admin) {
        message("");
        const card = h("li", "card wide-card");
        card.append(h("h2", "", T("Pair your first server")));
        card.append(h("p", "", T("On the server with CryptBridge, run this command and paste the code it shows here:")));
        card.append(h("pre", "code-box", "sudo cryptbridge player add"));
        card.append(button("primary", T("Add a server"), () => serversDialog(true)));
        el("entries").append(card);
      } else {
        message(T("Nothing to watch yet. An administrator has to give your account folders first."));
      }
      return;
    }
    message("");
    servers.forEach((s) => {
      const li = h("li", "entry");
      const open = button("entry-main", "", () => go(s.id, "/"));
      open.append(h("span", "icon icon-server", ""), h("span", "entry-name", s.name), h("span", "entry-meta", new URL(s.url).host));
      li.append(open);
      el("entries").append(li);
    });
  }

  function renderContinue() {
    const list = el("continue-list");
    list.replaceChildren();
    const atTop = here.server === null || here.path === "/";
    const items = [...progress.entries()]
      .map(([key, p]) => ({ server: parseInt(key, 10), path: key.slice(key.indexOf("|") + 1), ...p }))
      .filter((p) => serverById(p.server) && (here.server === null || p.server === here.server) && VaultViewer.unfinished(p.pos, p.dur))
      .sort((a, b) => b.at - a.at)
      .slice(0, 6);
    el("continue").hidden = !atTop || !items.length;
    items.forEach((p) => {
      const li = h("li", "card continue-card");
      const name = baseName(p.path);
      const open = button("entry-main", "", () => openViewer(p.server, { name, path: p.path, dir: false }, null));
      open.append(h("span", "entry-name", name.replace(/\.[^.]+$/, "")),
        h("span", "entry-meta", parent(p.path).slice(1) + " · " + T("{0} of {1}", VaultViewer.clock(p.pos), VaultViewer.clock(p.dur))));
      const bar = h("div", "progress");
      const fill = h("div", "progress-fill");
      fill.style.width = Math.min(100, (100 * p.pos) / p.dur).toFixed(1) + "%";
      bar.append(fill);
      li.append(open, bar);
      li.append(button("link muted", T("Remove from the list"), () => forgetProgress(p.server, p.path).then(renderContinue)));
      list.append(li);
    });
  }

  /** Over the folder: the buttons to change it (administrators, inside a vault), then order and view. */
  function renderToolbar() {
    const bar = el("toolbar");
    bar.replaceChildren();
    if (canChange(here.server) && here.path !== "/") {
      const acts = h("div", "tool-actions");
      acts.append(button("ghost", T("New folder"), newFolder));
      const upload = document.createElement("input");
      upload.type = "file";
      upload.multiple = true;
      upload.hidden = true;
      upload.addEventListener("change", () => {
        uploadFiles(here.server, here.path, [...upload.files]);
        upload.value = "";
      });
      acts.append(upload, button("ghost", T("Upload"), () => upload.click()));
      acts.append(button("ghost", T("Load from the internet"), () => fetcher.fetchDialog(here.server, here.path)));
      acts.append(button("ghost", T("Trash"), () => trashDialog(here.server, "/" + here.path.split("/")[1])));
      bar.append(acts);
    }
    if (entries.length) bar.append(browse.controls(redrawFolder));
    bar.hidden = !bar.childElementCount;
  }

  function renderEntries() {
    const list = el("entries");
    list.replaceChildren();
    list.className = "entries view-" + browse.view();
    const filter = el("filter").value.trim().toLowerCase();
    const shown = browse.sorted(entries).filter((e) => !filter || e.name.toLowerCase().includes(filter));
    if (shown.length && browse.view() === "compact") list.append(browse.head(redrawFolder));
    shown.forEach((e) => {
      const li = h("li", "entry");
      const open = button("entry-main", "", () => openEntry(e));
      open.append(...browse.face(e, kindOf(e)));
      open.title = e.name;
      li.append(open);
      const p = progress.get(here.server + "|" + e.path);
      if (p && VaultViewer.unfinished(p.pos, p.dur)) {
        const bar = h("div", "progress");
        const fill = h("div", "progress-fill");
        fill.style.width = Math.min(100, (100 * p.pos) / p.dur).toFixed(1) + "%";
        bar.append(fill);
        li.append(bar);
      }
      const more = button("entry-more", "⋯", (ev) => entryMenu(e, ev.currentTarget));
      more.setAttribute("aria-label", T("More for {0}", e.name));
      li.append(more);
      list.append(li);
    });
  }

  async function openEntry(e) {
    if (e.dir) {
      go(here.server, e.path);
      return;
    }
    const kind = kindOf(e);
    if (kind === "file") {
      try {
        location.href = await fileUrl(here.server, e.path, true);
      } catch (err) {
        toast(err.message, true);
      }
      return;
    }
    openViewer(here.server, e, entries);
  }

  async function openViewer(serverId, entry, siblings) {
    let info;
    try {
      info = await ping(serverId);
    } catch (e) {
      toast(e.message, true);
      return;
    }
    if (!siblings) {
      // From "continue watching": the folder is needed for its subtitles.
      try {
        const folder = parent(entry.path);
        const data = await srv(serverId, "r", "GET", "/v1/list?path=" + encodeURIComponent(folder));
        siblings = data.entries.map((e) => Object.assign(e, { path: join(folder, e.name) }));
      } catch (e) {
        siblings = [];
      }
    }
    const s = serverById(serverId);
    VaultViewer.open({
      T, toast,
      server: { id: serverId, name: s.name, admin: canChange(serverId), ffmpeg: !!info.ffmpeg },
      path: entry.path, name: entry.name, kind: kindOf(entry), siblings,
      fileUrl: (path, download, fresh) => fileUrl(serverId, path, download, fresh),
      fetchText: async (path) => {
        const res = await fetch(await fileUrl(serverId, path, false), { credentials: "omit", mode: "cors" });
        if (!res.ok) throw new Error(String(res.status));
        return res.text();
      },
      probe: (path) => srv(serverId, "r", "GET", "/v1/probe?path=" + encodeURIComponent(path)).catch(() => null),
      progress: (path) => progress.get(serverId + "|" + path) || null,
      saveProgress: (path, pos, dur) => {
        progress.set(serverId + "|" + path, { pos, dur, at: Date.now() / 1000 });
        api("progress_save", { server: serverId, path, pos, dur }, null, true).catch(() => { /* not worth a message */ });
      },
      forgetProgress: (path) => forgetProgress(serverId, path),
      startJob: (kind, path, params) => startJob(serverId, kind, path, params),
      onClose: () => {
        renderContinue();
        if (here.server === serverId) renderEntries();
      },
    });
  }

  async function forgetProgress(serverId, path) {
    progress.delete(serverId + "|" + path);
    await api("progress_forget", { server: serverId, path }).catch(() => {});
  }

  /* --- menus and dialogs ---------------------------------------------------- */

  let openMenu = null;
  function closeMenu() {
    if (openMenu) openMenu.remove();
    openMenu = null;
  }

  /** A small menu under the element "at": items are [text, function, danger?]. */
  function menu(at, items) {
    closeMenu();
    const m = h("div", "menu");
    m.setAttribute("role", "menu");
    items.forEach(([text, fn, danger]) => {
      const b = button(danger ? "danger-text" : "", text, () => {
        closeMenu();
        fn();
      });
      b.setAttribute("role", "menuitem");
      m.append(b);
    });
    document.body.append(m);
    const r = at.getBoundingClientRect();
    m.style.top = Math.min(r.bottom + 4, window.innerHeight - m.offsetHeight - 8) + "px";
    m.style.left = Math.max(8, Math.min(r.right - m.offsetWidth, window.innerWidth - m.offsetWidth - 8)) + "px";
    openMenu = m;
    const first = m.querySelector("button");
    if (first) first.focus();
  }

  document.addEventListener("click", (ev) => {
    if (openMenu && !openMenu.contains(ev.target) && !ev.target.closest("#menu-button, .entry-more")) closeMenu();
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") closeMenu();
  });

  /**
   * A dialog over the page. fill(box, close) builds its inside; the
   * promise ends with what close() was given.
   */
  function dialog(title, fill) {
    return new Promise((resolve) => {
      const overlay = h("div", "overlay");
      const box = h("div", "dialog");
      box.setAttribute("role", "dialog");
      box.setAttribute("aria-modal", "true");
      box.append(h("h2", "", title));
      overlay.append(box);
      const done = (value) => {
        overlay.remove();
        document.removeEventListener("keydown", onKey);
        resolve(value);
      };
      const onKey = (ev) => {
        // Only the dialog on top closes (one can open over another).
        const open = document.querySelectorAll(".overlay");
        if (ev.key === "Escape" && open[open.length - 1] === overlay) done(null);
      };
      document.addEventListener("keydown", onKey);
      overlay.addEventListener("mousedown", (ev) => {
        if (ev.target === overlay) done(null);
      });
      fill(box, done);
      document.body.append(overlay);
      const focus = box.querySelector("input, textarea, select, .primary");
      if (focus) focus.focus();
    });
  }

  function field(label, input, hint) {
    const f = h("label", "field", null, h("span", "", label), input);
    if (hint) f.append(h("span", "hint", hint));
    return f;
  }

  function input(value, attrs) {
    const i = document.createElement("input");
    i.value = value || "";
    Object.entries(attrs || {}).forEach(([k, v]) => i.setAttribute(k, v));
    return i;
  }

  function askText(title, label, value, okText) {
    return dialog(title, (box, done) => {
      const i = input(value, { maxlength: "200" });
      const form = h("form", "", null, field(label, i));
      form.addEventListener("submit", (ev) => {
        ev.preventDefault();
        if (i.value.trim()) done(i.value.trim());
      });
      form.append(h("div", "dialog-buttons", null, button("ghost", T("Cancel"), () => done(null)), h("button", "primary", okText || T("Save"))));
      box.append(form);
      if (value) {
        const dot = value.lastIndexOf(".");
        setTimeout(() => i.setSelectionRange(0, dot > 0 ? dot : value.length), 0);
      }
    });
  }

  function confirmDialog(title, text, okText, danger) {
    return dialog(title, (box, done) => {
      box.append(h("p", "", text));
      box.append(h("div", "dialog-buttons", null, button("ghost", T("Cancel"), () => done(false)),
        button(danger ? "primary danger-bg" : "primary", okText, () => done(true))));
    });
  }

  /* --- the file manager (administrators) -------------------------------------- */

  function entryMenu(e, at) {
    const kind = kindOf(e);
    const items = [];
    if (e.dir) items.push([T("Open"), () => openEntry(e)]);
    else if (kind !== "file") items.push([kind === "image" ? T("Show") : T("Play"), () => openEntry(e)]);
    if (!e.dir) {
      items.push([T("Download"), async () => {
        try {
          location.href = await fileUrl(here.server, e.path, true);
        } catch (err) {
          toast(err.message, true);
        }
      }]);
    }
    if (canChange(here.server) && here.path !== "/") {
      items.push([T("Rename"), () => renameEntry(e)]);
      items.push([T("Move"), () => moveEntry(e)]);
      const info = serverInfo.get(here.server) || {};
      if (kind === "video" && info.ffmpeg) {
        if (!/\.mp4$/i.test(e.name)) items.push([T("Convert to MP4"), () => startJob(here.server, "remux", e.path, {}).then(() => toast(T("The server converts the file now. You find it next to the original as {0}.", e.name.replace(/\.[^.]+$/, "") + ".mp4"))).catch((err) => toast(err.message, true))]);
        items.push([T("Cut"), () => openViewer(here.server, e, entries)]);
      }
      items.push([T("Move to the trash"), () => trashEntry(e), true]);
    }
    menu(at, items);
  }

  /** Runs a change on the current server, then shows the folder again. */
  async function change(body, done) {
    try {
      const serverId = here.server;
      const answer = await srv(serverId, "a", "POST", "/v1/op", body);
      if ((body.op === "rename" || body.op === "move") && answer.path) {
        // What accounts were given, and where they stopped watching, goes along to the new place.
        await api("access_moved", { server: serverId, from: body.path, to: answer.path }).catch((e) => toast(e.message, true));
      }
      if (done) toast(done);
      await show();
      return answer;
    } catch (err) {
      toast(err.message, true);
      return null;
    }
  }

  async function newFolder() {
    const name = await askText(T("New folder"), T("Name"), "", T("Create"));
    if (name) change({ op: "mkdir", path: here.path, name });
  }

  async function renameEntry(e) {
    const name = await askText(T("Rename"), T("New name"), e.name, T("Rename"));
    if (name && name !== e.name) change({ op: "rename", path: e.path, name });
  }

  async function trashEntry(e) {
    const ok = await confirmDialog(T("Move to the trash?"),
      T("\"{0}\" goes into the trash of its vault. It can be restored there for 30 days, then it is deleted for good.", e.name),
      T("Move to the trash"), true);
    if (ok) change({ op: "trash", path: e.path }, T("Moved to the trash."));
  }

  /** Picks a folder inside the same vault, starting where we are. */
  async function moveEntry(e) {
    const vault = "/" + e.path.split("/")[1];
    const serverId = here.server;
    const target = await dialog(T("Move \"{0}\"", e.name), (box, done) => {
      let at = parent(e.path);
      const where = h("p", "muted");
      const list = h("ul", "picker");
      const load = async () => {
        where.textContent = T("Into: {0}", at);
        list.replaceChildren(h("li", "muted", T("Loading …")));
        try {
          const data = await srv(serverId, "r", "GET", "/v1/list?path=" + encodeURIComponent(at));
          list.replaceChildren();
          if (at !== vault) list.append(h("li", "", null, button("link", "↑ " + T("One folder up"), () => { at = parent(at); load(); })));
          data.entries.filter((x) => x.dir && join(at, x.name) !== e.path).forEach((x) => {
            list.append(h("li", "", null, button("link", x.name, () => { at = join(at, x.name); load(); })));
          });
        } catch (err) {
          list.replaceChildren(h("li", "danger-text", err.message));
        }
      };
      box.append(where, list, h("div", "dialog-buttons", null, button("ghost", T("Cancel"), () => done(null)),
        button("primary", T("Move here"), () => done(at))));
      load();
    });
    if (target && target !== parent(e.path)) change({ op: "move", path: e.path, to: target }, T("Moved."));
  }

  async function trashDialog(serverId, vault) {
    await dialog(T("Trash of {0}", vault.slice(1)), (box, done) => {
      const list = h("ul", "picker");
      box.append(h("p", "muted", T("Deleted files stay here for 30 days, then they are gone for good.")), list,
        h("div", "dialog-buttons", null, button("primary", T("Close"), () => done(null))));
      const load = async () => {
        list.replaceChildren(h("li", "muted", T("Loading …")));
        try {
          const data = await srv(serverId, "a", "GET", "/v1/trash?vault=" + encodeURIComponent(vault.slice(1)));
          list.replaceChildren();
          if (!data.entries.length) list.append(h("li", "muted", T("The trash is empty.")));
          data.entries.forEach((t) => {
            const li = h("li", "trash-row");
            li.append(h("div", "", null, h("strong", "selectable", t.name),
              h("div", "hint", T("from {0}, deleted on {1}", parent(t.from), date(t.at)) + (t.size ? " · " + size(t.size) : ""))));
            const act = async (op) => {
              try {
                await srv(serverId, "a", "POST", "/v1/op", { op, path: t.path });
                toast(op === "restore" ? T("Restored.") : T("Deleted for good."));
                load();
                if (here.server === serverId) show();
              } catch (err) {
                toast(err.message, true);
              }
            };
            li.append(h("div", "row", null, button("link", T("Restore"), () => act("restore")),
              button("link danger-text", T("Delete for good"), async () => {
                if (await confirmDialog(T("Delete for good?"), T("\"{0}\" cannot be restored afterwards.", t.name), T("Delete for good"), true)) act("delete");
              })));
            list.append(li);
          });
        } catch (err) {
          list.replaceChildren(h("li", "danger-text", err.message));
        }
      };
      load();
    });
  }

  /* --- uploads, in parts that survive a hiccup --------------------------------- */

  const PART = 16 * 1024 * 1024;

  async function uploadFiles(serverId, folder, files) {
    const panel = h("div", "card upload-panel");
    el("toolbar").after(panel);
    for (const file of files) {
      const line = h("div", "");
      const label = h("span", "", file.name);
      const bar = h("div", "progress");
      const fill = h("div", "progress-fill");
      bar.append(fill);
      line.append(label, bar);
      panel.append(line);
      const path = join(folder, file.name);
      let offset = 0;
      try {
        while (offset < file.size || offset === 0) {
          const end = Math.min(offset + PART, file.size);
          const last = end >= file.size;
          let answer;
          try {
            answer = await srv(serverId, "a", "PUT", "/v1/upload?path=" + encodeURIComponent(path) + "&offset=" + offset + (last ? "&done=1" : ""), file.slice(offset, end));
          } catch (err) {
            if (err.status === 409 && err.data && typeof err.data.have === "number" && err.data.have <= file.size) {
              offset = err.data.have; // the server has more or less than we thought: go on from there
              continue;
            }
            throw err;
          }
          offset = answer.have;
          fill.style.width = (file.size ? (100 * offset) / file.size : 100).toFixed(1) + "%";
          if (last) break;
        }
        label.textContent = "✓ " + file.name;
      } catch (err) {
        label.textContent = "✗ " + file.name + ": " + err.message;
        label.className = "danger-text";
      }
    }
    toast(T("Upload finished. The server sends the files on to the cloud now."));
    setTimeout(() => panel.remove(), 6000);
    if (here.server === serverId && here.path === folder) show();
  }

  /* --- jobs: cutting and converting on the server ------------------------------- */

  let jobs = [];
  let jobTimer = 0;
  const jobServers = new Set();

  async function startJob(serverId, kind, path, params) {
    const answer = await srv(serverId, "a", "POST", "/v1/job", Object.assign({ kind, path }, params));
    jobServers.add(serverId);
    // Known as waiting at once: a job that ends before the next look still says how it ended.
    if (answer.job) jobs.push(Object.assign(answer.job, { server: serverId }));
    pollJobs();
    return answer;
  }

  async function pollJobs() {
    clearTimeout(jobTimer);
    const all = [];
    for (const id of jobServers) {
      try {
        const data = await srv(id, "a", "GET", "/v1/jobs");
        data.jobs.forEach((j) => all.push(Object.assign(j, { server: id })));
      } catch (e) {
        /* the next round tries again */
      }
    }
    const before = new Map(jobs.map((j) => [j.server + j.id, j.state]));
    jobs = all;
    jobs.forEach((j) => {
      const was = before.get(j.server + j.id);
      if (was && was !== j.state && (j.state === "done" || j.state === "failed")) {
        toast(j.state === "done" ? T("Done: {0}", (j.result || []).map(baseName).join(", ")) : T("Failed: {0}", reasonText(j.message) || j.message), j.state === "failed");
        if (here.server === j.server && j.state === "done") show();
      }
    });
    const running = jobs.filter((j) => ["waiting", "running", "copying"].includes(j.state)).length;
    el("jobs-button").hidden = !jobs.length;
    el("jobs-count").hidden = !running;
    el("jobs-count").textContent = String(running);
    if (jobsBox) renderJobs();
    if (running || jobsBox) jobTimer = setTimeout(pollJobs, 2000);
  }

  let jobsBox = null;
  const ACTIVE = ["waiting", "running", "copying"];
  function forgetJob(serverId, body) {
    return srv(serverId, "a", "POST", "/v1/job/forget", body).then(pollJobs).catch((e) => toast(e.message, true));
  }

  function renderJobs() {
    const STATES = { waiting: T("waiting"), running: T("running"), copying: T("saving into the vault"), done: T("done"),
      failed: T("failed"), cancelled: T("cancelled") };
    const WHAT = { cut: T("Cut"), remux: T("Convert to MP4"), fetch: T("Load from the internet") };
    jobsBox.replaceChildren();
    if (!jobs.length) jobsBox.append(h("li", "muted", T("No jobs yet.")));
    jobs.forEach((j) => {
      const li = h("li", "trash-row");
      // A download shows what it brought, or where it comes from and where it goes.
      const title = j.kind === "fetch" ? ((j.result || []).map(baseName).join(", ") || j.source || "?") : baseName(j.path);
      const what = (WHAT[j.kind] || j.kind) + (j.kind === "fetch" ? " " + T("into {0}", j.path) : "");
      const text = h("div", "", null, h("strong", "selectable", title),
        h("div", "hint", what + " · " + (STATES[j.state] || j.state) + (j.message ? " · " + (reasonText(j.message) || j.message) : "")));
      if (["running", "copying"].includes(j.state)) {
        const bar = h("div", "progress");
        const fill = h("div", "progress-fill");
        fill.style.width = (100 * j.progress).toFixed(0) + "%";
        bar.append(fill);
        text.append(bar);
      }
      li.append(text);
      if (ACTIVE.includes(j.state)) {
        li.append(button("link danger-text", T("Stop"), () => srv(j.server, "a", "POST", "/v1/job/cancel", { id: j.id }).then(pollJobs).catch((e) => toast(e.message, true))));
      } else {
        li.append(button("link", T("Remove"), () => forgetJob(j.server, { id: j.id })));
      }
      jobsBox.append(li);
    });
  }

  el("jobs-button").addEventListener("click", async () => {
    await dialog(T("Jobs on the servers"), (box, done) => {
      jobsBox = h("ul", "picker");
      const clear = button("ghost", T("Remove the finished ones"), () => {
        new Set(jobs.filter((j) => !ACTIVE.includes(j.state)).map((j) => j.server)).forEach((id) => forgetJob(id, { all: true }));
      });
      box.append(jobsBox, h("div", "dialog-buttons", null, clear, button("primary", T("Close"), () => done(null))));
      renderJobs();
      pollJobs();
    });
    jobsBox = null;
  });

  /* --- the main menu ----------------------------------------------------------- */

  el("menu-button").addEventListener("click", (ev) => {
    const items = [];
    if (me.admin) {
      items.push([T("Servers"), () => serversDialog(false)]);
      items.push([T("Accounts"), usersDialog]);
      if (servers.some((s) => s.admin)) items.push([T("Portal logins"), () => fetcher.loginsDialog()]);
    }
    items.push([T("Change my password"), passwordDialog]);
    items.push([T("Light or dark"), switchTheme]);
    items.push([T("Sign out"), signOut]);
    menu(ev.currentTarget, items);
  });

  // System, then light, then dark. Remembered per device in a cookie, so the server sets it before the first paint.
  function switchTheme() {
    const root = document.documentElement;
    const next = { "": "light", light: "dark", dark: "" }[root.dataset.theme || ""];
    if (next) root.dataset.theme = next;
    else delete root.dataset.theme;
    document.cookie = "app_theme=" + next + "; path=" + location.pathname.replace(/[^/]*$/, "") + "; max-age=31536000; samesite=lax";
    toast(next === "" ? T("Theme: like the system") : next === "light" ? T("Theme: light") : T("Theme: dark"));
  }

  async function signOut() {
    try {
      await api("logout", {});
      location.reload();
    } catch (e) {
      toast(e.message, true);
    }
  }

  // Servers, accounts and the password: settings.js.
  const settings = VaultSettings({
    T, h, button, input, field, dialog, askText, confirmDialog, toast, api, srv, ping, reloadState, show,
    serverInfo, tokens,
    servers: () => servers,
    me: () => me,
  });
  const { passwordDialog, serversDialog, usersDialog } = settings;

  // Loading from the internet and the portal logins: fetch.js.
  const fetcher = VaultFetch({ T, h, button, input, field, dialog, confirmDialog, toast, srv, startJob, servers: () => servers });

  /* --- start ----------------------------------------------------------------- */

  async function reloadState() {
    const state = await api("state");
    me = state.me;
    servers = state.servers;
    progress = new Map(state.progress.map((p) => [p.server + "|" + p.path, { pos: p.pos, dur: p.dur, at: p.at }]));
  }

  el("filter").addEventListener("input", renderEntries);
  window.addEventListener("hashchange", show);

  reloadState().then(() => {
    if (me.admin) servers.filter((s) => s.admin).forEach((s) => jobServers.add(s.id));
    show();
    if (me.admin && jobServers.size) pollJobs();
  }).catch((e) => message(e.message));
})();
