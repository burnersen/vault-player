<?php
/*
 * vault-player (https://github.com/burnersen/vault-player)
 * Copyright (C) 2026 burnersen
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * vault-player installer, version @@VERSION@@.
 *
 * This one file holds the whole program. Upload it, open it in the browser,
 * done: it writes index.php and the folder app/ next to itself and then
 * deletes itself. An update replaces only the program files; the folder
 * data/ is never touched. Every file is checked against its SHA-256 before
 * anything is written, and everything is written under a temporary name
 * first: a broken upload changes nothing.
 *
 * Made by tools/build-release.php, do not edit by hand.
 */

error_reporting(E_ALL);
ini_set('display_errors', '0');

define('INST_VERSION', '@@VERSION@@');
define('INST_NAME', 'vault-player');
define('INST_MIN_PHP', '7.4.0');

header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex, nofollow');
header('X-Frame-Options: DENY');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");

/* German texts of the installer (lang-ok: German on purpose), keyed by the English text. */
$instDe = [
    'Install %s' => '%s installieren', // German
    'Update %s' => '%s aktualisieren', // German
    '%s needs PHP 7.4 or newer, this server runs PHP %s.' => '%s braucht PHP 7.4 oder neuer, hier läuft PHP %s.', // German
    'The PHP extension pdo_sqlite is missing.' => 'Die PHP-Erweiterung pdo_sqlite fehlt.', // German
    'PHP may not write to this folder. Please fix the permissions.' => 'PHP darf in diesen Ordner nicht schreiben. Bitte die Rechte anpassen.', // German
    'This installer file is damaged (upload not complete?). Download it again and upload it in binary mode.' => 'Diese Installer-Datei ist beschädigt (Upload unvollständig?). Bitte neu herunterladen und im Binärmodus hochladen.', // German
    'Nothing has been changed. Fix the problem and reload this page.' => 'Es wurde nichts verändert. Behebe das Problem und lade die Seite neu.', // German
    'Please confirm first that the existing index.php may be replaced.' => 'Bitte erst bestätigen, dass die vorhandene index.php ersetzt werden darf.', // German
    'This file could not be written: %s. Nothing has been changed.' => 'Diese Datei ließ sich nicht schreiben: %s. Es wurde nichts verändert.', // German
    '%s is installed.' => '%s ist eingerichtet.', // German
    'This installer could not delete itself. Please delete it by hand now: %s' => 'Dieser Installer konnte sich nicht selbst löschen. Bitte jetzt von Hand löschen: %s', // German
    'Continue' => 'Weiter', // German
    'Found: %s %s. It will be updated to %s.' => 'Gefunden: %s %s. Es wird auf %s aktualisiert.', // German
    'Writes index.php and the folder app/ into this folder.' => 'Legt index.php und den Ordner app/ in diesem Ordner an.', // German
    'The folder data/ with your accounts stays untouched.' => 'Der Ordner data/ mit deinen Konten bleibt unangetastet.', // German
    'Afterwards this installer deletes itself.' => 'Danach löscht sich dieser Installer selbst.', // German
    'Then create the first account right away: whoever does it first becomes the administrator.' => 'Leg danach gleich das erste Konto an: Wer das zuerst tut, wird Administrator.', // German
    'This folder has an index.php that does not belong to %s. It would be replaced.' => 'In diesem Ordner liegt eine index.php, die nicht zu %s gehört. Sie würde ersetzt.', // German
    'Yes, the existing index.php may be replaced.' => 'Ja, die vorhandene index.php darf ersetzt werden.', // German
    'Install now' => 'Jetzt installieren', // German
    'Update now' => 'Jetzt aktualisieren', // German
];
$instAl = strtolower((string)($_SERVER['HTTP_ACCEPT_LANGUAGE'] ?? ''));
$instLang = strncmp($instAl, 'de', 2) === 0 ? 'de' : 'en';

function instT(string $s, ...$args): string
{
    global $instDe, $instLang;
    if ($instLang === 'de' && isset($instDe[$s])) $s = $instDe[$s];
    return $args ? vsprintf($s, $args) : $s;
}

