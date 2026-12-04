<?php
/*
 * vault-player (https://github.com/burnersen/vault-player)
 * Copyright (C) 2026 burnersen
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Every JSON action. Included by index.php with $me and $action set.
 * Rules: reading is GET, changing is POST with the session's token in the
 * X-CSRF header and a JSON body; every input is checked here before use;
 * errors are thrown as UserError and answered in one place (errors.php).
 */
defined('APP_VERSION') || exit;

appWantsJson(true);

function appJson(array $data, int $status = 200): void
{
    http_response_code($status);
    appSecurityHeaders();
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

/** A text from the JSON body: trimmed, at most $max characters, never an array. */
function appInText(array $in, string $key, int $max): string
{
    $v = $in[$key] ?? '';
    if (!is_string($v)) throw new UserError(appT('The request was not complete.'), appT('Please reload the page.'));
    $v = trim($v);
    $len = function_exists('mb_strlen') ? mb_strlen($v, 'UTF-8') : strlen($v);
    if ($len > $max) throw new UserError(appT('The text is too long (at most %d characters).', $max));
    return $v;
}

if (!$me) throw new UserError(appT('Not signed in.'), appT('Please reload the page and sign in.'), 401);

$isPost = ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST';
$in = [];
if ($isPost) {
    $token = (string)($_SERVER['HTTP_X_CSRF'] ?? '');
    if ($token === '' || !hash_equals($me['csrf'], $token)) {
        throw new UserError(appT('The session has expired.'), appT('Please reload the page.'), 403);
    }
    $body = (string)file_get_contents('php://input');
    if (strlen($body) > 1000000) throw new UserError(appT('The request is too large.'), '', 413);
    $in = $body === '' ? [] : json_decode($body, true);
    if (!is_array($in)) throw new UserError(appT('The request was not complete.'), appT('Please reload the page.'));
}
$reading = ['state', 'token', 'users'];
if (in_array($action, $reading, true) === $isPost) throw new UserError(appT('Wrong kind of request.'), '', 405);

$admins = ['users', 'user_add', 'user_update', 'user_delete', 'server_add', 'server_update', 'server_remove'];
if (in_array($action, $admins, true) && !$me['is_admin']) {
    throw new UserError(appT('Only administrators may do this.'), '', 403);
}

/** A file path inside a server: starts with "/", no "..", at most 4000 characters. */
function appInPath(array $in, string $key): string
{
    $p = appInText($in, $key, 4000);
    if ($p === '' || $p[0] !== '/' || preg_match('~(^|/)\.\.(/|$)|[\x00-\x1f]~', $p)) {
        throw new UserError(appT('The request was not complete.'), appT('Please reload the page.'));
    }
    return $p;
}

switch ($action) {
    case 'state':
        $progress = appQ('SELECT server_id, path, pos, dur, updated_at FROM progress WHERE user_id = ? ORDER BY updated_at DESC LIMIT 500', [$me['id']])->fetchAll();
        foreach ($progress as &$p) {
            $p = ['server' => (int)$p['server_id'], 'path' => (string)$p['path'], 'pos' => (float)$p['pos'], 'dur' => (float)$p['dur'], 'at' => (int)$p['updated_at']];
        }
        unset($p);
        appJson(['me' => ['id' => $me['id'], 'name' => $me['name'], 'admin' => $me['is_admin']], 'servers' => appServers(),
            'progress' => $progress, 'version' => APP_VERSION]);

    case 'token':
        $scope = ($_GET['scope'] ?? 'r') === 'a' ? 'a' : 'r';
        appJson(appTokenFor($me, (int)($_GET['server'] ?? 0), $scope));

    case 'progress_save':
        $server = (int)($in['server'] ?? 0);
        appServer($server);
        $path = appInPath($in, 'path');
        $pos = (float)($in['pos'] ?? 0);
        $dur = (float)($in['dur'] ?? 0);
        if ($pos < 0 || $dur < 0 || $pos > 1e6 || $dur > 1e6) throw new UserError(appT('The request was not complete.'));
        appQ('INSERT INTO progress (user_id, server_id, path, pos, dur, updated_at) VALUES (?, ?, ?, ?, ?, ?)
              ON CONFLICT (user_id, server_id, path) DO UPDATE SET pos = excluded.pos, dur = excluded.dur, updated_at = excluded.updated_at',
            [$me['id'], $server, $path, $pos, $dur, time()]);
        if (random_int(1, 50) === 1) {
            // Keep the newest 500 per user; older ones are forgotten.
            appQ('DELETE FROM progress WHERE user_id = ? AND rowid NOT IN (SELECT rowid FROM progress WHERE user_id = ? ORDER BY updated_at DESC LIMIT 500)', [$me['id'], $me['id']]);
        }
        appJson(['ok' => true]);

    case 'progress_forget':
        appQ('DELETE FROM progress WHERE user_id = ? AND server_id = ? AND path = ?', [$me['id'], (int)($in['server'] ?? 0), appInPath($in, 'path')]);
        appJson(['ok' => true]);

    case 'password':
        appCheckOwnPassword($me, (string)($in['old'] ?? ''));
        appSetPassword($me['id'], (string)($in['new'] ?? ''), $me['hash']);
        appJson(['ok' => true]);

    case 'logout':
        appLogout($me);
        appJson(['ok' => true]);

    /* ---------- administrators ---------- */

    case 'users':
        appJson(['users' => appUsers()]);

    case 'user_add':
        appAddUser(appInText($in, 'name', 30), (string)($in['pass'] ?? ''), !empty($in['admin']));
        appJson(['ok' => true]);

    case 'user_update':
        $id = (int)($in['id'] ?? 0);
        if (array_key_exists('admin', $in)) appSetAdmin($me, $id, !empty($in['admin']));
        if (isset($in['pass']) && $in['pass'] !== '') appSetPassword($id, (string)$in['pass'], $id === $me['id'] ? $me['hash'] : '');
        appJson(['ok' => true]);

    case 'user_delete':
        appDeleteUser($me, (int)($in['id'] ?? 0));
        appJson(['ok' => true]);

    case 'server_add':
        $c = appParsePairingCode(appInText($in, 'code', 2000));
        $name = appInText($in, 'name', 60);
        if ($name === '') $name = $c['name'];
        if (preg_match('/[\x00-\x1f<>]/', $name)) throw new UserError(appT('The name contains characters that are not allowed.'));
        // The same pairing again (a new key from "player add") replaces the old one, it is not doubled.
        appJson(['ok' => true, 'id' => appSaveServer($c, $name)]);

    case 'server_update':
        $id = (int)($in['id'] ?? 0);
        appServer($id);
        $name = appInText($in, 'name', 60);
        if ($name === '' || preg_match('/[\x00-\x1f<>]/', $name)) throw new UserError(appT('The name contains characters that are not allowed.'));
        appQ('UPDATE servers SET name = ? WHERE id = ?', [$name, $id]);
        appJson(['ok' => true]);

    case 'server_remove':
        $id = (int)($in['id'] ?? 0);
        appServer($id);
        appQ('DELETE FROM servers WHERE id = ?', [$id]);
        appLog('info', 'server removed', ['id' => $id]);
        appJson(['ok' => true]);

    default:
        throw new UserError(appT('Unknown action.'), '', 404);
}
