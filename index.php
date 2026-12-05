<?php
/*
 * vault-player (https://github.com/burnersen/vault-player)
 * Copyright (C) 2026 burnersen
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * The only entry point: settings at the top, then the order of the steps.
 * The code itself is in app/ (locked by app/.htaccess):
 *   app/lib/     functions (errors, log, language, database, security, accounts, servers, app)
 *   app/routes/  every JSON action
 *   app/views/   sign in page and main page
 *   app/assets/  CSS, JavaScript and the app icons, served through this file
 *   app/lang/    texts of the other UI language
 *
 * Plain PHP 7.4 or newer with SQLite. No dependencies, no build step,
 * nothing is loaded from other servers. The code holds NO secrets: they are
 * made on the first call and live in data/, which never goes into Git.
 */

error_reporting(E_ALL);
ini_set('display_errors', '0'); // errors go to the log, never into the page (03, F19)

// The release build writes the version from the tag here (07, B14). "dev" = run from Git.
define('APP_VERSION', 'dev');
define('APP_NAME', 'vault-player');
define('APP_ROOT', __DIR__);
define('APP_DIR', APP_ROOT . '/app');
define('APP_DATA', getenv('VAULT_PLAYER_DATA') ?: APP_ROOT . '/data'); // tests use their own folder
define('APP_COOKIE', 'VAULT_PLAYER_SESS');
define('APP_SESSION_DAYS', 90);  // a device stays signed in this long while it is used
define('APP_MAX_USERS', 50);     // keeps a forgotten open sign up from filling the disk
define('APP_LANGS', 'en,de');    // languages of the user interface, the first is the default (09, D12)

require APP_DIR . '/lib/errors.php';
require APP_DIR . '/lib/log.php';
require APP_DIR . '/lib/lang.php';
require APP_DIR . '/lib/files.php';
require APP_DIR . '/lib/db.php';
require APP_DIR . '/lib/security.php';
require APP_DIR . '/lib/throttle.php';
require APP_DIR . '/lib/auth.php';
require APP_DIR . '/lib/servers.php';
require APP_DIR . '/lib/pwa.php';

appCatchErrors();

$action = isset($_GET['action']) && is_string($_GET['action']) ? $_GET['action'] : '';

/* ---------- files without sign in: CSS and JavaScript ---------- */
if ($action === 'asset') {
    appServeAsset(isset($_GET['f']) && is_string($_GET['f']) ? $_GET['f'] : '');
    exit;
}

/* ---------- the web player as an app (PWA): manifest and service worker ---------- */
if ($action === 'manifest') {
    appServeManifest();
    exit;
}
if ($action === 'sw') {
    appServeWorker();
    exit;
}

/* ---------- switch the language (sign in page): remember it in a cookie ---------- */
if ($action === 'lang' && isset($_GET['to']) && is_string($_GET['to'])) {
    appSecurityHeaders();
    appLangCookie($_GET['to']);
    header('Cache-Control: no-store');
    header('Location: ./');
    exit;
}

/* ---------- set up and sign in (forms, so a plain POST with the form token) ---------- */
$me = appCurrentUser();
$formError = '';
$needSetup = !appHasUsers();
$isPost = ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST';

if ($isPost && ($action === 'setup' || $action === 'login')) {
    if (!appFormTokenOk()) {
        $formError = appT('The page was open too long. Please try again.');
    } elseif ($action === 'setup' && $needSetup) {
        $formError = appSetup((string)($_POST['name'] ?? ''), (string)($_POST['pass'] ?? ''), (string)($_POST['pass2'] ?? ''));
    } elseif ($action === 'login' && !$needSetup) {
        $formError = appLogin((string)($_POST['name'] ?? ''), (string)($_POST['pass'] ?? ''));
    }
    if ($formError === '') {
        header('Location: ./');
        exit;
    }
}

// Installed by CryptBridge on the server itself: the pairing waits in data/ (servers.php).
if ($me && $me['is_admin']) appImportPairingFile();

/* ---------- JSON actions ---------- */
if ($action !== '' && $action !== 'setup' && $action !== 'login') {
    require APP_DIR . '/routes/api.php';
    exit;
}

appSecurityHeaders(true, $me ? appServerOrigins() : []);
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');
// Every cookie before the first byte of the page: on a host without output
// buffering a header after it fails (12, PHP).
if (!$me) appFormToken();
require APP_DIR . '/views/' . ($me ? 'app.php' : 'login.php');
