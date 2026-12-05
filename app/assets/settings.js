/* vault-player (https://github.com/burnersen/vault-player)
   Copyright (C) 2026 burnersen
   SPDX-License-Identifier: AGPL-3.0-only

   The settings in the menu of the page: the paired servers, the accounts
   and what each plain account may see (all for administrators), and the
   own password. app.js calls
   VaultSettings(ui) once; ui holds its helpers, and servers() and me()
   give the current state. No innerHTML: text only with textContent. */
"use strict";

window.VaultSettings = function (ui) {
  const { T, h, button, kindOf, input, field, dialog, askText, confirmDialog, toast, api, srv, ping, reloadState, show, serverInfo, tokens } = ui;

  async function passwordDialog() {
    await dialog(T("Change my password"), (box, done) => {
      const old = input("", { type: "password", autocomplete: "current-password" });
      const neu = input("", { type: "password", autocomplete: "new-password", minlength: "10" });
      const form = h("form", "", null, field(T("Current password"), old), field(T("New password"), neu, T("At least 10 characters.")));
      form.append(h("div", "dialog-buttons", null, button("ghost", T("Cancel"), () => done(null)), h("button", "primary", T("Save"))));
      form.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        try {
          await api("password", { old: old.value, new: neu.value });
          toast(T("Password changed. Other devices are signed out."));
          done(true);
        } catch (e) {
          toast(e.message, true);
        }
      });
      box.append(form);
    });
  }

  async function serversDialog(adding) {
    await dialog(T("Servers"), (box, done) => {
      const list = h("ul", "picker");
      const render = () => {
        list.replaceChildren();
        if (!ui.servers().length) list.append(h("li", "muted", T("No server paired yet.")));
        ui.servers().forEach((s) => {
          const li = h("li", "trash-row");
          const status = h("div", "hint", s.url + " · " + (s.admin ? T("admins may change files") : T("read only")));
          li.append(h("div", "", null, h("strong", "", s.name), status));
          li.append(h("div", "row", null,
            button("link", T("Test"), async () => {
              serverInfo.delete(s.id);
              status.textContent = T("Testing …");
              try {
                const info = await ping(s.id);
                status.textContent = "✓ " + T("Reachable.") + " " + (info.ffmpeg ? T("Cutting and converting work.") : T("No ffmpeg on the server: no cutting, no converting."));
              } catch (e) {
                status.textContent = "✗ " + e.message;
              }
            }),
            button("link", T("Rename"), async () => {
              const name = await askText(T("Rename"), T("Name"), s.name);
              if (!name) return;
              try {
                await api("server_update", { id: s.id, name });
                await reloadState();
                render();
              } catch (e) {
                toast(e.message, true);
              }
            }),
            button("link danger-text", T("Remove"), async () => {
              if (!(await confirmDialog(T("Remove the server?"), T("The player forgets \"{0}\". The files on the server stay untouched.", s.name), T("Remove"), true))) return;
              try {
                await api("server_remove", { id: s.id });
                await reloadState();
                render();
              } catch (e) {
                toast(e.message, true);
              }
            })));
          list.append(li);
        });
      };
      render();
      const code = document.createElement("textarea");
      code.rows = 3;
      code.placeholder = "cbplayer1.…";
      code.spellcheck = false;
      const name = input("", { maxlength: "60", placeholder: T("optional") });
      const form = h("form", "card add-server", null, h("h3", "", T("Add a server")),
        h("p", "hint", T("On the server with CryptBridge, run: sudo cryptbridge player add. As the address of the web player give: {0}", location.origin)),
        field(T("Pairing code"), code), field(T("Name"), name));
      form.append(h("div", "dialog-buttons", null, h("button", "primary", T("Add"))));
      form.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        try {
          const answer = await api("server_add", { code: code.value, name: name.value });
          code.value = "";
          name.value = "";
          await reloadState();
          serverInfo.delete(answer.id);
          tokens.forEach((v, k) => { if (k.startsWith(answer.id + "|")) tokens.delete(k); });
          render();
          // The page policy names the servers it may reach: a new one needs a fresh page.
          toast(T("Server added. The page reloads to reach it."));
          setTimeout(() => {
            window.removeEventListener("hashchange", show); // not this page any more: it may not reach the new server yet
            location.hash = "#/" + answer.id;
            location.reload();
          }, 1200);
        } catch (e) {
          toast(e.message, true);
        }
      });
      box.append(list, form, h("div", "dialog-buttons", null, button("ghost", T("Close"), () => done(null))));
      if (adding) setTimeout(() => code.focus(), 0);
    });
    show();
  }

  async function usersDialog() {
    await dialog(T("Accounts"), (box, done) => {
      const list = h("ul", "picker");
      const render = async () => {
        list.replaceChildren(h("li", "muted", T("Loading …")));
        let users;
        try {
          users = (await api("users")).users;
        } catch (e) {
          list.replaceChildren(h("li", "danger-text", e.message));
          return;
        }
        list.replaceChildren();
        users.forEach((u) => {
          const li = h("li", "trash-row account-row");
          li.append(h("div", "", null, h("strong", "", u.name + (u.id === ui.me().id ? " (" + T("you") + ")" : "")),
            h("div", "hint", u.is_admin ? T("Administrator: may change files, servers and accounts") : T("User: may watch"))));
          const act = async (body) => {
            try {
              await api(body.delete ? "user_delete" : "user_update", body);
              render();
            } catch (e) {
              toast(e.message, true);
            }
          };
          li.append(h("div", "row wrap", null,
            u.is_admin ? null : button("link", T("Access"), () => accessDialog(u)),
            button("link", u.is_admin ? T("Make user") : T("Make administrator"), () => act({ id: u.id, admin: !u.is_admin })),
            button("link", T("New password"), async () => {
              const pass = await askText(T("New password for {0}", u.name), T("New password"), "", T("Save"));
              if (pass) act({ id: u.id, pass }).then(() => toast(T("Password changed.")));
            }),
            u.id === ui.me().id ? null : button("link danger-text", T("Delete"), async () => {
              if (await confirmDialog(T("Delete the account?"), T("\"{0}\" can no longer sign in.", u.name), T("Delete"), true)) act({ id: u.id, delete: true });
            })));
          list.append(li);
        });
      };
      render();
      const name = input("", { maxlength: "30", autocomplete: "off" });
      const pass = input("", { type: "password", autocomplete: "new-password", minlength: "10" });
      const admin = document.createElement("input");
      admin.type = "checkbox";
      const form = h("form", "card", null, h("h3", "", T("New account")), field(T("Name"), name),
        field(T("Password"), pass, T("At least 10 characters. Tell it to the person, they can change it later.")),
        h("label", "check", null, admin, h("span", "", T("Administrator (may change files, servers and accounts)"))));
      form.append(h("div", "dialog-buttons", null, h("button", "primary", T("Create account"))));
      form.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        try {
          const made = await api("user_add", { name: name.value, pass: pass.value, admin: admin.checked });
          const user = { id: made.id, name: name.value.trim() };
          const plain = !admin.checked;
          name.value = "";
          pass.value = "";
          admin.checked = false;
          toast(T("Account created."));
          render();
          // A plain account sees nothing until it is given folders: choose them right away.
          if (plain && ui.servers().length) accessDialog(user);
        } catch (e) {
          toast(e.message, true);
        }
      });
      box.append(list, form, h("div", "dialog-buttons", null, button("ghost", T("Close"), () => done(null))));
    });
  }

  /**
   * What a plain account may see, per server, ticked in a tree of the
   * folders. A ticked folder gives its files (also ones added later), not
   * its subfolders: ticking it ticks the subfolders there are now, a folder
   * made later stays hidden until it is ticked. Files can be ticked one by
   * one. The server checks the same rule (player.py).
   */
  const ACCESS_MAX = 1000; // the same as APP_ACCESS_MAX_PATHS in servers.php

  async function accessDialog(user) {
    let access;
    try {
      access = (await api("access", null, { user: user.id })).access;
    } catch (e) {
      toast(e.message, true);
      return;
    }
    const join = (dir, name) => (dir === "/" ? "" : dir) + "/" + name;
    const parentOf = (path) => path.replace(/\/[^/]*$/, "") || "/";
    const under = (path, base) => path.startsWith(base + "/");
    // A subtitle next to a given film comes along ("Film.de.srt" with "Film.mkv"), as on the server.
    const subtitleOf = (film, path) => {
      if (!/\.(srt|vtt|ass)$/i.test(path) || parentOf(film) !== parentOf(path)) return false;
      const name = path.slice(path.lastIndexOf("/") + 1);
      const filmName = film.slice(film.lastIndexOf("/") + 1);
      const dot = filmName.lastIndexOf(".");
      const stem = dot > 0 ? filmName.slice(0, dot) : filmName;
      return name !== filmName && name.startsWith(stem + ".");
    };

    await dialog(T("What {0} may see", user.name), (box, done) => {
      box.classList.add("wide");
      box.append(h("p", "hint", T("A tick shares. Tap a folder to go in and leave out single subfolders or files there.")),
        h("p", "hint", T("A shared folder also gives films added later; a folder made later stays hidden until you tick it here.")));
      const sections = [];
      let busy = false;

      ui.servers().forEach((s) => {
        const found = access.find((a) => a.server === s.id);
        const given = new Set(found ? found.paths : []);
        const nodes = []; // the rows shown: {path, dir, box, badge}
        const status = h("span", "hint", "");

        const count = () => {
          status.textContent = given.size ? T("{0} ticked", given.size) : T("nothing");
        };
        const refresh = () => {
          nodes.forEach((n) => {
            if (n.dir) {
              n.box.checked = given.has(n.path);
              n.box.indeterminate = !n.box.checked && [...given].some((g) => under(g, n.path));
              n.box.disabled = false;
              const state = stateOf(n.path);
              n.badge.textContent = BADGE[state];
              n.badge.className = "access-badge " + state;
            } else {
              const viaFolder = given.has(parentOf(n.path));
              const viaFilm = !viaFolder && !given.has(n.path) && [...given].some((g) => subtitleOf(g, n.path));
              n.box.checked = viaFolder || viaFilm || given.has(n.path);
              n.box.disabled = viaFilm;
              n.box.title = viaFolder ? T("Comes with its folder.") : viaFilm ? T("Comes with its film.") : "";
            }
          });
          count();
        };
        const listed = new Map(); // folder -> its entries, once listed
        const list = async (path) => {
          if (!listed.has(path)) listed.set(path, (await srv(s.id, "r", "GET", "/v1/list?path=" + encodeURIComponent(path))).entries);
          return listed.get(path);
        };

        // All folders below path that there are now (for ticking a folder with its subfolders).
        const collect = async (path, out) => {
          for (const e of await list(path)) {
            if (!e.dir) continue;
            const p = join(path, e.name);
            out.push(p);
            if (out.length > ACCESS_MAX) throw new Error(T("That is too much to tick one by one (at most {0} folders and files).", ACCESS_MAX));
            await collect(p, out);
          }
          return out;
        };
        const withBusy = async (work) => {
          if (busy) return;
          busy = true;
          box.classList.add("busy");
          status.textContent = T("Collecting the folders …");
          try {
            await work();
          } catch (e) {
            toast(e.message, true);
          } finally {
            busy = false;
            box.classList.remove("busy");
            refresh();
          }
        };

        const tickFolder = (path, on) => withBusy(async () => {
          if (on) {
            const subs = await collect(path, []);
            const folders = new Set(subs);
            // Files ticked one by one in there come with their folders now.
            [...given].forEach((g) => { if (under(g, path) && !folders.has(g)) given.delete(g); });
            given.add(path);
            subs.forEach((p) => given.add(p));
          } else {
            [...given].forEach((g) => { if (g === path || under(g, path)) given.delete(g); });
          }
        });

        // One folder at a time, as in the file manager: tap a folder to go in,
        // the box on the left ticks it. What was listed stays for the dialog.
        let here = "/";
        let uid = 0;
        const crumbs = h("nav", "crumbs access-crumbs");
        const rows = h("ul", "access-list");

        // on: given with everything below that was looked at; part: some of it; off: nothing.
        const stateOf = (path) => {
          if (!given.has(path)) return [...given].some((g) => under(g, path)) ? "part" : "off";
          for (const [dir, items] of listed) {
            if (dir !== path && !under(dir, path)) continue;
            if (!given.has(dir)) continue;
            if (items.some((e) => e.dir && !given.has(join(dir, e.name)))) return "part";
          }
          return "on";
        };
        const BADGE = { on: T("Shared"), part: T("Partly"), off: T("Hidden") };

        const row = (e, p, self) => {
          const cb = document.createElement("input");
          cb.type = "checkbox";
          cb.id = "access-" + s.id + "-" + ++uid;
          const tick = h("label", "access-tick", null, cb);
          const badge = e.dir ? h("span", "access-badge", "") : null;
          const name = h("span", "access-name", self ? T("Whole folder: {0}", e.name) : e.name);
          let main;
          if (e.dir && !self) {
            main = button("access-main", "", () => open(p));
            main.append(h("span", "icon icon-folder", ""), name, badge, h("span", "access-chev", "›"));
            main.setAttribute("aria-label", T("Open {0}", e.name));
          } else {
            main = h("label", "access-main", null, self ? null : h("span", "icon icon-" + kindOf(e), ""), name, badge);
            main.htmlFor = cb.id;
          }
          if (e.dir) cb.addEventListener("change", () => tickFolder(p, cb.checked));
          else cb.addEventListener("change", () => {
            const dir = parentOf(p);
            if (!cb.checked && given.has(dir)) {
              // One file left out of a shared folder: the folder is no longer
              // given as a whole, its other files are, one by one.
              given.delete(dir);
              (listed.get(dir) || []).forEach((f) => {
                const fp = join(dir, f.name);
                if (!f.dir && fp !== p && !subtitleOf(p, fp)) given.add(fp);
              });
            } else if (cb.checked) given.add(p);
            else given.delete(p);
            refresh();
          });
          nodes.push({ path: p, dir: e.dir, box: cb, badge });
          return h("li", self ? "access-row access-self" : "access-row", null, tick, main);
        };

        const renderCrumbs = () => {
          crumbs.replaceChildren();
          crumbs.hidden = here === "/"; // the server's name stands above already
          const add = (text, path) => {
            if (crumbs.childElementCount) crumbs.append(h("span", "sep", "›"));
            crumbs.append(path === here ? h("strong", "", text) : button("link", text, () => open(path)));
          };
          add(s.name, "/");
          let path = "";
          here.split("/").filter(Boolean).forEach((part) => {
            path += "/" + part;
            add(part, path);
          });
        };

        const open = async (path) => {
          here = path;
          renderCrumbs();
          rows.replaceChildren(h("li", "muted access-note", T("Loading …")));
          let items;
          try {
            items = await list(path);
          } catch (e) {
            if (here === path) rows.replaceChildren(h("li", "danger-text access-note", e.message));
            return;
          }
          if (here !== path) return;
          nodes.length = 0;
          rows.replaceChildren();
          if (path !== "/") {
            const name = path.slice(path.lastIndexOf("/") + 1);
            const up = parentOf(path);
            rows.append(h("li", "", null, button("up-row", "↑ " + (up === "/" ? s.name : up.slice(up.lastIndexOf("/") + 1)), () => open(up))));
            rows.append(row({ name, dir: true }, path, true));
          }
          const sorted = items.slice().sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name, undefined, { numeric: true }));
          sorted.forEach((e) => rows.append(row(e, join(path, e.name), false)));
          if (!items.length) rows.append(h("li", "muted access-note", T("Empty folder")));
          refresh();
          rows.scrollTop = 0;
        };

        const all = button("link", T("Everything there is now"), () => withBusy(async () => {
          const folders = await collect("/", []);
          given.clear();
          folders.forEach((p) => given.add(p));
        }));
        const none = button("link danger-text", T("Nothing"), () => {
          given.clear();
          refresh();
        });
        const section = h("section", "card access-server", null,
          h("div", "row between wrap", null, h("h3", "", s.name), status),
          h("div", "row wrap", null, all, none), crumbs, rows);
        box.append(section);
        open("/");
        count();
        sections.push({ server: s, given });
      });

      if (!sections.length) box.append(h("p", "muted", T("No server paired yet.")));
      const save = button("primary", T("Save"), async () => {
        if (busy) return;
        save.disabled = true;
        try {
          for (const sec of sections) {
            await api("access_set", { user: user.id, server: sec.server.id, paths: [...sec.given] });
          }
          toast(T("Saved. A page that is open already follows within 15 minutes."));
          done(true);
        } catch (e) {
          toast(e.message, true);
        } finally {
          save.disabled = false;
        }
      });
      box.append(h("div", "dialog-buttons", null, button("ghost", T("Cancel"), () => done(null)), save));
    });
  }

  return { passwordDialog, serversDialog, usersDialog };
};
