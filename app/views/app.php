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
 * from the internet and the portal logins (administrators), search.js the
 * search in a folder or through a whole vault, gestures.js the fingers on a
 * film and the cinema mode of phones and tablets.
 * The texts of the page's language go along as a JSON block (not run as a
 * script, so the Content-Security-Policy stays strict).
 */
defined('APP_VERSION') || exit;
require __DIR__ . '/parts.php';

appHead(APP_NAME);
?>
<body data-csrf="<?= h($me['csrf']) ?>" data-version="<?= h(APP_VERSION) ?>">
<header class="topbar">
  <div class="brand">
    <span class="brand-name"><?= h(APP_NAME) ?></span>
    <span class="brand-tag"><?= h($me['name']) ?></span>
  </div>
  <div class="search" role="search">
    <input type="search" id="filter" placeholder="<?= h(appT('Search this folder')) ?>" aria-label="<?= h(appT('Search this folder')) ?>" autocomplete="off">
    <button type="button" id="search-scope" class="search-scope" aria-pressed="false"><?= h(appT('Folder')) ?></button>
  </div>
  <div class="actions">
    <button type="button" class="tool" id="jobs-button" hidden><?= h(appT('Jobs')) ?> <span id="jobs-count" class="badge" hidden></span></button>
    <button type="button" class="tool tool-icon" id="theme-button"></button>
    <button type="button" class="tool" id="menu-button" aria-haspopup="true"><?= h(appT('Menu')) ?></button>
    <?php appLangSwitch('on-dark'); ?>
  </div>
</header>

<main class="content">
  <nav id="crumbs" class="crumbs" aria-label="<?= h(appT('Where you are')) ?>"></nav>
  <div id="toolbar" class="row wrap" hidden></div>
  <section id="continue" hidden>
    <div class="continue-head">
      <h2><?= h(appT('Continue watching')) ?> <span id="continue-count" class="muted"></span></h2>
      <button type="button" id="continue-toggle" class="link muted" aria-controls="continue-list"></button>
    </div>
    <ul id="continue-list" class="cards"></ul>
  </section>
  <button type="button" id="up" class="up-row" hidden><span class="up-arrow" aria-hidden="true">↑</span> <span id="up-name"></span></button>
  <p id="message" class="muted center" hidden></p>
  <ul id="entries" class="entries"></ul>
</main>

<div id="select-bar" class="select-bar" hidden></div>
<div id="toast" class="toast" role="status" hidden></div>
<script id="texts" type="application/json"><?= json_encode(appTexts(), JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP) ?></script>
<script src="<?= h(appAsset('gestures.js')) ?>"></script>
<script src="<?= h(appAsset('viewer.js')) ?>"></script>
<script src="<?= h(appAsset('settings.js')) ?>"></script>
<script src="<?= h(appAsset('browse.js')) ?>"></script>
<script src="<?= h(appAsset('fetch.js')) ?>"></script>
<script src="<?= h(appAsset('search.js')) ?>"></script>
<script src="<?= h(appAsset('app.js')) ?>"></script>
</body>
</html>
