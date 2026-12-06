/* vault-player (https://github.com/burnersen/vault-player)
   Copyright (C) 2026 burnersen
   SPDX-License-Identifier: AGPL-3.0-only

   How a folder is shown: the order (name, date, size, type) and the view
   (list, compact table, tiles). Both are remembered on this device
   (localStorage). Folders always come first, numbers in names count as
   numbers ("Episode 2" before "Episode 10"). app.js calls VaultBrowse(ui)
   once. No innerHTML: text only with textContent. */
"use strict";

window.VaultBrowse = function (ui) {
  const { T, h, button, kindOf, size, date } = ui;

  const SORTS = ["name-asc", "name-desc", "date-desc", "date-asc", "size-desc", "size-asc", "type"];
  const VIEWS = ["list", "compact", "tiles"];
  const KINDS = ["folder", "video", "audio", "image", "file"];

  /** A remembered choice, or the default if there is none or it is unknown (an older or newer release). */
  function remembered(key, allowed, fallback) {
    try {
      const v = localStorage.getItem(key);
      return allowed.includes(v) ? v : fallback;
    } catch (e) {
      return fallback; // private mode in some browsers: nothing is kept, the default holds
    }
  }

  function remember(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (e) {
      // not kept on this device, it still holds until the page is closed
    }
  }

  let sort = remembered("vp-sort", SORTS, "name-asc");
  let view = remembered("vp-view", VIEWS, "list");
  const collator = new Intl.Collator(document.documentElement.lang || undefined, { numeric: true, sensitivity: "base" });

  const byName = (a, b) => collator.compare(a.name, b.name) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  const ext = (e) => (e.dir || e.name.lastIndexOf(".") < 1 ? "" : e.name.slice(e.name.lastIndexOf(".") + 1).toLowerCase());

  function compare(a, b) {
    if (!!a.dir !== !!b.dir) return a.dir ? -1 : 1;
    switch (sort) {
      case "name-desc": return byName(b, a);
      case "date-desc": return (b.mtime || 0) - (a.mtime || 0) || byName(a, b);
      case "date-asc": return (a.mtime || 0) - (b.mtime || 0) || byName(a, b);
      // Folders have no size of their own: among them the name decides.
      case "size-desc": return (a.dir ? 0 : (b.size || 0) - (a.size || 0)) || byName(a, b);
      case "size-asc": return (a.dir ? 0 : (a.size || 0) - (b.size || 0)) || byName(a, b);
      case "type": return KINDS.indexOf(kindOf(a)) - KINDS.indexOf(kindOf(b)) || collator.compare(ext(a), ext(b)) || byName(a, b);
      default: return byName(a, b);
    }
  }

  /** A sorted copy. */
  const sorted = (list) => list.slice().sort(compare);

  function setSort(value, redraw) {
    sort = value;
    remember("vp-sort", sort);
    redraw();
  }

  function setView(value, redraw) {
    view = value;
    remember("vp-view", view);
    redraw();
  }

  /** The order and the three views, for the bar over the folder. */
  function controls(redraw) {
    const box = h("div", "view-tools");
    const select = document.createElement("select");
    select.setAttribute("aria-label", T("Sort by"));
    [
      ["name-asc", T("Name A to Z")],
      ["name-desc", T("Name Z to A")],
      ["date-desc", T("Newest first")],
      ["date-asc", T("Oldest first")],
      ["size-desc", T("Largest first")],
      ["size-asc", T("Smallest first")],
      ["type", T("By type")],
    ].forEach(([value, text]) => {
      const o = h("option", "", text);
      o.value = value;
      select.append(o);
    });
    select.value = sort;
    select.addEventListener("change", () => setSort(select.value, redraw));
    const views = h("div", "view-switch");
    views.setAttribute("role", "group");
    views.setAttribute("aria-label", T("View"));
    [["list", "☰", T("List")], ["compact", "▤", T("Compact")], ["tiles", "▦", T("Tiles")]].forEach(([value, sign, text]) => {
      const b = button("ghost view-button", sign, () => setView(value, redraw));
      b.title = text;
      b.setAttribute("aria-label", text);
      b.setAttribute("aria-pressed", String(view === value));
      views.append(b);
    });
    box.append(select, views);
    return box;
  }

  /** The column heads of the compact view; a click sorts by that column, a second click turns the order round. */
  function head(redraw) {
    // Built like a row (an icon column, the ⋯ space), so the columns stand over each other.
    const li = h("li", "entry entry-head");
    const cols = h("div", "entry-main", null, h("span", "col-icon", ""));
    [["name", T("Name"), "name-asc", "name-desc"], ["size", T("Size"), "size-desc", "size-asc"], ["date", T("Date"), "date-desc", "date-asc"]]
      .forEach(([col, text, first, second]) => {
        const on = sort === first || sort === second;
        const b = button("col col-" + col + (on ? " on" : ""), text + (on ? (sort.endsWith("asc") ? " ▲" : " ▼") : ""),
          () => setSort(sort === first ? second : first, redraw));
        b.title = T("Sort by {0}", text);
        cols.append(b);
      });
    const room = h("span", "entry-more", "⋯");
    room.setAttribute("aria-hidden", "true");
    li.append(cols, room);
    return li;
  }

  /** The inside of the button of one entry, as the view wants it. */
  function face(e, kind) {
    const icon = h("span", "icon icon-" + kind, "");
    const name = h("span", "entry-name", e.name);
    // The server still uploads it to the cloud (CryptBridge 0.19.0): renaming waits until it is done.
    const up = e.uploading ? "⇡ " + T("uploading to the cloud") : "";
    if (view === "compact") return [icon, name, h("span", "entry-size", e.dir ? "" : up || size(e.size)), h("span", "entry-date", date(e.mtime))];
    if (view === "tiles") return [icon, name, h("span", "entry-meta", e.dir ? "" : up || size(e.size))];
    return [icon, name, h("span", "entry-meta", e.dir ? "" : [size(e.size), date(e.mtime), up].filter(Boolean).join(" · "))];
  }

  return { sorted, controls, head, face, view: () => view };
};
