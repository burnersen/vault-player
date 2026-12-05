<?php
/*
 * vault-player (https://github.com/burnersen/vault-player)
 * Copyright (C) 2026 burnersen
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * The CryptBridge servers this player shows, and the tokens for them.
 *
 * A server is paired with the code that "sudo cryptbridge player add" shows
 * on it: cbplayer1.<base64url of JSON {v, server, name, id, key, admin}>.
 * The key never leaves PHP. The browser gets short-lived tokens signed with
 * it and talks to the server directly, so no video goes through this web
 * space. The format of a token is described in CryptBridge's player.py:
 *
 *   ID "." base64url(JSON {s, p|f, e, u}) "." base64url(HMAC-SHA256(key, ID "." base64url(JSON)))
 *
 * Administrators get "p": "/" (everything). A plain account gets the list
 * of what an administrator gave it ("p": [paths]): a folder in the list
 * gives that folder and its files, not its subfolders, so a new folder
 * stays hidden until it is given. Single files for <video src> get a
 * token of their own ("f": path), which keeps the address short. The
 * server checks all of this; this file only decides what to sign.
 */
defined('APP_VERSION') || exit;

const APP_PAIRING_PREFIX = 'cbplayer1.';
const APP_TOKEN_READ_SECONDS = 6 * 3600;   // a film paused for a while still plays on
const APP_TOKEN_ADMIN_SECONDS = 15 * 60;   // changing files: short, the page asks again
const APP_TOKEN_GIVEN_SECONDS = 15 * 60;   // the folder list of a plain account: a change shows soon
const APP_TOKEN_LINK_SECONDS = 30 * 60;    // a link to one file that leaves the page (copied, Safari): short
const APP_ACCESS_MAX_PATHS = 1000;         // the token of a plain account carries them all,
const APP_ACCESS_MAX_BYTES = 40000;        // in a header the server reads up to 64 KB of

function appB64e(string $data): string
{
    return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
}

function appB64d(string $text): string
{
    $raw = base64_decode(strtr($text, '-_', '+/'), true);
    return $raw === false ? '' : $raw;
}

/**
 * The address of a server's player service, checked: https, a host name,
 * an optional port and path, nothing else. http only for this computer
 * (tests, a player on the server itself behind its own proxy).
 */
function appCheckServerUrl(string $url): string
{
    $url = rtrim(trim($url), '/');
    if (!preg_match('#^(https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:\d{1,5})?|http://(127\.0\.0\.1|localhost)(:\d{1,5})?)(/[A-Za-z0-9._~/-]*)?$#', $url)) {
        return '';
    }
    return $url;
}

/** The origin (scheme, host, port) of an address, for the Content-Security-Policy. */
function appOrigin(string $url): string
{
    $p = parse_url($url);
    if (!is_array($p) || empty($p['scheme']) || empty($p['host'])) return '';
    return strtolower($p['scheme'] . '://' . $p['host']) . (isset($p['port']) ? ':' . (int)$p['port'] : '');
}

/**
 * Reads a pairing code. Gives the fields or throws a UserError that says
 * what is wrong in words.
 */
function appParsePairingCode(string $code): array
{
    $code = preg_replace('/\s+/', '', $code);
    $bad = new UserError(appT('This is not a pairing code.'), appT('On the server, run: sudo cryptbridge player add. Then copy the long line that starts with %s.', APP_PAIRING_PREFIX));
    if (strpos($code, APP_PAIRING_PREFIX) !== 0) throw $bad;
    $data = json_decode(appB64d(substr($code, strlen(APP_PAIRING_PREFIX))), true);
    if (!is_array($data) || ($data['v'] ?? 0) !== 1) throw $bad;
    $url = appCheckServerUrl((string)($data['server'] ?? ''));
    $id = (string)($data['id'] ?? '');
    $key = appB64d((string)($data['key'] ?? ''));
    if ($url === '' || !preg_match('/^[0-9a-f]{8}$/', $id) || strlen($key) !== 32) {
        throw new UserError(appT('The pairing code is incomplete.'), appT('Copy the whole line again, it is longer than the window.'));
    }
    $name = trim((string)($data['name'] ?? ''));
    if ($name === '' || preg_match('/[\x00-\x1f<>]/', $name)) $name = (string)parse_url($url, PHP_URL_HOST);
    return ['url' => $url, 'client_id' => $id, 'key' => $key, 'name' => function_exists('mb_substr') ? mb_substr($name, 0, 60, 'UTF-8') : substr($name, 0, 60), 'admin' => !empty($data['admin'])];
}

