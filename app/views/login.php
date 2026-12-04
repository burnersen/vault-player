<?php
/*
 * vault-player (https://github.com/burnersen/vault-player)
 * Copyright (C) 2026 burnersen
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Set up (no account yet) or sign in. Plain forms, they work without JavaScript.
 */
defined('APP_VERSION') || exit;
require __DIR__ . '/parts.php';

$title = $needSetup ? appT('Set up %s', APP_NAME) : appT('Sign in');
// Tells password managers whether to offer a new password or fill in the saved one.
$passComplete = 'current-password';
if ($needSetup) $passComplete = 'new-password';
appHead($title . ' | ' . APP_NAME);
?>
<body>
<main class="lock-view">
  <?php appLangSwitch('lock-lang'); ?>
  <form class="lock-card" method="post" action="?action=<?= $needSetup ? 'setup' : 'login' ?>" autocomplete="on">
    <h1><?= h($title) ?></h1>
    <p class="muted"><?= h($needSetup
        ? appT('Create the first account now. It is the administrator, so do not put it off.')
        : appT('Sign in with your name and password.')) ?></p>
    <?php if ($formError !== ''): ?>
      <p class="error-box" role="alert"><?= h($formError) ?></p>
    <?php endif; ?>
    <input type="hidden" name="form_token" value="<?= h(appFormToken()) ?>">
    <label class="field">
      <span><?= h(appT('Name')) ?></span>
      <input name="name" required maxlength="30" autocomplete="username" value="<?= h((string)($_POST['name'] ?? '')) ?>">
    </label>
    <label class="field">
      <span><?= h(appT('Password')) ?></span>
      <input name="pass" type="password" required maxlength="200" autocomplete="<?= $passComplete ?>">
    </label>
    <?php if ($needSetup): ?>
      <label class="field">
        <span><?= h(appT('Repeat password')) ?></span>
        <input name="pass2" type="password" required maxlength="200" autocomplete="new-password">
      </label>
    <?php endif; ?>
    <button type="submit" class="primary big wide"><?= h($needSetup ? appT('Create account') : appT('Sign in')) ?></button>
    <p class="tiny muted"><?= h(APP_NAME . ' ' . APP_VERSION) ?></p>
  </form>
</main>
</body>
</html>
