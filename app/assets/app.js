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
  // action: [text, function] for a button in the note ("Undo"); the note then stays 10 seconds.
  function toast(text, bad, action) {
    const n = el("toast");
    n.replaceChildren(document.createTextNode(text));
    if (action) {
      n.append(" ", button("toast-action", action[0], () => {
        n.hidden = true;
        action[1]();
      }));
    }
    n.classList.toggle("bad", !!bad);
    n.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { n.hidden = true; }, action ? 10000 : bad ? 8000 : 3500);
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
  // The search: search.js.
  const search = VaultSearch({ srv: (...a) => srv(...a) });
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
   * the address of a video); administrators use their token for everything,
   * except for "purpose": "download" and "link" (30 minutes) hold the one
   * file for everybody, as their address leaves the page.
   */
  async function token(serverId, scope, fresh, file, purpose) {
    const one = file && (purpose || !(me && me.admin)) ? file : "";
    const key = serverId + "|" + scope + (one ? "|" + one : "") + (purpose ? "|" + purpose : "");
    const t = tokens.get(key);
    if (!fresh && t && t.exp - Date.now() / 1000 > 120) return t;
    const params = { server: serverId, scope };
    if (one) params.file = one;
    if (purpose) params.for = purpose;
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
    "still uploading to the cloud": T("The server is still uploading this file to the cloud. Rename, move or delete it when that is done (the list shows it)."),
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
    if (reason === "original deleted") return T("The original is deleted.");
    return null;
  }

  function serverError(status, reason) {
    return reasonText(reason) || T("The server refused: {0}", reason || status);
  }

  /** A request to the player service of a server. Gives the JSON answer. */
  async function srv(serverId, scope, method, route, body) {
    // The folders change: search them afresh (the file manager's ops update what was found themselves).
    if (method !== "GET" && route !== "/v1/op") search.forget(serverId);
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

  async function fileUrl(serverId, path, download, fresh, purpose) {
    const t = await token(serverId, "r", fresh, path, download ? purpose || "download" : "");
    return t.url + "/v1/file" + encodePath(path) + "?t=" + encodeURIComponent(t.token) + (download ? "&dl=1" : "");
  }

  /**
   * downloadFile saves a file of a server. The app from the home screen of an
   * iPhone or iPad cannot ask where to save (it loaded the whole film without
   * a question), so there a small window offers Safari, which asks, or the
   * link to copy. Both carry a link for this one file, valid 30 minutes; the
   * address is fetched first, so the tap in the window can use it at once.
   */
  async function downloadFile(serverId, path) {
    let url;
    try {
      url = await fileUrl(serverId, path, true, isApple && isStandalone(), isApple && isStandalone() ? "link" : "");
    } catch (err) {
      toast(err.message, true);
      return;
    }
    if (!(isApple && isStandalone())) {
      location.href = url;
      return;
    }
    const name = path.slice(path.lastIndexOf("/") + 1);
    await dialog(T("Download"), (box, done) => {
      box.append(h("p", "selectable", name),
        h("p", "hint", T("In the app iOS cannot ask where to save a file. Safari can: it asks and puts the file into Files > Downloads.")),
        h("p", "hint", T("The link opens only this file and is valid for 30 minutes. Do not pass it on.")));
      const safari = button("primary", T("Download in Safari"), () => {
        // Safari's own way in, from iOS 17 on: x-safari-https://…
        location.href = "x-safari-" + url;
        done(true);
      });
      const copy = button("ghost", T("Copy link"), () => {
        let copying;
        try {
          copying = navigator.clipboard.writeText(url);
        } catch (e) {
          copying = Promise.reject(e);
        }
        copying.then(() => {
          toast(T("Link copied. Paste it into Safari; it is valid for 30 minutes."));
          done(true);
        }, () => {
          // No clipboard: the link to copy by hand.
          const field = h("textarea", "selectable");
          field.value = url;
          field.readOnly = true;
          field.rows = 4;
          copy.replaceWith(field);
          field.focus();
          field.select();
        });
      });
      box.append(h("div", "dialog-buttons", null, button("ghost", T("Cancel"), () => done(null)), copy, safari));
    });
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
    if (!me) return; // an address change before the first state came: the start shows it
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
    el("toolbar").classList.remove("searching");
    lastFound = null;
    searchRun++;
    if (selecting && location.hash !== selectingAt) startSelecting(false);
    selectingAt = location.hash;
    // Back to the page of a search: the search comes back with it.
    const again = returnSearch && returnSearch.hash === location.hash ? returnSearch.q : "";
    if (again) returnSearch = null;
    renderScope();
    renderCrumbs();
    renderUp();
    renderContinue();
    if (here.server === null) {
      showServers();
      focusCameFrom();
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
      watchUploads();
      if (again) {
        el("filter").value = again;
        onSearch();
      }
      focusCameFrom();
    } catch (e) {
      entries = [];
      message(e.message);
    }
  }

  /* --- one folder up, like a file manager ----------------------------------- */

  // From a folder to its parent, from a vault to the list of vaults, from
  // there to the servers (when there is more than one). null at the top.
  function upTarget() {
    if (here.server === null) return null;
    if (here.path !== "/") return { server: here.server, path: parent(here.path) };
    return servers.length !== 1 ? { server: null, path: "/" } : null;
  }

  function renderUp() {
    const to = upTarget();
    el("up").hidden = !to;
    if (!to) return;
    let name = T("Servers");
    if (to.server !== null) {
      const s = serverById(to.server);
      name = to.path === "/" ? (s ? s.name : "?") : baseName(to.path);
    }
    el("up-name").textContent = T("Up to {0}", name);
    el("up").title = T("One folder up") + " (Alt+↑, ⌫)";
  }

  // The folder we came up from gets the focus, so the arrow keys go on from there.
  let cameFrom = null;
  function goUp() {
    const to = upTarget();
    if (!to) return;
    cameFrom = here.server === null ? null : here.path === "/" ? "server:" + here.server : here.path;
    go(to.server, to.path);
  }
  function focusCameFrom() {
    if (!cameFrom) return;
    const b = [...el("entries").querySelectorAll(".entry-main")].find((x) => x.dataset.key === cameFrom);
    cameFrom = null;
    if (b) {
      b.focus();
      b.scrollIntoView({ block: "nearest" });
    }
  }
  el("up").addEventListener("click", goUp);

  // The keys of a file manager on the desktop: arrows through the list,
  // Enter opens (a button does that by itself), Backspace or Alt+Up goes up.
  // Delete twice within 3 seconds: into the trash (the chosen ones, or the row with the focus).
  let armed = null;
  function deleteKey() {
    let list;
    let sid;
    if (selecting && selected.size) {
      list = [...selected.values()];
      sid = list[0].sid;
      list = list.map((x) => x.e);
    } else {
      const info = rowInfo.get(document.activeElement);
      if (!info || !canEdit(info.sid, info.e)) return false;
      sid = info.sid;
      list = [info.e];
    }
    const key = sid + "|" + list.map((e) => e.path).join("|");
    if (armed && armed.key === key && Date.now() < armed.until) {
      armed = null;
      // The focus goes on to the next row.
      const rows = [...el("entries").querySelectorAll(".entry-main")];
      const at = rows.indexOf(document.activeElement);
      const next = rows.slice(at + 1).concat(rows.slice(0, Math.max(0, at)).reverse()).find((b) => !list.some((e) => e.path === b.dataset.key));
      if (next) cameFrom = next.dataset.key;
      trashEntries(sid, list);
    } else {
      armed = { key, until: Date.now() + 3000 };
      toast(list.length === 1 ? T("Press Delete again to delete \"{0}\".", list[0].name) : T("Press Delete again to delete {0} items.", list.length));
    }
    return true;
  }

  document.addEventListener("keydown", (ev) => {
    if (ev.defaultPrevented || openMenu || document.querySelector(".overlay, .viewer")) return;
    const typing = ev.target.closest && ev.target.closest("input, textarea, select, [contenteditable]");
    if (ev.key === "Delete" && !typing && !ev.altKey && !ev.ctrlKey && !ev.metaKey) {
      if (deleteKey()) ev.preventDefault();
      return;
    }
    if (ev.key === "Escape" && selecting && !typing) {
      startSelecting(false);
      return;
    }
    if ((ev.key === "Backspace" && !typing && !ev.altKey && !ev.ctrlKey && !ev.metaKey) ||
      (ev.key === "ArrowUp" && ev.altKey && !ev.ctrlKey && !ev.metaKey)) {
      if (upTarget()) {
        ev.preventDefault();
        goUp();
      }
      return;
    }
    if (typing || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    if (ev.key === "/") {
      ev.preventDefault();
      el("filter").focus();
      return;
    }
    if (ev.shiftKey) return;
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1, Home: -1e9, End: 1e9 }[ev.key];
    if (!step) return;
    const items = [...el("entries").querySelectorAll(".entry-main")];
    if (!items.length) return;
    const at = items.indexOf(document.activeElement);
    const next = at < 0 && Math.abs(step) === 1 ? 0 : Math.max(0, Math.min(items.length - 1, at + step));
    ev.preventDefault();
    items[next].focus();
    items[next].scrollIntoView({ block: "nearest" });
  });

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
    const filter = el("filter").value.trim();
    servers.filter((s) => !filter || search.score(s.name, filter) > 0).forEach((s) => {
      const li = h("li", "entry");
      const open = button("entry-main", "", () => go(s.id, "/"));
      open.dataset.key = "server:" + s.id;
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
    const closed = continueClosed();
    el("continue-count").textContent = items.length ? "(" + items.length + ")" : "";
    el("continue-toggle").textContent = closed ? T("Show") : T("Hide");
    el("continue-toggle").setAttribute("aria-expanded", String(!closed));
    list.hidden = closed;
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
      const x = button("card-x", "×", () => forgetProgress(p.server, p.path).then(renderContinue));
      x.title = T("Remove from the list");
      x.setAttribute("aria-label", T("Remove {0} from the list", name));
      li.append(open, bar, x);
      list.append(li);
    });
  }

  // Folded or open, remembered per device.
  function continueClosed() {
    try {
      return localStorage.getItem("vp-continue-closed") === "1";
    } catch (e) {
      return false;
    }
  }
  el("continue-toggle").addEventListener("click", () => {
    try {
      if (continueClosed()) localStorage.removeItem("vp-continue-closed");
      else localStorage.setItem("vp-continue-closed", "1");
    } catch (e) {
      // a browser without storage: it stays open
    }
    renderContinue();
  });

  /** Over the folder: the buttons to change it (administrators, inside a vault), then order and view. */
  function renderToolbar() {
    const bar = el("toolbar");
    bar.replaceChildren();
    const acts = h("div", "tool-actions");
    if (canChange(here.server) && here.path !== "/") {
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
      if (entries.length) acts.append(selectButton(here.server));
    }
    // Everyone: the server's drive forgets what it keeps of this folder and reads it from the cloud.
    if (here.server !== null && here.path !== "/") {
      const fresh = button("ghost", T("Read afresh"), () => readAfresh(fresh));
      fresh.title = T("Reads this folder fresh from the cloud, for example after restoring a file in the cloud's own trash.");
      acts.append(fresh);
    }
    if (acts.childElementCount) bar.append(acts);
    if (entries.length) bar.append(browse.controls(redrawFolder));
    bar.hidden = !bar.childElementCount;
  }

  function renderEntries() {
    const list = el("entries");
    list.replaceChildren();
    list.className = "entries view-" + browse.view();
    const filter = el("filter").value.trim();
    const shown = browse.sorted(entries).filter((e) => !filter || search.score(e.name, filter) > 0);
    if (shown.length && browse.view() === "compact") list.append(browse.head(redrawFolder));
    shown.forEach((e) => {
      const li = h("li", "entry");
      const open = button("entry-main", "", () => (selecting ? pick(li) : openEntry(e)));
      open.dataset.key = e.path;
      selectable(li, open, here.server, e);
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
    renderSelectBar();
  }

  async function openEntry(e) {
    if (e.dir) {
      go(here.server, e.path);
      return;
    }
    const kind = kindOf(e);
    if (kind === "file") {
      downloadFile(here.server, e.path);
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
      download: (path) => downloadFile(serverId, path),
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
        if (here.server === serverId) redrawList();
      },
      // Back and forth through the files of the same kind in the folder, in its order.
      neighbour: (step) => {
        const list = browse.sorted(siblings).filter((x) => !x.dir && kindOf(x) === kindOf(entry));
        const i = list.findIndex((x) => x.path === entry.path);
        return i < 0 ? null : list[i + step] || null;
      },
      openOther: (other) => openViewer(serverId, other, siblings),
      trash: canEdit(serverId, entry) ? async () => {
        const ok = await trashEntries(serverId, [entry]);
        const i = siblings.findIndex((x) => x.path === entry.path);
        if (ok && i >= 0) siblings.splice(i, 1);
        return ok;
      } : null,
      // From a search or from "continue watching": the folder of the file, on request.
      openFolder: siblings === null || here.server !== serverId || parent(entry.path) !== here.path ? () => {
        leaveSearch();
        cameFrom = entry.path;
        go(serverId, parent(entry.path));
      } : null,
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

  // Inside a vault (not a vault itself), on a server that allows changes.
  const canEdit = (serverId, e) => canChange(serverId) && e.path.split("/").filter(Boolean).length >= 2;
  // In the folder shown, or elsewhere (a hit of a search).
  const inHere = (serverId, e) => serverId === here.server && parent(e.path) === here.path && !(searchingVault() && el("filter").value.trim());

  /** The menu of an entry, in a folder or in the hits of a search (serverId). */
  function entryMenu(e, at, serverId) {
    const sid = serverId === undefined ? here.server : serverId;
    const kind = kindOf(e);
    const items = [];
    const openIt = () => (inHere(sid, e) ? openEntry(e) : openFound(sid, e));
    if (e.dir) items.push([T("Open"), openIt]);
    else if (kind !== "file") items.push([kind === "image" ? T("Show") : T("Play"), openIt]);
    if (!e.dir) {
      items.push([T("Download"), () => downloadFile(sid, e.path)]);
    }
    if (!inHere(sid, e)) {
      items.push([T("Open the folder"), () => {
        leaveSearch();
        cameFrom = e.path;
        go(sid, parent(e.path));
      }]);
    }
    if (canEdit(sid, e)) {
      items.push([T("Rename"), () => renameEntry(e, sid)]);
      items.push([T("Move"), () => moveEntries(sid, [e])]);
      const info = serverInfo.get(sid) || {};
      if (kind === "video" && info.ffmpeg) {
        if (!/\.mp4$/i.test(e.name)) items.push([T("Convert to MP4"), () => startJob(sid, "remux", e.path, {}).then(() => toast(T("The server converts the file now. You find it next to the original as {0}.", e.name.replace(/\.[^.]+$/, "") + ".mp4"))).catch((err) => toast(err.message, true))]);
        items.push([T("Cut"), () => openViewer(sid, e, inHere(sid, e) ? entries : null)]);
      }
      items.push([T("Delete"), () => askDelete(sid, [e]), true]);
    }
    menu(at, items);
  }

  /** What is shown again after a change: the hits of the search, or the folder. */
  // While the server still uploads files of this folder, look again every 20 seconds,
  // quietly: only when nothing else is going on in the page.
  let uploadTimer = 0;
  function watchUploads() {
    clearTimeout(uploadTimer);
    if (!entries.some((e) => e.uploading)) return;
    const at = location.hash, sid = here.server, path = here.path;
    uploadTimer = setTimeout(async () => {
      const busy = selecting || el("filter").value || document.querySelector(".overlay, .viewer, .menu") ||
        el("entries").contains(document.activeElement);
      if (location.hash !== at) return;
      if (busy) {
        watchUploads();
        return;
      }
      try {
        const data = await srv(sid, "r", "GET", "/v1/list?path=" + encodeURIComponent(path));
        if (location.hash !== at) return;
        entries = data.entries.map((e) => Object.assign(e, { path: join(path, e.name) }));
        renderEntries();
      } catch (e) {
        return; // the next visit of the folder shows it
      }
      watchUploads();
    }, 20000);
  }

  async function readAfresh(btn) {
    const sid = here.server, path = here.path;
    btn.disabled = true;
    let ok = false;
    try {
      ok = !!(await srv(sid, "r", "GET", "/v1/refresh?path=" + encodeURIComponent(path))).ok;
    } catch (e) {
      // An older CryptBridge has no /v1/refresh: the list is loaded again all the same.
    }
    search.forget(sid);
    if (here.server === sid && here.path === path) await refreshView();
    btn.disabled = false;
    toast(ok ? T("Read fresh from the cloud.") : T("The list is loaded again. (Reading fresh from the cloud needs CryptBridge 0.19.0.)"));
  }

  async function refreshView() {
    const q = el("filter").value.trim();
    if (searchingVault() && q) searchVault(q);
    else await show();
  }

  /** Runs one change on a server (the current one if not given), then shows the list again. */
  async function change(body, done, serverId) {
    const sid = serverId === undefined ? here.server : serverId;
    try {
      const answer = await runOp(sid, body);
      if (done) toast(done);
      await refreshView();
      return answer;
    } catch (err) {
      toast(err.message, true);
      return null;
    }
  }

  async function runOp(sid, body) {
    const answer = await srv(sid, "a", "POST", "/v1/op", body);
    if ((body.op === "rename" || body.op === "move") && answer.path) {
      // What accounts were given, and where they stopped watching, goes along to the new place.
      await api("access_moved", { server: sid, from: body.path, to: answer.path }).catch((e) => toast(e.message, true));
    }
    search.changed(sid, body.op, body.path, answer.path);
    return answer;
  }

  /**
   * Deletes entries for good, one after the other (CryptBridge 0.19.0: the
   * cloud may keep them in its own trash, pCloud does). A server that does
   * not know "remove" yet moves them into its trash as before, and then the
   * toast offers to undo it for 10 seconds. true when at least one went.
   */
  async function trashEntries(sid, list) {
    const slots = [];
    let gone = 0;
    for (const e of list) {
      try {
        try {
          await runOp(sid, { op: "remove", path: e.path });
          gone++;
        } catch (err) {
          if (!(err.status === 400 && err.data && err.data.error === "unknown operation")) throw err;
          slots.push((await runOp(sid, { op: "trash", path: e.path })).path);
        }
      } catch (err) {
        toast(err.message, true);
        break;
      }
    }
    if (!slots.length && !gone) return false;
    await refreshView();
    if (!slots.length) {
      toast(gone === 1 ? T("\"{0}\" is deleted.", list[0].name) : T("{0} items are deleted.", gone));
      return true;
    }
    const text = slots.length === 1 ? T("\"{0}\" is in the trash.", list[0].name) : T("{0} items are in the trash.", slots.length);
    toast(text, false, [T("Undo"), async () => {
      try {
        for (const slot of slots) await srv(sid, "a", "POST", "/v1/op", { op: "restore", path: slot });
        toast(T("Restored."));
      } catch (err) {
        toast(err.message, true);
      }
      search.forget(sid);
      refreshView();
    }]);
    return true;
  }

  async function newFolder() {
    const name = await askText(T("New folder"), T("Name"), "", T("Create"));
    if (name) change({ op: "mkdir", path: here.path, name });
  }

  async function renameEntry(e, sid) {
    const name = await askText(T("Rename"), T("New name"), e.name, T("Rename"));
    if (name && name !== e.name) change({ op: "rename", path: e.path, name }, null, sid);
  }

  /** Picks a folder inside the vault of the entries (all in one vault), starting where the first is, and moves them there. */
  async function moveEntries(serverId, items) {
    const vaultOf = (x) => "/" + x.path.split("/")[1];
    const vault = vaultOf(items[0]);
    if (items.some((x) => vaultOf(x) !== vault)) {
      toast(T("Only entries of one vault can be moved together."), true);
      return;
    }
    const moving = new Set(items.map((x) => x.path));
    const title = items.length === 1 ? T("Move \"{0}\"", items[0].name) : T("Move {0} items", items.length);
    const target = await dialog(title, (box, done) => {
      let at = parent(items[0].path);
      const where = h("p", "muted");
      const list = h("ul", "picker");
      const load = async () => {
        where.textContent = T("Into: {0}", at);
        list.replaceChildren(h("li", "muted", T("Loading …")));
        try {
          const data = await srv(serverId, "r", "GET", "/v1/list?path=" + encodeURIComponent(at));
          list.replaceChildren();
          if (at !== vault) list.append(h("li", "", null, button("link", "↑ " + T("One folder up"), () => { at = parent(at); load(); })));
          data.entries.filter((x) => x.dir && !moving.has(join(at, x.name))).forEach((x) => {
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
    if (!target) return;
    let moved = 0;
    for (const x of items) {
      // A folder cannot go into itself, and what is already there stays.
      if (target === parent(x.path) || target === x.path || target.startsWith(x.path + "/")) continue;
      try {
        await runOp(serverId, { op: "move", path: x.path, to: target });
        moved++;
      } catch (err) {
        toast(err.message, true);
        break;
      }
    }
    if (moved) toast(moved === 1 ? T("Moved.") : T("{0} items moved.", moved));
    await refreshView();
  }

  /* --- choosing several entries ----------------------------------------------- */

  let selecting = false;
  let selectingAt = "";
  const selected = new Map(); // path -> {sid, e}
  const rowInfo = new WeakMap(); // the button of a row -> {sid, e}

  /** A row of a folder or of the hits: known to the keys, with a box when choosing. */
  function selectable(li, open, sid, e) {
    rowInfo.set(open, { sid, e });
    if (!selecting || !canEdit(sid, e)) return;
    const box = document.createElement("input");
    box.type = "checkbox";
    box.className = "pick";
    box.checked = selected.has(e.path);
    box.setAttribute("aria-label", T("Choose {0}", e.name));
    box.addEventListener("change", () => {
      if (box.checked) selected.set(e.path, { sid, e });
      else selected.delete(e.path);
      li.classList.toggle("picked", box.checked);
      renderSelectBar();
    });
    li.classList.add("selecting");
    li.classList.toggle("picked", box.checked);
    li.prepend(box);
  }

  function pick(li) {
    const box = li.querySelector(".pick");
    if (!box) return;
    box.checked = !box.checked;
    box.dispatchEvent(new Event("change"));
  }

  function startSelecting(on) {
    selecting = on;
    selected.clear();
    redrawList();
    renderSelectBar();
  }

  /** The bar at the bottom while choosing: how many, all, move, trash, stop. */
  function renderSelectBar() {
    const bar = el("select-bar");
    bar.hidden = !selecting;
    if (!selecting) return;
    const n = selected.size;
    const list = [...selected.values()];
    const all = button("ghost", T("All"), () => {
      el("entries").querySelectorAll(".pick").forEach((b) => {
        if (!b.checked) {
          b.checked = true;
          b.dispatchEvent(new Event("change"));
        }
      });
    });
    const move = button("ghost", T("Move"), () => moveEntries(list[0].sid, list.map((x) => x.e)));
    const trash = button("primary danger-bg", T("Delete"), () => trashSelected());
    move.disabled = trash.disabled = !n || new Set(list.map((x) => x.sid)).size > 1;
    bar.replaceChildren(h("strong", "", n === 1 ? T("1 chosen") : T("{0} chosen", n)), all, move, trash,
      button("ghost", T("Cancel"), () => startSelecting(false)));
  }

  function trashSelected() {
    const list = [...selected.values()];
    if (!list.length) return;
    askDelete(list[0].sid, list.map((x) => x.e));
  }

  /** From a menu or the bar of the chosen: ask once, then delete. */
  async function askDelete(sid, list) {
    const one = list.length === 1;
    const ok = await confirmDialog(one ? T("Delete \"{0}\"?", list[0].name) : T("Delete {0} items?", list.length),
      (one && list[0].dir ? T("The folder is deleted with everything in it.") + " " : "") +
      T("It cannot be restored here. Your cloud may keep it in its own trash for a while (pCloud does)."), T("Delete"), true);
    if (ok) return trashEntries(sid, list);
    return false;
  }

  // A button "Choose" over a folder or the hits, for accounts that may change files.
  function selectButton(sid) {
    const b = button("ghost", selecting ? T("Stop choosing") : T("Choose several"), () => startSelecting(!selecting));
    b.setAttribute("aria-pressed", String(selecting));
    b.disabled = !canChange(sid);
    return b;
  }

  async function trashDialog(serverId, vault) {
    await dialog(T("Trash of {0}", vault.slice(1)), (box, done) => {
      const list = h("ul", "picker");
      let all = [];
      // Empty the trash: every entry deleted for good, after one question.
      const empty = button("ghost danger-text", T("Empty the trash"), async () => {
        if (!all.length) return;
        const ok = await confirmDialog(T("Empty the trash?"),
          T("All {0} entries in the trash of {1} are deleted for good. This cannot be undone.", all.length, vault.slice(1)), T("Empty the trash"), true);
        if (!ok) return;
        empty.disabled = true;
        let gone = 0;
        for (const t of all) {
          try {
            await srv(serverId, "a", "POST", "/v1/op", { op: "delete", path: t.path });
            gone++;
          } catch (err) {
            toast(err.message, true);
            break;
          }
        }
        if (gone) toast(T("{0} entries deleted for good.", gone));
        load();
      });
      empty.hidden = true;
      box.append(h("p", "muted", T("Deleted files stay here for 30 days, then they are gone for good.")), list,
        h("div", "dialog-buttons", null, empty, button("primary", T("Close"), () => done(null))));
      const load = async () => {
        list.replaceChildren(h("li", "muted", T("Loading …")));
        try {
          const data = await srv(serverId, "a", "GET", "/v1/trash?vault=" + encodeURIComponent(vault.slice(1)));
          all = data.entries;
          empty.hidden = !all.length;
          empty.disabled = false;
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
    if (!isStandalone() && (installPrompt || isApple)) items.push([T("Install as app"), installApp]);
    items.push([T("Theme: like the system"), () => setTheme("")]);
    items.push([T("Sign out"), signOut]);
    menu(ev.currentTarget, items);
  });

  // Like the system (""), light, dark or black (for OLED screens). Remembered
  // per device in a cookie, so the server sets it before the first paint.
  // The button in the bar goes round all four; the menu goes back to the system.
  const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
  const THEMES = ["", "light", "dark", "black"];
  const themeNow = () => {
    const t = document.documentElement.dataset.theme || "";
    return THEMES.includes(t) ? t : "";
  };
  const themeName = (t) => ({ light: T("Theme: light"), dark: T("Theme: dark"), black: T("Theme: black") })[t] || T("Theme: like the system");
  function setTheme(next) {
    const root = document.documentElement;
    if (next) root.dataset.theme = next;
    else delete root.dataset.theme;
    document.cookie = "app_theme=" + next + "; path=" + location.pathname.replace(/[^/]*$/, "") + "; max-age=31536000; samesite=lax";
    // The bar of the phone and of an installed app: black with the black theme, else the navy of the top bar.
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = next === "black" ? "#000000" : "#1c3f78";
    renderThemeButton();
    toast(themeName(next));
  }
  function renderThemeButton() {
    const b = el("theme-button");
    const t = themeNow();
    b.replaceChildren(icon(t === "" ? "auto" : t === "light" ? "sun" : t === "black" ? "black" : "moon"));
    const label = themeName(t) + " · " + T("tap: {0}", themeName(THEMES[(THEMES.indexOf(t) + 1) % THEMES.length]));
    b.title = label;
    b.setAttribute("aria-label", label);
  }
  // A small drawn icon (SVG through the DOM, so the strict CSP stays).
  function icon(name) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", "svg-icon");
    const add = (tag, attrs) => {
      const n = document.createElementNS(ns, tag);
      Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, v));
      svg.append(n);
    };
    if (name === "sun") {
      add("circle", { cx: 12, cy: 12, r: 4.2 });
      add("path", { d: "M12 2.5v2.6M12 18.9v2.6M2.5 12h2.6M18.9 12h2.6M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8" });
    } else if (name === "auto") {
      // Half light, half dark: like the system.
      add("circle", { cx: 12, cy: 12, r: 8.5 });
      add("path", { d: "M12 3.5a8.5 8.5 0 0 1 0 17z", fill: "currentColor" });
    } else if (name === "black") {
      add("path", { d: "M20.5 14.6A8.5 8.5 0 0 1 9.4 3.5a8.5 8.5 0 1 0 11.1 11.1z", fill: "currentColor" });
    } else if (name === "folder") {
      add("path", { d: "M3 6.5A1.5 1.5 0 0 1 4.5 5h4.2l2 2.2h8.8A1.5 1.5 0 0 1 21 8.7v9.8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z" });
    } else {
      add("path", { d: "M20.5 14.6A8.5 8.5 0 0 1 9.4 3.5a8.5 8.5 0 1 0 11.1 11.1z" });
    }
    return svg;
  }
  el("theme-button").addEventListener("click", () => setTheme(THEMES[(THEMES.indexOf(themeNow()) + 1) % THEMES.length]));
  if (darkQuery.addEventListener) darkQuery.addEventListener("change", renderThemeButton);
  renderThemeButton();

  /* --- the app (PWA) ------------------------------------------------------------ */

  // Safari on the iPhone ignores user-scalable=no: pinching is stopped here,
  // double taps by touch-action in app.css.
  ["gesturestart", "gesturechange"].forEach((name) => document.addEventListener(name, (ev) => ev.preventDefault(), { passive: false }));

  // Chrome and Edge offer the installation through an event; Safari on the
  // iPhone and iPad only by hand (Share, Add to Home Screen).
  let installPrompt = null;
  const isApple = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  window.addEventListener("beforeinstallprompt", (ev) => {
    ev.preventDefault();
    installPrompt = ev;
  });
  window.addEventListener("appinstalled", () => {
    installPrompt = null;
    toast(T("Installed: vault-player is now an app on this device."));
  });
  async function installApp() {
    if (installPrompt) {
      const p = installPrompt;
      installPrompt = null;
      p.prompt();
      return;
    }
    await dialog(T("Install as app"), (box, done) => {
      box.append(h("p", "", T("In Safari, tap the share button (the square with the arrow), then \"Add to Home Screen\". The web player then opens like an app, without the bars of the browser.")));
      box.append(h("div", "dialog-buttons", null, button("primary", T("Close"), () => done(null))));
    });
  }
  // Only over https (or on this computer): the browser allows a service worker nowhere else.
  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("?action=sw").catch(() => {
      // no app then, the web player works the same
    });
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
    T, h, button, kindOf, input, field, dialog, askText, confirmDialog, toast, api, srv, ping, reloadState, show,
    serverInfo, tokens,
    servers: () => servers,
    me: () => me,
  });
  const { passwordDialog, serversDialog, usersDialog } = settings;

  // Loading from the internet and the portal logins: fetch.js.
  const fetcher = VaultFetch({ T, h, button, input, field, dialog, confirmDialog, toast, srv, startJob, servers: () => servers });

  /* --- start ----------------------------------------------------------------- */

  // A tab left open over an update (Safari keeps them for days) would go on with the old
  // scripts: back on the screen, it looks for a new version and loads it, when nothing is open.
  let versionCheckedAt = Date.now();
  document.addEventListener("visibilitychange", async () => {
    if (document.hidden || Date.now() - versionCheckedAt < 60000) return;
    versionCheckedAt = Date.now();
    try {
      const state = await api("state");
      const busy = document.querySelector(".viewer, .overlay, .menu") || selecting;
      if (state.version && state.version !== document.body.dataset.version && !busy) location.reload();
    } catch (e) {
      // offline or signed out: the next request says so
    }
  });

  async function reloadState() {
    const state = await api("state");
    me = state.me;
    servers = state.servers;
    progress = new Map(state.progress.map((p) => [p.server + "|" + p.path, { pos: p.pos, dur: p.dur, at: p.at }]));
  }

  /* --- search: this folder, or the whole vault --------------------------------- */

  let scopeVault = false;
  try {
    scopeVault = localStorage.getItem("vp-search-scope") === "vault";
  } catch (e) {
    // no storage: this folder
  }
  const searchingVault = () => scopeVault && here.server !== null;
  // The root of the walk: the vault we are in, or all vaults of the server at its top.
  const vaultRoot = () => (here.path === "/" ? "/" : "/" + here.path.split("/")[1]);

  function renderScope() {
    const b = el("search-scope");
    b.hidden = here.server === null;
    b.textContent = scopeVault ? (here.path === "/" ? T("All vaults") : T("Whole vault")) : T("Folder");
    b.setAttribute("aria-pressed", String(scopeVault));
    b.title = scopeVault ? T("Searching the whole vault. Click to search only this folder.") : T("Searching this folder. Click to search the whole vault with all subfolders.");
    const ph = here.server === null ? T("Search the servers") : scopeVault ? T("Search the whole vault") : T("Search this folder");
    el("filter").placeholder = ph;
    el("filter").setAttribute("aria-label", ph);
  }

  el("search-scope").addEventListener("click", () => {
    scopeVault = !scopeVault;
    try {
      localStorage.setItem("vp-search-scope", scopeVault ? "vault" : "folder");
    } catch (e) {
      // remembered until the page is reloaded
    }
    renderScope();
    onSearch();
    el("filter").focus();
  });

  let searchTimer = 0;
  let searchRun = 0;
  function onSearch() {
    clearTimeout(searchTimer);
    if (here.server === null) {
      el("entries").replaceChildren();
      showServers();
      return;
    }
    const q = el("filter").value.trim();
    if (!searchingVault() || !q) {
      searchRun++;
      lastFound = null;
      message(entries.length ? "" : T("This folder is empty."));
      el("toolbar").classList.remove("searching");
      renderToolbar();
      renderEntries();
      return;
    }
    searchTimer = setTimeout(() => searchVault(q), 200);
  }

  // Leaving the hits for a folder: going back there brings the search back.
  let returnSearch = null;
  function leaveSearch() {
    const q = el("filter").value.trim();
    returnSearch = searchingVault() && q ? { hash: location.hash, q } : null;
  }

  // The last hits, drawn again after the player closes or the order changes.
  let lastFound = null;
  const redrawFound = () => {
    if (lastFound) renderFound(lastFound.server, lastFound.hits);
  };
  // The list under the bar: the hits of a search through the vault, or the folder.
  function redrawList() {
    if (searchingVault() && el("filter").value.trim() && lastFound) redrawFound();
    else renderEntries();
  }

  function searchVault(q) {
    const run = ++searchRun;
    const server = here.server;
    const root = vaultRoot();
    search.walk(server, root, (found) => {
      if (run !== searchRun) return;
      lastFound = { server, hits: search.find(found.list, q, 300) };
      const hits = lastFound.hits;
      renderFound(server, hits);
      let text = found.done ? T("{0} found in {1} folders.", hits.length >= 300 ? "300+" : hits.length, found.folders)
        : T("Searching … {0} folders so far", found.folders);
      if (found.cut) text += " " + T("Stopped after {0} folders.", found.folders);
      if (found.done && !hits.length) text = T("Nothing found for \"{0}\".", q);
      message(text);
    });
  }

  // The hits of a search through the vault: name, folder and size, in the
  // order of the folder view (folders on top), which the bar can change.
  function renderFound(server, hits) {
    const bar = el("toolbar");
    bar.replaceChildren(browse.controls(redrawFound));
    if (canChange(server)) bar.prepend(h("div", "tool-actions", null, selectButton(server)));
    bar.classList.add("searching");
    bar.hidden = false;
    const list = el("entries");
    list.replaceChildren();
    list.className = "entries view-list found";
    browse.sorted(hits).forEach((e) => {
      const li = h("li", "entry");
      const open = button("entry-main", "", () => (selecting ? pick(li) : openFound(server, e)));
      open.dataset.key = e.path;
      selectable(li, open, server, e);
      open.title = e.path;
      const where = parent(e.path).slice(1) || "/";
      open.append(h("span", "icon icon-" + kindOf(e), ""), h("span", "entry-name", e.name),
        h("span", "entry-meta", [where, e.dir ? "" : size(e.size)].filter(Boolean).join(" · ")));
      li.append(open);
      const more = button("entry-more", "⋯", (ev) => entryMenu(e, ev.currentTarget, server));
      more.setAttribute("aria-label", T("More for {0}", e.name));
      li.append(more);
      list.append(li);
    });
    renderSelectBar();
    focusCameFrom();
  }

  async function openFound(server, e) {
    if (e.dir) {
      leaveSearch();
      go(server, e.path);
      return;
    }
    if (kindOf(e) === "file") {
      downloadFile(server, e.path);
      return;
    }
    openViewer(server, e, null);
  }

  el("filter").addEventListener("input", onSearch);
  el("filter").addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && el("filter").value) {
      ev.stopPropagation();
      el("filter").value = "";
      onSearch();
    }
    if (ev.key === "ArrowDown") {
      const first = el("entries").querySelector(".entry-main");
      if (first) {
        ev.preventDefault();
        first.focus();
      }
    }
  });

  window.addEventListener("hashchange", show);

  reloadState().then(() => {
    if (me.admin) servers.filter((s) => s.admin).forEach((s) => jobServers.add(s.id));
    show();
    if (me.admin && jobServers.size) pollJobs();
  }).catch((e) => message(e.message));
})();
