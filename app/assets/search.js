// vault-player (https://github.com/burnersen/vault-player)
// Copyright (C) 2026 burnersen
// SPDX-License-Identifier: AGPL-3.0-only
//
// The search: a comparison of names that ignores case, accents and
// separators ("break bad" finds "Breaking.Bad.S01E01.mkv", the parts in the
// order typed) and the walk through all folders under one
// folder. The CryptBridge server only lists one folder at a time, so the
// walk asks for every folder, four at once, and keeps what it found for a
// few minutes: the next search in the same vault is instant.
"use strict";

window.VaultSearch = function (ctx) {
  const { srv } = ctx;

  // fold: lower case, without accents, separators as spaces, so
  // "Amélie_(2001).mkv" and "amelie 2001" meet.
  function fold(s) {
    return String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
      .replace(/ß/g, "ss").replace(/[._\-()[\]{},+]+/g, " ").replace(/\s+/g, " ").trim();
  }

  /**
   * score of a name for a search: 0 = no match, higher = better. Every word
   * of the search has to be a part of the name, in the order typed:
   * "break bad" finds "Breaking.Bad.mkv", "bad break" does not. A word that
   * starts where a word of the name starts, and the whole name, count extra.
   */
  function score(name, query) {
    const text = fold(name);
    const words = fold(query).split(" ").filter(Boolean);
    if (!words.length) return 1;
    let total = 0;
    let from = 0;
    for (const w of words) {
      const at = text.indexOf(w, from);
      if (at < 0) return 0;
      total += at === 0 || text[at - 1] === " " ? 30 : 20;
      from = at + w.length;
    }
    if (fold(String(name).replace(/\.[^.]*$/, "")) === words.join(" ")) total += 50;
    return total - Math.min(10, text.length / 20);
  }

  const cache = new Map(); // "server|root" -> {at, list, folders, done, running}
  const KEEP_MS = 5 * 60 * 1000;
  const MAX_FOLDERS = 5000;

  /**
   * walk lists every folder under root, at most MAX_FOLDERS. onStep(found)
   * is called while it runs, found = {list, folders, done, cut}; the list
   * holds entries {name, path, dir, size, mtime}. A second call for the
   * same root while one runs joins it.
   */
  function walk(server, root, onStep) {
    const key = server + "|" + root;
    let job = cache.get(key);
    if (job && (job.running || Date.now() - job.at < KEEP_MS)) {
      if (job.running) job.listeners.add(onStep);
      onStep(job);
      return job.running || Promise.resolve(job);
    }
    job = { at: Date.now(), list: [], folders: 0, done: false, cut: false, listeners: new Set([onStep]) };
    cache.set(key, job);
    const queue = [root];
    const tell = () => job.listeners.forEach((fn) => fn(job));
    let last = 0;
    async function worker() {
      while (queue.length) {
        if (job.folders >= MAX_FOLDERS) {
          job.cut = true;
          queue.length = 0;
          return;
        }
        const dir = queue.shift();
        job.folders++;
        let data;
        try {
          data = await srv(server, "r", "GET", "/v1/list?path=" + encodeURIComponent(dir));
        } catch (e) {
          continue; // a folder that cannot be read: the others still count
        }
        for (const e of data.entries || []) {
          const path = (dir === "/" ? "" : dir) + "/" + e.name;
          job.list.push(Object.assign({}, e, { path }));
          if (e.dir) queue.push(path);
        }
        if (Date.now() - last > 250) {
          last = Date.now();
          tell();
        }
      }
    }
    job.running = (async () => {
      // Four at once; a worker that finds the queue empty waits for the others to add more.
      const workers = new Set();
      while (queue.length || workers.size) {
        while (queue.length && workers.size < 4) {
          const w = worker().finally(() => workers.delete(w));
          workers.add(w);
        }
        await Promise.race(workers);
      }
      job.done = true;
      job.at = Date.now();
      job.running = null;
      tell();
      job.listeners.clear();
      return job;
    })();
    return job.running;
  }

  /** forget drops what was found, after a change in the server's folders. */
  function forget(server) {
    for (const key of [...cache.keys()]) if (server === undefined || key.startsWith(server + "|")) cache.delete(key);
  }

  /**
   * changed: the file manager changed path on server (op "trash", "delete",
   * "rename", "move" with the new place to). What was found follows, so the
   * next search needs no new walk; any other change forgets it.
   */
  function changed(server, op, path, to) {
    const under = (p) => p === path || p.startsWith(path + "/");
    for (const [key, job] of cache) {
      if (!key.startsWith(server + "|")) continue;
      if (job.running) {
        cache.delete(key);
      } else if (op === "trash" || op === "delete" || op === "remove") {
        job.list = job.list.filter((e) => !under(e.path));
      } else if ((op === "rename" || op === "move") && to) {
        job.list.forEach((e) => {
          if (!under(e.path)) return;
          e.path = to + e.path.slice(path.length);
          if (e.path === to) e.name = to.slice(to.lastIndexOf("/") + 1);
        });
      } else {
        cache.delete(key);
      }
    }
  }

  /** find: the best matches of a list, at most max. */
  function find(list, query, max) {
    const out = [];
    for (const e of list) {
      const s = score(e.name, query);
      if (s > 0) out.push([s, e]);
    }
    out.sort((a, b) => b[0] - a[0] || a[1].path.localeCompare(b[1].path));
    return out.slice(0, max).map((x) => x[1]);
  }

  return { score, fold, walk, forget, changed, find };
};
