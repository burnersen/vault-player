<?php
/*
 * vault-player (https://github.com/burnersen/vault-player)
 * Copyright (C) 2026 burnersen
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Brake against guessing (sign in, recovery codes, link passwords). Stored
 * only after a FAILED try, and only a keyed checksum of the address with a
 * counter, gone after a day. The first two tries are free, then the wait
 * grows up to 15 minutes (08, S14).
 */
defined('APP_VERSION') || exit;

/** Key of one bucket: what is guessed (e.g. "login|name") plus the address, keyed with the secret of the installation. */
function appThrottleKey(string $bucket): string
{
    return hash_hmac('sha256', $bucket . '|' . appClientIp(), appConfig()['secret']);
}

/** Seconds to wait after this many failures: 0, 0, 3, 10, 30, 60, then doubling up to 900. */
function appThrottleSeconds(int $fails): int
{
    $steps = [0, 0, 3, 10, 30, 60];
    if ($fails < count($steps)) return $steps[max(0, $fails)];
    return min(900, 60 * (2 ** min($fails - 5, 4)));
}

/** Seconds that still have to pass (0 = free). */
function appThrottleWait(string $bucket): int
{
    $row = appQ('SELECT until_at FROM throttle WHERE k = ?', [appThrottleKey($bucket)])->fetch();
    return $row ? max(0, (int)$row['until_at'] - time()) : 0;
}

/**
 * Counts a failure. $free: failures without any wait on top of the steps
 * above. A bucket per address alone gets more (a family behind one router
 * shares it), a bucket per name and address gets none.
 */
function appThrottleFail(string $bucket, int $free = 0): void
{
    $k = appThrottleKey($bucket);
    $now = time();
    $row = appQ('SELECT fails, last FROM throttle WHERE k = ?', [$k])->fetch();
    $fails = ($row && (int)$row['last'] > $now - 86400 ? (int)$row['fails'] : 0) + 1;
    appQ('INSERT INTO throttle (k, fails, until_at, last) VALUES (?, ?, ?, ?)
          ON CONFLICT(k) DO UPDATE SET fails = excluded.fails, until_at = excluded.until_at, last = excluded.last',
        [$k, $fails, $now + appThrottleSeconds($fails - $free), $now]);
    if (random_int(1, 20) === 1) appQ('DELETE FROM throttle WHERE last < ?', [$now - 86400]);
}

function appThrottleClear(string $bucket): void
{
    appQ('DELETE FROM throttle WHERE k = ?', [appThrottleKey($bucket)]);
}

/** The message for a wait, in minutes when it is long. */
function appThrottleMessage(int $wait): string
{
    if ($wait >= 90) return appT('Too many failed tries. Please try again in %d minutes.', (int)ceil($wait / 60));
    return appT('Too many failed tries. Please try again in %d seconds.', $wait);
}
