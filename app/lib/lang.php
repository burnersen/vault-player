<?php
/*
 * vault-player (https://github.com/burnersen/vault-player)
 * Copyright (C) 2026 burnersen
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Language of the user interface (09, D12). The source text is English and
 * is the key at the same time: appT('Wrong name or password.'). Every other
 * language is a table in app/lang/<code>.php with the same keys;
 * tools/check-strings.php finds missing and unused ones.
 */
defined('APP_VERSION') || exit;

/** The languages this installation offers, the first one is the default. */
function appLangs(): array
{
    return explode(',', APP_LANGS);
}

/**
 * Language of this request: the cookie of this device, else the browser.
 * A browser that asks for a language we have gets it, anything else the default.
 */
function appLang(): string
{
    static $lang = null;
    if ($lang !== null) return $lang;
    $langs = appLangs();
    $c = $_COOKIE['app_lang'] ?? '';
    if (is_string($c) && in_array($c, $langs, true)) return $lang = $c;
    $al = strtolower((string)($_SERVER['HTTP_ACCEPT_LANGUAGE'] ?? ''));
    foreach ($langs as $l) {
        if (strncmp($al, $l, 2) === 0) return $lang = $l;
    }
    return $lang = $langs[0];
}

/** Remembers the language on this device. Not httponly: app.js reads it too. */
function appLangCookie(string $lang): void
{
    if (!in_array($lang, appLangs(), true)) return;
    setcookie('app_lang', $lang, ['expires' => time() + 365 * 86400, 'path' => appCookiePath(),
        'secure' => appIsHttps(), 'httponly' => false, 'samesite' => 'Lax']);
}

/** The table of the current language, or [] for English. */
function appTexts(): array
{
    static $cache = [];
    $l = appLang();
    if ($l === 'en') return [];
    if (!isset($cache[$l])) {
        $file = APP_DIR . '/lang/' . $l . '.php';
        $t = is_file($file) ? require $file : [];
        $cache[$l] = is_array($t) ? $t : [];
    }
    return $cache[$l];
}

/** Text in the language of the request. Placeholders like sprintf (%s, %d), the values follow the text */
/** A text in a given language, not the page's (the page "no connection" of pwa.php comes in all of them). */
function appTFor(string $s, string $lang): string
{
    static $tables = [];
    if ($lang === 'en' || !in_array($lang, appLangs(), true)) return $s;
    if (!isset($tables[$lang])) {
        $file = APP_DIR . '/lang/' . $lang . '.php';
        $t = is_file($file) ? require $file : [];
        $tables[$lang] = is_array($t) ? $t : [];
    }
    return isset($tables[$lang][$s]) && $tables[$lang][$s] !== '' ? $tables[$lang][$s] : $s;
}

function appT(string $s, ...$args): string
{
    $t = appTexts();
    if (isset($t[$s]) && $t[$s] !== '') $s = $t[$s];
    return $args ? vsprintf($s, $args) : $s;
}
