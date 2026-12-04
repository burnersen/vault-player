/* vault-player (https://github.com/burnersen/vault-player)
   Copyright (C) 2026 burnersen
   SPDX-License-Identifier: AGPL-3.0-only

   Loading videos from the internet onto a server (administrators only):
   the dialog for an address, and the portal logins, the cookies of a
   cookies.txt that the server gives to its downloads. The server does the
   loading and checks the file; this page only asks. app.js calls
   VaultFetch(ui) once. No innerHTML: text only with textContent. */
"use strict";

window.VaultFetch = function (ui) {
  const { T, h, button, input, field, dialog, confirmDialog, toast, srv, startJob, servers } = ui;

  const EXTENSION = "https://github.com/burnersen/vault-player/releases/latest";

  /** Asks for an address and starts the job that loads it into the folder. */
  function fetchDialog(serverId, folder) {
    return dialog(T("Load from the internet"), (box, done) => {
      const url = input("", { type: "url", placeholder: "https://", autocomplete: "off", spellcheck: "false", maxlength: "4000" });
      const name = input("", { maxlength: "200", autocomplete: "off", placeholder: T("as the site names it") });
      const form = h("form", "", null,
        field(T("Address of the video or of its page"), url, T("A video file, or a page of a video portal. The server loads it; you can close this page meanwhile.")),
        field(T("File name (optional)"), name),
        h("p", "note", T("Only a video of at least 5 MB reaches the folder. If loading fails, nothing is left behind.")));
      const go = h("button", "primary", T("Load"));
      form.append(h("div", "dialog-buttons", null, button("ghost", T("Cancel"), () => done(null)), go));
      form.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        const address = url.value.trim();
        if (!/^https?:\/\/\S+$/i.test(address)) {
          toast(T("Please paste an address that starts with https:// or http://."), true);
          url.focus();
          return;
        }
        go.disabled = true;
        try {
          await startJob(serverId, "fetch", folder, { url: address, name: name.value.trim() });
          toast(T("The server loads the video now. Jobs shows how far it is."));
          done(true);
        } catch (err) {
          go.disabled = false;
          toast(err.message, true);
        }
      });
      box.append(form);
    });
  }

  function day(unix) {
    return unix ? new Date(unix * 1000).toLocaleDateString(document.documentElement.lang || undefined) : "";
  }

  /** One server in the logins dialog: its sites, and a place to add a cookies.txt. */
  function loginsOf(s, many) {
    const part = h("section", "logins-server");
    if (many) part.append(h("h3", "", s.name));
    const list = h("ul", "picker");
    part.append(list);

    async function load() {
      list.replaceChildren(h("li", "muted", T("Loading …")));
      try {
        const data = await srv(s.id, "a", "GET", "/v1/logins");
        list.replaceChildren();
        if (!data.logins.length) list.append(h("li", "muted", T("No logins saved yet.")));
        data.logins.forEach((l) => {
          const info = T("{0} cookies, saved on {1}", l.cookies, day(l.saved)) + (l.expired ? " · " + T("expired, save new ones") : "");
          const li = h("li", "trash-row", null, h("div", "", null, h("strong", "selectable", l.site), h("div", "hint" + (l.expired ? " danger-text" : ""), info)));
          li.append(button("link danger-text", T("Delete"), async () => {
            if (!(await confirmDialog(T("Delete the login?"), T("The server forgets the cookies of {0}. Videos you only see when logged in no longer load from there.", l.site), T("Delete"), true))) return;
            try {
              await srv(s.id, "a", "POST", "/v1/logins/delete", { site: l.site });
              load();
            } catch (err) {
              toast(err.message, true);
            }
          }));
          list.append(li);
        });
        if (!data.ytdlp) list.append(h("li", "note", T("yt-dlp is missing on this server, so pages of video portals do not load yet. On the server: sudo cryptbridge player tools")));
      } catch (err) {
        list.replaceChildren(h("li", "danger-text", err.message));
      }
    }

    async function save(text) {
      if (!text.trim()) return;
      try {
        const answer = await srv(s.id, "a", "POST", "/v1/logins", { text });
        toast(T("Saved: {0}", answer.sites.join(", ")));
        paste.value = "";
        load();
      } catch (err) {
        toast(err.message, true);
      }
    }

    const file = document.createElement("input");
    file.type = "file";
    file.accept = ".txt,text/plain";
    file.hidden = true;
    file.addEventListener("change", async () => {
      const f = file.files[0];
      file.value = "";
      if (!f) return;
      if (f.size > 2 * 1024 * 1024) {
        toast(T("This file is too large for a cookies.txt."), true);
        return;
      }
      save(await f.text());
    });
    const paste = document.createElement("textarea");
    paste.setAttribute("aria-label", T("Or paste the text of the cookies.txt here"));
    paste.placeholder = T("Or paste the text of the cookies.txt here");
    paste.spellcheck = false;
    paste.className = "cookies-text";
    part.append(file, h("div", "row wrap", null, button("ghost", T("Choose cookies.txt"), () => file.click()),
      button("ghost", T("Save the pasted text"), () => save(paste.value))), paste);
    load();
    return part;
  }

  /** The portal logins of all servers this page may change. */
  function loginsDialog() {
    const list = servers().filter((s) => s.admin);
    return dialog(T("Portal logins"), (box, done) => {
      box.classList.add("wide");
      box.append(h("p", "hint", T("For videos you only see when logged in. Export the cookies of the portal as cookies.txt and load the file here. They stay on your server, only its player service can read them, and only administrators see this.")));
      const how = h("p", "hint", T("The browser extension of vault-player makes the cookies.txt with one click: "));
      const link = h("a", "", T("download it"));
      link.href = EXTENSION;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      how.append(link);
      box.append(how);
      if (!list.length) box.append(h("p", "muted", T("No server lets this web player change files.")));
      list.forEach((s) => box.append(loginsOf(s, list.length > 1)));
      box.append(h("div", "dialog-buttons", null, button("primary", T("Close"), () => done(null))));
    });
  }

  return { fetchDialog, loginsDialog };
};
