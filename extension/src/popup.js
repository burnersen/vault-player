// vault-player (https://github.com/burnersen/vault-player)
// Copyright (C) 2026 burnersen
// SPDX-License-Identifier: AGPL-3.0-only
//
// The popup: the cookies of the site in the current tab as cookies.txt,
// saved as a file or copied, for "Portal logins" in vault-player. Nothing
// is sent anywhere: the user carries the file over. Access to a site is
// asked for at the click, for that site only.
"use strict";

(async function () {
  const api = globalThis.browser || globalThis.chrome;
  const $ = (id) => document.getElementById(id);
  const t = (key, ...args) => api.i18n.getMessage(key, args.map(String)) || key;

  document.documentElement.lang = api.i18n.getUILanguage().slice(0, 2);
  document.querySelectorAll("[data-i18n]").forEach((n) => { n.textContent = t(n.dataset.i18n); });

  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  const site = tab && tab.url ? vp.siteOf(tab.url) : "";
  if (!site) {
    $("no-site").hidden = false;
    return;
  }
  $("site-part").hidden = false;
  $("site").textContent = site;

  function show(text, bad) {
    $("result").textContent = text;
    $("result").classList.toggle("bad", !!bad);
    $("result").hidden = false;
  }

  // The request for access must come straight from the click, before any
  // await, or the browser refuses it.
  function access() {
    return api.permissions.request({ origins: ["*://" + site + "/*", "*://*." + site + "/*"] });
  }

  async function read(allowed) {
    if (!(await allowed)) {
      show(t("noAccess"), true);
      return null;
    }
    const got = vp.netscape(await vp.cookiesOf(site, tab), site);
    if (!got.count) {
      show(t("noCookies"), true);
      return null;
    }
    return got;
  }

  $("save").addEventListener("click", async () => {
    const got = await read(access());
    if (!got) return;
    const name = "cookies-" + site + ".txt";
    const url = URL.createObjectURL(new Blob([got.text], { type: "text/plain" }));
    try {
      await api.downloads.download({ url, filename: name, saveAs: false, conflictAction: "overwrite" });
      show(t("saved", got.count, name));
    } catch (e) {
      show(t("failed", e.message || e), true);
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
  });

  $("copy").addEventListener("click", async () => {
    const got = await read(access());
    if (!got) return;
    try {
      await navigator.clipboard.writeText(got.text);
      show(t("copied", got.count));
    } catch (e) {
      show(t("failed", e.message || e), true);
    }
  });
})();
