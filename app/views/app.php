<?php
/*
 * vault-player (https://github.com/burnersen/vault-player)
 * Copyright (C) 2026 burnersen
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Main page. app.js fills it through the JSON actions and talks to the
 * CryptBridge servers directly; viewer.js is the player and the cutting,
 * settings.js the dialogs for servers, accounts and the password,
 * browse.js the order and the view of a folder, fetch.js loading videos
 * from the internet and the portal logins (administrators).
 * The texts of the page's language go along as a JSON block (not run as a
 * script, so the Content-Security-Policy stays strict).
 */
defined('APP_VERSION') || exit;
require __DIR__ . '/parts.php';

appHead(APP_NAME);
?>
<body data-csrf="<?= h($me['csrf']) ?>">
<header class="topbar">
  <div class="brand">
    <span class="brand-name"><?= h(APP_NAME) ?></span>
    <span class="brand-tag"><?= h($me['name']) ?></span>
  </div>
  <div class="search">
    <input type="search" id="filter" placeholder="<?= h(appT('Filter this folder')) ?>" aria-label="<?= h(appT('Filter this folder')) ?>">
  </div>
  <div class="actions">
    <button type="button" class="tool" id="jobs-button" hidden><?= h(appT('Jobs')) ?> <span id="jobs-count" class="badge" hidden></span></button>
    <button type="button" class="tool" id="menu-button" aria-haspopup="true"><?= h(appT('Menu')) ?></button>
    <?php appLangSwitch('on-dark'); ?>
  </div>
</header>

<main class="content">
  <nav id="crumbs" class="crumbs" aria-label="<?= h(appT('Where you are')) ?>"></nav>
  <div id="toolbar" class="row wrap" hidden></div>
  <section id="continue" hidden>
    <h2><?= h(appT('Continue watching')) ?></h2>
    <ul id="continue-list" class="cards"></ul>
  </section>
  <p id="message" class="muted center" hidden></p>
  <ul id="entries" class="entries"></ul>
</main>

<div id="toast" class="toast" role="status" hidden></div>
<script id="texts" type="application/json"><?= json_encode(appTexts(), JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP) ?></script>
<script src="<?= h(appAsset('viewer.js')) ?>"></script>
<script src="<?= h(appAsset('settings.js')) ?>"></script>
<script src="<?= h(appAsset('browse.js')) ?>"></script>
<script src="<?= h(appAsset('fetch.js')) ?>"></script>
<script src="<?= h(appAsset('app.js')) ?>"></script>
</body>
</html>
