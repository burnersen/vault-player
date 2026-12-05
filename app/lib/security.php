<?php
/*
 * vault-player (https://github.com/burnersen/vault-player)
 * Copyright (C) 2026 burnersen
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Headers, Content-Security-Policy, escaping, the form token, the client
 * address, assets (08, S14).
 */
defined('APP_VERSION') || exit;

function appIsHttps(): bool
{
    // X-Forwarded-Proto is set by the host's proxy (shared hosting). It only
    // decides the Secure flag and HSTS, never who may do what.
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https')
        || (int)($_SERVER['SERVER_PORT'] ?? 0) === 443;
}

/** Cookies only for the folder of the program, so two programs on one domain do not see each other's. */
function appCookiePath(): string
{
    return rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/')), '/') . '/';
}

/**
 * Headers for every answer. The page runs only its own files: no inline
 * script, no inline style, nothing from other servers. That is why the
 * views have no style="" and no onclick="".
 */
function appSecurityHeaders(bool $html = false, array $servers = []): void
{
    if (headers_sent()) return;
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: DENY');
    header('Referrer-Policy: no-referrer');
    header('Permissions-Policy: geolocation=(), microphone=(), camera=(), payment=(), usb=()');
    header('Cross-Origin-Opener-Policy: same-origin');
    header('Cross-Origin-Resource-Policy: same-origin');
    header('X-Robots-Tag: noindex, nofollow, noarchive');
    if (appIsHttps()) header('Strict-Transport-Security: max-age=31536000');
    if ($html) {
        // The paired servers (their origins) may be reached and played from, nothing else.
        $s = $servers ? ' ' . implode(' ', $servers) : '';
        header("Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:$s; "
            . "media-src 'self' blob:$s; font-src 'self'; connect-src 'self'$s; manifest-src 'self'; "
            . "frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    } else {
        header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'");
    }
}

/** Escapes text for HTML. Every value from outside goes through it in the views. */
function h(string $s): string
{
    return htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

/**
 * The client address for the brake against guessing. Only REMOTE_ADDR:
 * X-Forwarded-For can be set by anyone. IPv6 is cut to its /64 network,
 * else one attacker has billions of addresses.
 */
function appClientIp(): string
{
    $ip = (string)($_SERVER['REMOTE_ADDR'] ?? '');
    if (!filter_var($ip, FILTER_VALIDATE_IP)) return '0';
    if (strpos($ip, ':') !== false) {
        $bin = @inet_pton($ip);
        if ($bin !== false && strlen($bin) === 16) return bin2hex(substr($bin, 0, 8)) . '/64';
    }
    return $ip;
}

/**
 * Token for the forms before sign in (set up, sign in): the same random
 * value in a cookie and in a hidden field. Another site can send the form,
 * but it cannot read the cookie to fill in the field.
 */
function appFormToken(): string
{
    static $t = null;
    if ($t !== null) return $t;
    $c = $_COOKIE['app_form'] ?? '';
    $t = is_string($c) && preg_match('/^[0-9a-f]{32}$/', $c) ? $c : bin2hex(random_bytes(16));
    if ($t !== $c) {
        setcookie('app_form', $t, ['expires' => 0, 'path' => appCookiePath(), 'secure' => appIsHttps(), 'httponly' => true, 'samesite' => 'Strict']);
    }
    return $t;
}

function appFormTokenOk(): bool
{
    $c = $_COOKIE['app_form'] ?? '';
    $p = $_POST['form_token'] ?? '';
    return is_string($c) && is_string($p) && strlen($c) === 32 && hash_equals($c, $p);
}

/** CSS and JavaScript from app/assets/, only the files in this list. */
function appServeAsset(string $f): void
{
    $types = [
        'app.css' => 'text/css; charset=utf-8',
        'app.js' => 'text/javascript; charset=utf-8',
        'viewer.js' => 'text/javascript; charset=utf-8',
        'gestures.js' => 'text/javascript; charset=utf-8',
        'settings.js' => 'text/javascript; charset=utf-8',
        'browse.js' => 'text/javascript; charset=utf-8',
        'fetch.js' => 'text/javascript; charset=utf-8',
        'search.js' => 'text/javascript; charset=utf-8',
    ];
    foreach (appIconFiles() as $icon) $types[$icon] = 'image/png';
    if (!isset($types[$f]) || !is_file(APP_DIR . '/assets/' . $f)) {
        http_response_code(404);
        return;
    }
    appSecurityHeaders();
    header('Content-Type: ' . $types[$f]);
    // The pages ask with ?v=<version>, so a new release is loaded at once and the old one can stay cached.
    header('Cache-Control: ' . (isset($_GET['v']) && APP_VERSION !== 'dev' ? 'public, max-age=31536000, immutable' : 'no-cache'));
    readfile(APP_DIR . '/assets/' . $f);
}

/** Address of an asset for the views. */
function appAsset(string $f): string
{
    return '?action=asset&f=' . rawurlencode($f) . '&v=' . rawurlencode(APP_VERSION);
}
