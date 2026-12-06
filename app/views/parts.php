<?php
/*
 * vault-player (https://github.com/burnersen/vault-player)
 * Copyright (C) 2026 burnersen
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Pieces both pages share: the head and the language switch.
 */
defined('APP_VERSION') || exit;

/** light, dark, black (for OLED screens) or '' (follow the system), remembered per device by app.js. */
function appTheme(): string
{
    $t = $_COOKIE['app_theme'] ?? '';
    return in_array($t, ['light', 'dark', 'black'], true) ? $t : '';
}

function appHead(string $title): void
{
    $theme = appTheme();
    echo '<!DOCTYPE html>', "\n", '<html lang="', h(appLang()), '"', $theme !== '' ? ' data-theme="' . h($theme) . '"' : '', '>', "\n";
    echo '<head>', "\n", '<meta charset="utf-8">', "\n";
    // viewport-fit=cover: the page reaches under the notch and the home bar of an iPhone; app.css keeps clear of them.
    // No zoom: the page fits every screen, and a quick second tap on a button of the player must not zoom in.
    echo '<meta name="viewport" content="width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover">', "\n";
    echo '<meta name="theme-color" content="', $theme === 'black' ? '#000000' : '#1c3f78', '">', "\n";
    echo '<meta name="apple-mobile-web-app-capable" content="yes">', "\n";
    echo '<meta name="mobile-web-app-capable" content="yes">', "\n";
    echo '<meta name="apple-mobile-web-app-title" content="', h(APP_NAME), '">', "\n";
    echo '<meta name="format-detection" content="telephone=no">', "\n";
    echo '<meta name="robots" content="noindex, nofollow">', "\n";
    // The app (pwa.php): manifest and icons. Addresses relative to index.php.
    echo '<link rel="manifest" href="?action=manifest">', "\n";
    echo '<link rel="icon" type="image/png" sizes="192x192" href="', h(appAsset('icon-192.png')), '">', "\n";
    echo '<link rel="apple-touch-icon" href="', h(appAsset('icon-180.png')), '">', "\n";
    echo '<title>', h($title), '</title>', "\n";
    echo '<link rel="stylesheet" href="', h(appAsset('app.css')), '">', "\n";
    echo '</head>', "\n";
}

/** EN | DE as a pill, only when the installation has more than one language. */
function appLangSwitch(string $class = ''): void
{
    $langs = appLangs();
    if (count($langs) < 2) return;
    echo '<nav class="lang ', h($class), '" aria-label="', h(appT('Language')), '">';
    foreach ($langs as $l) {
        echo '<a href="?action=lang&amp;to=', h($l), '"', $l === appLang() ? ' class="active" aria-current="true"' : '', '>', h(strtoupper($l)), '</a>';
    }
    echo '</nav>';
}
