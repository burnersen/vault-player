<?php
/*
 * vault-player (https://github.com/burnersen/vault-player)
 * Copyright (C) 2026 burnersen
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * The web player as an app (PWA): the manifest, so a phone can put it on
 * the home screen and Chrome or Edge can install it in a window of its own,
 * and a small service worker that only shows a page "no connection" when
 * the network is gone. Nothing is kept offline: films and folders always
 * come from the servers. Both are served without sign in (a browser asks
 * for the manifest without cookies) and hold nothing but texts.
 */
defined('APP_VERSION') || exit;

/** The icons of the app in app/assets/, by file name. */
function appIconFiles(): array
{
    return ['icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'];
}

function appServeManifest(): void
{
    appSecurityHeaders();
    header('Content-Type: application/manifest+json; charset=utf-8');
    header('Cache-Control: no-cache');
    $icons = [];
    foreach ([192, 512] as $px) {
        $icons[] = ['src' => appAsset("icon-$px.png"), 'sizes' => "{$px}x{$px}", 'type' => 'image/png', 'purpose' => 'any'];
    }
    $icons[] = ['src' => appAsset('icon-maskable-512.png'), 'sizes' => '512x512', 'type' => 'image/png', 'purpose' => 'maskable'];
    // Addresses relative to the manifest, which lies where index.php lies:
    // the app works in any folder of a web space.
    echo json_encode([
        'id' => './',
        'name' => APP_NAME,
        'short_name' => APP_NAME,
        'description' => appT('Your CryptBridge vaults in the browser: watch, cut, manage.'),
        'lang' => appLang(),
        'start_url' => './',
        'scope' => './',
        'display' => 'standalone',
        'background_color' => '#1c3f78',
        'theme_color' => '#1c3f78',
        'icons' => $icons,
    ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT);
}

/**
 * The service worker. It answers only page loads, and only when the network
 * fails; everything else (the JSON actions, films from the servers) never
 * passes through it.
 */
function appServeWorker(): void
{
    appSecurityHeaders();
    // The worker's own rules: it may load pages of this site, nothing else.
    header("Content-Security-Policy: default-src 'none'; connect-src 'self'");
    header('Content-Type: text/javascript; charset=utf-8');
    header('Cache-Control: no-cache');
    // The page "no connection" in every language of the installation; the
    // worker picks the one of the cookie, else the one of the browser.
    $pages = [];
    foreach (appLangs() as $l) {
        $pages[$l] = '<!DOCTYPE html><html lang="' . h($l) . '"><head><meta charset="utf-8">'
            . '<meta name="viewport" content="width=device-width, initial-scale=1">'
            . '<meta name="color-scheme" content="light dark"><title>' . h(APP_NAME) . '</title></head><body>'
            . '<h1>' . h(appTFor('No connection', $l)) . '</h1>'
            . '<p>' . h(appTFor('The web player needs the internet. Check the connection, then try again.', $l)) . '</p>'
            . '<p><a href="./">' . h(appTFor('Try again', $l)) . '</a></p></body></html>';
    }
    $c = $_COOKIE['app_lang'] ?? '';
    $chosen = is_string($c) && isset($pages[$c]) ? $c : '';
    $json = json_encode($pages, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP);
    $first = json_encode($chosen);
    echo <<<JS
// vault-player (https://github.com/burnersen/vault-player), AGPL-3.0-only
"use strict";
const PAGES = $json;
const CHOSEN = $first;
function offline() {
  const langs = [CHOSEN].concat((self.navigator.languages || []).map((l) => l.slice(0, 2)));
  const l = langs.find((x) => PAGES[x]) || Object.keys(PAGES)[0];
  return PAGES[l];
}
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (ev) => ev.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (ev) => {
  const r = ev.request;
  if (r.mode !== "navigate" || r.method !== "GET") return;
  ev.respondWith(fetch(r).catch(() => new Response(offline(), {
    status: 503,
    headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'", "Cache-Control": "no-store" },
  })));
});

JS;
}
