<?php
/*
 * vault-player (https://github.com/burnersen/vault-player)
 * Copyright (C) 2026 burnersen
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Log: one JSON line per event in data/logs/app.log, rotated at 2 MB with
 * three old parts (like L4 for Go). data/ is locked, so nobody can read the
 * log from outside. Never log passwords, tokens, cookies or the content of
 * user data (04, L5): only names of actions, counts and causes.
 */
defined('APP_VERSION') || exit;

define('APP_LOG_MAX', 2 * 1024 * 1024);
define('APP_LOG_KEEP', 3);

/** Writes one line. Never throws: a full disk must not turn every page into an error. */
function appLog(string $level, string $msg, array $attrs = []): void
{
    $dir = APP_DATA . '/logs';
    if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir)) return; // ignore: without a log the program still works
    appLockFolder($dir);
    $file = $dir . '/app.log';
    clearstatcache(true, $file);
    if (is_file($file) && (int)@filesize($file) > APP_LOG_MAX) appLogRotate($file);
    $line = ['time' => date('c'), 'level' => $level, 'msg' => $msg, 'version' => APP_VERSION] + $attrs;
    @file_put_contents($file, json_encode($line, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n", FILE_APPEND | LOCK_EX); // ignore: see above
}

function appLogRotate(string $file): void
{
    for ($i = APP_LOG_KEEP; $i >= 1; $i--) {
        $from = $i === 1 ? $file : $file . '.' . ($i - 1);
        if (is_file($from)) @rename($from, $file . '.' . $i); // ignore: the next write tries again
    }
}