function instH(string $s): string
{
    return htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

/** The packed files after __halt_compiler: one line per file "path, SHA-256, Base64". null = damaged. */
function instPayload(): ?array
{
    $raw = @file_get_contents(__FILE__, false, null, __COMPILER_HALT_OFFSET__);
    if ($raw === false) return null;
    $files = [];
    foreach (explode("\n", $raw) as $line) {
        $line = trim($line);
        if ($line === '') continue;
        $p = explode("\t", $line);
        if (count($p) !== 3) return null;
        // Only plain relative paths: nothing may land outside this folder.
        if (!preg_match('~^[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*$~', $p[0]) || strpos($p[0], '..') !== false) return null;
        $bin = base64_decode($p[2], true);
        if ($bin === false || !hash_equals($p[1], hash('sha256', $bin))) return null;
        $files[$p[0]] = $bin;
    }
    return isset($files['index.php']) ? $files : null;
}

/** Version of an installed copy, '' = index.php belongs to something else, null = none there. */
function instInstalled(string $index): ?string
{
    if (!is_file($index)) return null;
    $head = (string)@file_get_contents($index, false, null, 0, 4096);
    if (strpos($head, INST_NAME) !== false && preg_match("~define\\('APP_VERSION', '([^']+)'\\)~", $head, $m)) return $m[1];
    return '';
}

/** Writes every file under a temporary name first, then renames. Gives the path that failed, or ''. */
function instWrite(string $dir, array $files): string
{
    $tmp = [];
    $fail = '';
    foreach ($files as $path => $bin) {
        $target = $dir . '/' . $path;
        $parent = dirname($target);
        if (!is_dir($parent) && !@mkdir($parent, 0755, true) && !is_dir($parent)) { $fail = $path; break; }
        $t = $target . '.inst-tmp';
        if (@file_put_contents($t, $bin) !== strlen($bin)) { @unlink($t); $fail = $path; break; }
        $tmp[$t] = $target;
    }
    if ($fail === '') {
        foreach ($tmp as $t => $target) {
            if (!@rename($t, $target)) { $fail = substr($target, strlen($dir) + 1); break; }
            @chmod($target, 0644);
            if (function_exists('opcache_invalidate')) @opcache_invalidate($target, true); // else PHP may run the old copy
        }
    }
    foreach ($tmp as $t => $target) if (is_file($t)) @unlink($t);
    if ($fail !== '') return $fail;
    // Program files this version no longer has are removed: only inside app/, never data/.
    foreach (['lib', 'routes', 'views', 'assets', 'lang'] as $sub) {
        foreach (glob($dir . '/app/' . $sub . '/*') ?: [] as $old) {
            if (is_file($old) && !isset($files['app/' . $sub . '/' . basename($old)])) @unlink($old);
        }
    }
    return '';
}

$dir = __DIR__;
$index = $dir . '/index.php';
$files = instPayload();
$old = instInstalled($index);
$hasData = is_dir($dir . '/data');

$problems = [];
if (version_compare(PHP_VERSION, INST_MIN_PHP, '<')) $problems[] = instT('%s needs PHP 7.4 or newer, this server runs PHP %s.', INST_NAME, PHP_VERSION);
if (!extension_loaded('pdo_sqlite')) $problems[] = instT('The PHP extension pdo_sqlite is missing.');
if (!is_writable($dir)) $problems[] = instT('PHP may not write to this folder. Please fix the permissions.');
if ($files === null) $problems[] = instT('This installer file is damaged (upload not complete?). Download it again and upload it in binary mode.');

$error = '';
$done = false;
if (!$problems && ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST' && isset($_POST['go'])) {
    if ($old === '' && empty($_POST['overwrite'])) {
        $error = instT('Please confirm first that the existing index.php may be replaced.');
    } else {
        $fail = instWrite($dir, $files);
        if ($fail !== '') {
            $error = instT('This file could not be written: %s. Nothing has been changed.', $fail);
        } else {
            $done = true;
            @unlink(__FILE__);
            clearstatcache();
            if (!is_file(__FILE__)) {
                header('Location: index.php');
                exit;
            }
        }
    }
}

$title = $old ? instT('Update %s', INST_NAME) : instT('Install %s', INST_NAME);
?><!DOCTYPE html>
<html lang="<?= $instLang ?>">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title><?= instH($title) ?></title>
<style>
  /* House style colours (13-user-interface.md), inline because this is a single file. */
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 20px; background: #f3f5f9; color: #1b2333;
         font: 15px/1.55 "Segoe UI", system-ui, -apple-system, Roboto, sans-serif; }
  .card { width: min(520px, 100%); background: #fff; border: 1px solid #dde3ee; border-radius: 20px; padding: 28px; box-shadow: 0 10px 40px rgba(10, 20, 45, .15); }
  h1 { margin: 0 0 2px; font-size: 22px; }
  .sub { margin: 0 0 16px; color: #5b6578; font-size: 13px; }
  ul { margin: 0 0 16px; padding-left: 20px; }
  .box { border-radius: 10px; padding: 10px 14px; margin-bottom: 12px; font-size: 14px; }
  .bad { background: #fdecea; color: #b3261e; }
  .warn { background: #fff6d6; border: 1px solid #ffc400; }
  .good { background: #e3f4ea; color: #1e8e5a; }
  label { display: flex; gap: 10px; margin-bottom: 14px; font-size: 14px; }
  button, .btn { display: block; width: 100%; border: 0; border-radius: 9px; padding: 11px; font: inherit; font-weight: 600;
                 color: #fff; background: #1c3f78; cursor: pointer; text-align: center; text-decoration: none; }
  button:hover, .btn:hover { background: #26508f; }
</style>
</head>
<body>
<div class="card">
  <h1><?= instH($title) ?></h1>
  <p class="sub">Version <?= instH(INST_VERSION) ?></p>
<?php if ($done): ?>
  <div class="box good"><?= instH(instT('%s is installed.', INST_NAME)) ?></div>
  <div class="box bad"><?= instH(instT('This installer could not delete itself. Please delete it by hand now: %s', basename(__FILE__))) ?></div>
  <a class="btn" href="index.php"><?= instH(instT('Continue')) ?></a>
<?php elseif ($problems): ?>
<?php foreach ($problems as $p): ?>
  <div class="box bad"><?= instH($p) ?></div>
<?php endforeach; ?>
  <p class="sub"><?= instH(instT('Nothing has been changed. Fix the problem and reload this page.')) ?></p>
<?php else: ?>
<?php if ($error !== ''): ?>
  <div class="box bad"><?= instH($error) ?></div>
<?php endif; ?>
  <ul>
<?php if ($old): ?>
    <li><?= instH(instT('Found: %s %s. It will be updated to %s.', INST_NAME, $old, INST_VERSION)) ?></li>
<?php else: ?>
    <li><?= instH(instT('Writes index.php and the folder app/ into this folder.')) ?></li>
<?php endif; ?>
<?php if ($hasData): ?>
    <li><?= instH(instT('The folder data/ with your accounts stays untouched.')) ?></li>
<?php endif; ?>
    <li><?= instH(instT('Afterwards this installer deletes itself.')) ?></li>
<?php if (!$old && !$hasData): ?>
    <li><?= instH(instT('Then create the first account right away: whoever does it first becomes the administrator.')) ?></li>
<?php endif; ?>
  </ul>
  <form method="post">
    <input type="hidden" name="go" value="1">
<?php if ($old === ''): ?>
    <div class="box warn"><?= instH(instT('This folder has an index.php that does not belong to %s. It would be replaced.', INST_NAME)) ?></div>
    <label><input type="checkbox" name="overwrite" value="1"> <span><?= instH(instT('Yes, the existing index.php may be replaced.')) ?></span></label>
<?php endif; ?>
    <button type="submit"><?= instH($old ? instT('Update now') : instT('Install now')) ?></button>
  </form>
<?php endif; ?>
</div>
</body>
</html>
<?php
__halt_compiler();
