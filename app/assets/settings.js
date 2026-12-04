/* vault-player (https://github.com/burnersen/vault-player)
   Copyright (C) 2026 burnersen
   SPDX-License-Identifier: AGPL-3.0-only

   The settings in the menu of the page: the paired servers, the accounts
   (both for administrators) and the own password. app.js calls
   VaultSettings(ui) once; ui holds its helpers, and servers() and me()
   give the current state. No innerHTML: text only with textContent. */
"use strict";

window.VaultSettings = function (ui) {
  const { T, h, button, input, field, dialog, askText, confirmDialog, toast, api, ping, reloadState, show, serverInfo, tokens } = ui;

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
          const li = h("li", "trash-row");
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
          await api("user_add", { name: name.value, pass: pass.value, admin: admin.checked });
          name.value = "";
          pass.value = "";
          admin.checked = false;
          toast(T("Account created."));
          render();
        } catch (e) {
          toast(e.message, true);
        }
      });
      box.append(list, form, h("div", "dialog-buttons", null, button("ghost", T("Close"), () => done(null))));
    });
  }

  return { passwordDialog, serversDialog, usersDialog };
};