/**
 * The key is stored encrypted with the secret of this installation
 * (data/config.php): a copy of the database alone opens no vault.
 */
function appSealKey(string $key): string
{
    if (!function_exists('openssl_encrypt')) return 'plain:' . appB64e($key);
    $k = hash('sha256', appConfig()['secret'] . '|server-key', true);
    $iv = random_bytes(12);
    $tag = '';
    $enc = openssl_encrypt($key, 'aes-256-gcm', $k, OPENSSL_RAW_DATA, $iv, $tag);
    if ($enc === false) throw new RuntimeException('openssl_encrypt failed');
    return 'gcm:' . appB64e($iv . $tag . $enc);
}

function appOpenKey(string $sealed): string
{
    if (strpos($sealed, 'plain:') === 0) return appB64d(substr($sealed, 6));
    if (strpos($sealed, 'gcm:') !== 0 || !function_exists('openssl_decrypt')) return '';
    $raw = appB64d(substr($sealed, 4));
    $k = hash('sha256', appConfig()['secret'] . '|server-key', true);
    $key = openssl_decrypt(substr($raw, 28), 'aes-256-gcm', $k, OPENSSL_RAW_DATA, substr($raw, 0, 12), substr($raw, 12, 16));
    return $key === false ? '' : $key;
}

