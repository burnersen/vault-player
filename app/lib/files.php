<?php
/*
 * vault-player (https://github.com/burnersen/vault-player)
 * Copyright (C) 2026 burnersen
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * The data folder and atomic writes (03, F10).
 */
defined('APP_VERSION') || exit;

/**
 * Creates data/ and locks it: .htaccess for Apache, an empty index.html
 * against directory listings, and every secret file gets a random name in
 * a .php file, so even a server that ignores .htaccess (nginx) gives
 * nothing away (08, S14).
 */
function appDataDir(): string
{
    static $done = false;
    if ($done) return APP_DATA;
    if (!is_dir(APP_DATA) && !@mkdir(APP_DATA, 0700, true) && !is_dir(APP_DATA)) {
        throw new UserError(appT('The folder data/ could not be created.'), appT('PHP needs write access to the folder of %s.', APP_NAME), 500);
    }
    appLockFolder(APP_DATA);
    $done = true;
    return APP_DATA;
}

function appLockFolder(string $dir): void
{
    if (!is_file($dir . '/.htaccess')) {
        @file_put_contents($dir . '/.htaccess', "# Nothing in here may be reachable from outside.\n"
            . "<IfModule mod_authz_core.c>\nRequire all denied\n</IfModule>\n"
            . "<IfModule !mod_authz_core.c>\nDeny from all\n</IfModule>\nOptions -Indexes\n"); // ignore: random names protect without it
    }
    if (!is_file($dir . '/index.html')) @file_put_contents($dir . '/index.html', ''); // ignore: see above
}

/** Writes into <file>.part, then renames: a reader sees the old or the new file, never half of it. */
function appWriteAtomic(string $file, string $data, int $mode = 0600): void
{
    $part = $file . '.part';
    if (@file_put_contents($part, $data, LOCK_EX) !== strlen($data)) {
        @unlink($part); // ignore: the error below is the one that counts
        throw new UserError(appT('A file could not be saved.'), appT('Is the disk full, or may PHP not write to data/?'), 500);
    }
    @chmod($part, $mode); // ignore: some hosts do not allow it, the folder is locked anyway
    if (!@rename($part, $file)) {
        @unlink($part); // ignore: see above
        throw new UserError(appT('A file could not be saved.'), appT('Is the disk full, or may PHP not write to data/?'), 500);
    }
    // Without this PHP may go on running an old copy of a .php file it cached.
    if (function_exists('opcache_invalidate') && substr($file, -4) === '.php') @opcache_invalidate($file, true);
}