/** All servers, without their keys. With $me: only those the account may see. */
function appServers(?array $me = null): array
{
    if ($me !== null && !$me['is_admin']) {
        $rows = appQ('SELECT id, name, url, admin FROM servers WHERE id IN (SELECT server_id FROM access WHERE user_id = ?)
                      ORDER BY name COLLATE NOCASE, id', [$me['id']])->fetchAll();
    } else {
        $rows = appQ('SELECT id, name, url, admin FROM servers ORDER BY name COLLATE NOCASE, id')->fetchAll();
    }
    foreach ($rows as &$r) {
        $r['id'] = (int)$r['id'];
        $r['admin'] = (int)$r['admin'] === 1;
    }
    return $rows;
}

function appServer(int $id): array
{
    $row = appQ('SELECT * FROM servers WHERE id = ?', [$id])->fetch();
    if (!$row) throw new UserError(appT('This server does not exist (any more).'), appT('Please reload the page.'), 404);
    return $row;
}

/**
 * Signs a token for a server (see the head of this file). $what is a path
 * (everything below it), a list of given paths, or ['f' => path] for one file.
 */
function appSignToken(string $clientId, string $key, string $scope, $what, int $seconds, string $user): array
{
    $exp = time() + $seconds;
    $claims = ['s' => $scope];
    if (is_array($what) && isset($what['f'])) $claims['f'] = (string)$what['f'];
    else $claims['p'] = is_array($what) ? array_values($what) : (string)$what;
    $claims += ['e' => $exp, 'u' => $user];
    $body = appB64e((string)json_encode($claims, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
    $mac = hash_hmac('sha256', $clientId . '.' . $body, $key, true);
    return ['token' => $clientId . '.' . $body . '.' . appB64e($mac), 'exp' => $exp];
}

/**
 * A token for the signed in user: reading for everyone (what an
 * administrator gave a plain account), changing only for administrators of
 * a server that allows it. With $file: a token for that one file.
 */
function appTokenFor(array $me, int $serverId, string $scope, string $file = '', string $purpose = ''): array
{
    // A download and a link that leaves the page hold one file only, also for an administrator:
    // the address lands in the browser's history or somewhere else.
    if ($purpose !== '' && ($file === '' || $scope !== 'r')) {
        throw new UserError(appT('The request was not complete.'), appT('Please reload the page.'));
    }
    $s = appServer($serverId);
    if ($scope === 'a' && (!$me['is_admin'] || (int)$s['admin'] !== 1)) {
        throw new UserError(appT('Only administrators may change files.'), '', 403);
    }
    $what = '/';
    if (!$me['is_admin']) {
        $given = appAccess((int)$me['id'], $serverId);
        if (!$given) throw new UserError(appT('Your account may not see anything on this server.'), appT('An administrator can give it folders: Menu, Accounts, Access.'), 403);
        $what = $given;
        if ($file !== '') {
            if (!appMayRead($given, $file)) throw new UserError(appT('Your account may not open this file.'), '', 403);
            $what = ['f' => $file];
        }
    } elseif ($purpose !== '') {
        $what = ['f' => $file];
    }
    $key = appOpenKey((string)$s['key_enc']);
    if (strlen($key) !== 32) {
        throw new UserError(appT('The key of this server cannot be read.'), appT('Remove the server and pair it again with a new code.'), 500);
    }
    $seconds = $scope === 'a' ? APP_TOKEN_ADMIN_SECONDS : (is_array($what) && !isset($what['f']) ? APP_TOKEN_GIVEN_SECONDS : APP_TOKEN_READ_SECONDS);
    if ($purpose === 'link') $seconds = APP_TOKEN_LINK_SECONDS;
    $t = appSignToken((string)$s['client_id'], $key, $scope, $what, $seconds, $me['name']);
    return $t + ['url' => (string)$s['url']];
}

/** The origins of all servers, for connect-src and media-src of the page. */
function appServerOrigins(): array
{
    $out = [];
    try {
        foreach (appQ('SELECT url FROM servers')->fetchAll() as $r) {
            $o = appOrigin((string)$r['url']);
            if ($o !== '') $out[$o] = true;
        }
    } catch (Throwable $e) {
        appLog('warn', 'server list for the page policy not readable', ['cause' => $e->getMessage()]);
    }
    return array_keys($out);
}

/** Stores a pairing; the same server and ID again only gets the new key. Gives the id. */
function appSaveServer(array $c, string $name): int
{
    $old = appQ('SELECT id FROM servers WHERE url = ? AND client_id = ?', [$c['url'], $c['client_id']])->fetchColumn();
    if ($old) {
        appQ('UPDATE servers SET key_enc = ?, admin = ?, name = ? WHERE id = ?', [appSealKey($c['key']), $c['admin'] ? 1 : 0, $name, (int)$old]);
        $id = (int)$old;
    } else {
        appQ('INSERT INTO servers (name, url, client_id, key_enc, admin, created_at) VALUES (?, ?, ?, ?, ?, ?)',
            [$name, $c['url'], $c['client_id'], appSealKey($c['key']), $c['admin'] ? 1 : 0, time()]);
        $id = (int)appDb()->lastInsertId();
    }
    appLog('info', 'server paired', ['id' => $id, 'url' => $c['url'], 'admin' => $c['admin']]);
    return $id;
}

/**
 * A player installed by CryptBridge on the server itself ("sudo cryptbridge
 * player web") finds its pairing code in data/pair-server.txt and takes it
 * over by itself, then deletes the file: nobody has to copy anything.
 */
function appImportPairingFile(): void
{
    $file = APP_DATA . '/pair-server.txt';
    if (!is_file($file)) return;
    $code = (string)file_get_contents($file);
    try {
        $c = appParsePairingCode($code);
        appSaveServer($c, $c['name']);
    } catch (UserError $e) {
        appLog('warn', 'pairing file not usable', ['cause' => $e->getMessage()]);
    }
    if (!@unlink($file)) appLog('warn', 'pairing file could not be deleted', []); // ignore: logged, tried again next time
}

/* ---------- what plain accounts may see ---------- */

/** The paths an administrator gave an account on a server (empty: nothing). */
function appAccess(int $userId, int $serverId): array
{
    return array_map('strval', appQ('SELECT path FROM access WHERE user_id = ? AND server_id = ? ORDER BY path', [$userId, $serverId])->fetchAll(PDO::FETCH_COLUMN));
}

/** The folder of a path: "/Films/a.mkv" -> "/Films", "/a" -> "/". */
function appParentPath(string $path): string
{
    $slash = strrpos($path, '/');
    return $slash === false || $slash === 0 ? '/' : substr($path, 0, $slash);
}

/** The last part of a path; basename() depends on the locale with UTF-8 names. */
function appBaseName(string $path): string
{
    $slash = strrpos($path, '/');
    return $slash === false ? $path : substr($path, $slash + 1);
}

/**
 * Whether the given paths allow the file at $path, the same rule as the
 * server's (player.py, may_read): the file itself, a file in a given
 * folder (not in its subfolders), or a subtitle next to a given file.
 */
function appMayRead(array $given, string $path): bool
{
    if (in_array($path, $given, true) || in_array(appParentPath($path), $given, true)) return true;
    if (!preg_match('/\.(srt|vtt|ass)$/i', $path)) return false;
    $folder = appParentPath($path);
    $name = appBaseName($path);
    foreach ($given as $g) {
        $gName = appBaseName($g);
        $dot = strrpos($gName, '.');
        $stem = $dot ? substr($gName, 0, $dot) : $gName;
        if (appParentPath($g) === $folder && $stem !== '' && $name !== $gName && strpos($name, $stem . '.') === 0) return true;
    }
    return false;
}

/** A path for the access list: "/vault/...", without "..", hidden parts or control characters; '' if not usable. */
function appCleanAccessPath($p): string
{
    if (!is_string($p) || strlen($p) > 1000) return '';
    $parts = array_values(array_filter(explode('/', $p), function ($x) { return $x !== '' && $x !== '.'; }));
    foreach ($parts as $x) {
        if ($x === '..' || $x[0] === '.' || preg_match('/[\x00-\x1f\\\\]/', $x)) return '';
    }
    return $parts ? '/' . implode('/', $parts) : '';
}

/** Replaces what an account may see on a server. Gives the stored list. */
function appSetAccess(int $userId, int $serverId, array $paths): array
{
    $clean = [];
    foreach ($paths as $p) {
        $c = appCleanAccessPath($p);
        if ($c === '') throw new UserError(appT('The request was not complete.'), appT('Please reload the page.'));
        $clean[$c] = true;
    }
    $clean = array_keys($clean);
    sort($clean, SORT_STRING);
    if (count($clean) > APP_ACCESS_MAX_PATHS || strlen(implode('","', $clean)) > APP_ACCESS_MAX_BYTES) {
        throw new UserError(appT('That is too much to tick one by one (at most %d folders and files).', APP_ACCESS_MAX_PATHS),
            appT('Untick some subfolders, or make the account an administrator.'));
    }
    $db = appDb();
    $db->beginTransaction();
    try {
        appQ('DELETE FROM access WHERE user_id = ? AND server_id = ?', [$userId, $serverId]);
        foreach ($clean as $c) appQ('INSERT INTO access (user_id, server_id, path) VALUES (?, ?, ?)', [$userId, $serverId, $c]);
        $db->commit();
    } catch (Throwable $e) {
        $db->rollBack();
        throw $e;
    }
    appLog('info', 'access changed', ['user' => $userId, 'server' => $serverId, 'paths' => count($clean)]);
    return $clean;
}

/**
 * An administrator renamed or moved a folder or file: what was given goes
 * along, and so does where people stopped watching.
 */
function appMoveAccess(int $serverId, string $from, string $to): void
{
    $from = appCleanAccessPath($from);
    $to = appCleanAccessPath($to);
    if ($from === '' || $to === '' || $from === $to) return;
    $n = strlen($from);
    foreach (['access', 'progress'] as $table) {
        // A row that would collide with one already at the new place stays as it is.
        appQ("UPDATE OR IGNORE $table SET path = ? || substr(path, ?) WHERE server_id = ? AND (path = ? OR substr(path, 1, ?) = ?)",
            [$to, $n + 1, $serverId, $from, $n + 1, $from . '/']);
    }
}
