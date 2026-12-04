<?php
/*
 * vault-player (https://github.com/burnersen/vault-player)
 * Copyright (C) 2026 burnersen
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Accounts, set up, sign in, sessions. The first account is the
 * administrator. A session is a random token in an httponly cookie; the
 * database keeps only its SHA-256, so a copy of the database signs nobody in.
 */
defined('APP_VERSION') || exit;

function appHasUsers(): bool
{
    return (int)appDb()->query('SELECT COUNT(*) FROM users')->fetchColumn() > 0;
}

/** Checks a new name, gives an error text or ''. */
function appCheckName(string $name): string
{
    $len = function_exists('mb_strlen') ? mb_strlen($name, 'UTF-8') : strlen($name); // mbstring is not on every host
    if ($len < 2 || $len > 30) return appT('The name must be 2 to 30 characters long.');
    if (preg_match('/[\x00-\x1f<>]/', $name)) return appT('The name contains characters that are not allowed.');
    return '';
}

function appCheckPass(string $pass): string
{
    if (strlen($pass) < 10) return appT('The password must be at least 10 characters long.');
    if (strlen($pass) > 200) return appT('The password is too long.');
    return '';
}

function appSessionCookie(string $value, int $expires): void
{
    setcookie(APP_COOKIE, $value, ['expires' => $expires, 'path' => appCookiePath(),
        'secure' => appIsHttps(), 'httponly' => true, 'samesite' => 'Lax']);
}

function appStartSession(int $userId): void
{
    $token = bin2hex(random_bytes(32));
    $exp = time() + APP_SESSION_DAYS * 86400;
    appQ('INSERT INTO sessions (hash, user_id, csrf, expires, touched) VALUES (?, ?, ?, ?, ?)',
        [hash('sha256', $token), $userId, bin2hex(random_bytes(24)), $exp, time()]);
    appSessionCookie($token, $exp);
    if (random_int(1, 20) === 1) appQ('DELETE FROM sessions WHERE expires < ?', [time()]);
}

/** The signed in user or null: id, name, is_admin, csrf, hash. */
function appCurrentUser(): ?array
{
    static $done = false, $user = null;
    if ($done) return $user;
    $done = true;
    $token = $_COOKIE[APP_COOKIE] ?? '';
    if (!is_string($token) || !preg_match('/^[0-9a-f]{64}$/', $token)) return null;
    $hash = hash('sha256', $token);
    $row = appQ('SELECT s.csrf, s.touched, u.id, u.name, u.is_admin FROM sessions s JOIN users u ON u.id = s.user_id
                 WHERE s.hash = ? AND s.expires > ?', [$hash, time()])->fetch();
    if (!$row) return null;
    // Extend at most once a day, so the polling of the page writes nothing.
    if (time() - (int)$row['touched'] > 86400) {
        $exp = time() + APP_SESSION_DAYS * 86400;
        appQ('UPDATE sessions SET expires = ?, touched = ? WHERE hash = ?', [$exp, time(), $hash]);
        appSessionCookie($token, $exp);
    }
    return $user = ['id' => (int)$row['id'], 'name' => (string)$row['name'], 'is_admin' => (int)$row['is_admin'] === 1,
        'csrf' => (string)$row['csrf'], 'hash' => $hash];
}

function appLogout(array $me): void
{
    appQ('DELETE FROM sessions WHERE hash = ?', [$me['hash']]);
    appSessionCookie('', time() - 3600);
}

/** First account = administrator. Gives an error text or ''. */
function appSetup(string $name, string $pass, string $pass2): string
{
    $name = trim($name);
    if (($e = appCheckName($name)) !== '') return $e;
    if (($e = appCheckPass($pass)) !== '') return $e;
    if ($pass !== $pass2) return appT('The two passwords do not match.');
    $db = appDb();
    $db->beginTransaction();
    // Checked again inside the transaction: two set ups at the same moment make only one administrator.
    if ((int)$db->query('SELECT COUNT(*) FROM users')->fetchColumn() > 0) {
        $db->rollBack();
        return appT('%s is set up already.', APP_NAME);
    }
    appQ('INSERT INTO users (name, pass, is_admin, created_at) VALUES (?, ?, 1, ?)', [$name, password_hash($pass, PASSWORD_DEFAULT), time()]);
    $uid = (int)$db->lastInsertId();
    $db->commit();
    appLog('info', 'set up, first account created', []);
    appStartSession($uid);
    return '';
}

function appLogin(string $name, string $pass): string
{
    $name = trim($name);
    if ($name === '' || $pass === '') return appT('Please enter name and password.');
    $lower = function_exists('mb_strtolower') ? mb_strtolower($name, 'UTF-8') : strtolower($name);
    $wait = max(appThrottleWait('login|' . $lower), appThrottleWait('login'));
    if ($wait > 0) return appThrottleMessage($wait);
    $row = appQ('SELECT id, pass FROM users WHERE name = ?', [$name])->fetch();
    // Without a hit a dummy hash is checked too, so the time of the answer tells nobody whether the name exists.
    $ok = password_verify($pass, $row ? (string)$row['pass'] : '$2y$10$abcdefghijklmnopqrstuuJ7i0kE5cH3f8QZ6y0K3d0a8mQ9oQe1e');
    if (!$row || !$ok) {
        appThrottleFail('login|' . $lower);
        appThrottleFail('login', 15);
        appLog('info', 'sign in failed', []); // no name: it may be a password typed into the wrong field
        return appT('Wrong name or password.');
    }
    appThrottleClear('login|' . $lower);
    if (password_needs_rehash((string)$row['pass'], PASSWORD_DEFAULT)) {
        appQ('UPDATE users SET pass = ? WHERE id = ?', [password_hash($pass, PASSWORD_DEFAULT), $row['id']]);
    }
    appStartSession((int)$row['id']);
    return '';
}

/* ---------- accounts, kept by the administrators ---------- */

/** All accounts for the administrators' list. */
function appUsers(): array
{
    $rows = appQ('SELECT id, name, is_admin, created_at FROM users ORDER BY name COLLATE NOCASE')->fetchAll();
    foreach ($rows as &$r) {
        $r['id'] = (int)$r['id'];
        $r['is_admin'] = (int)$r['is_admin'] === 1;
        $r['created_at'] = (int)$r['created_at'];
    }
    return $rows;
}

/** A new account. Gives its id; a bad name or password is a UserError. */
function appAddUser(string $name, string $pass, bool $admin): int
{
    $name = trim($name);
    if (($e = appCheckName($name)) !== '') throw new UserError($e);
    if (($e = appCheckPass($pass)) !== '') throw new UserError($e);
    if ((int)appDb()->query('SELECT COUNT(*) FROM users')->fetchColumn() >= APP_MAX_USERS) {
        throw new UserError(appT('There are %d accounts already, that is the most.', APP_MAX_USERS));
    }
    if (appQ('SELECT 1 FROM users WHERE name = ?', [$name])->fetchColumn()) {
        throw new UserError(appT('An account with this name exists already.'), '', 409);
    }
    appQ('INSERT INTO users (name, pass, is_admin, created_at) VALUES (?, ?, ?, ?)', [$name, password_hash($pass, PASSWORD_DEFAULT), $admin ? 1 : 0, time()]);
    $id = (int)appDb()->lastInsertId();
    appLog('info', 'account created', ['id' => $id, 'admin' => $admin]);
    return $id;
}

function appAdminCount(): int
{
    return (int)appDb()->query('SELECT COUNT(*) FROM users WHERE is_admin = 1')->fetchColumn();
}

/** Makes an account administrator or plain user. The last administrator stays one. */
function appSetAdmin(array $me, int $id, bool $admin): void
{
    $row = appQ('SELECT is_admin FROM users WHERE id = ?', [$id])->fetch();
    if (!$row) throw new UserError(appT('This account does not exist (any more).'), '', 404);
    if (!$admin && (int)$row['is_admin'] === 1 && appAdminCount() <= 1) {
        throw new UserError(appT('The last administrator cannot become a plain user.'), appT('Make another account administrator first.'));
    }
    if (!$admin && $id === $me['id']) {
        throw new UserError(appT('You cannot take away your own administrator rights.'), appT('Another administrator can do that.'));
    }
    appQ('UPDATE users SET is_admin = ? WHERE id = ?', [$admin ? 1 : 0, $id]);
    appLog('info', 'account role changed', ['id' => $id, 'admin' => $admin]);
}

/** A new password; every session of the account ends, except the one of the caller. */
function appSetPassword(int $id, string $pass, string $keepSession = ''): void
{
    if (($e = appCheckPass($pass)) !== '') throw new UserError($e);
    $n = appQ('UPDATE users SET pass = ? WHERE id = ?', [password_hash($pass, PASSWORD_DEFAULT), $id])->rowCount();
    if ($n === 0) throw new UserError(appT('This account does not exist (any more).'), '', 404);
    appQ('DELETE FROM sessions WHERE user_id = ? AND hash <> ?', [$id, $keepSession]);
    appLog('info', 'password changed', ['id' => $id]);
}

/** Checks the current password of the signed in user, with the brake. */
function appCheckOwnPassword(array $me, string $pass): void
{
    $wait = appThrottleWait('pass|' . $me['id']);
    if ($wait > 0) throw new UserError(appThrottleMessage($wait), '', 429);
    $hash = (string)appQ('SELECT pass FROM users WHERE id = ?', [$me['id']])->fetchColumn();
    if (!password_verify($pass, $hash)) {
        appThrottleFail('pass|' . $me['id']);
        throw new UserError(appT('The current password is wrong.'), '', 403);
    }
    appThrottleClear('pass|' . $me['id']);
}

function appDeleteUser(array $me, int $id): void
{
    if ($id === $me['id']) throw new UserError(appT('You cannot delete your own account.'));
    $row = appQ('SELECT is_admin FROM users WHERE id = ?', [$id])->fetch();
    if (!$row) throw new UserError(appT('This account does not exist (any more).'), '', 404);
    if ((int)$row['is_admin'] === 1 && appAdminCount() <= 1) throw new UserError(appT('The last administrator cannot be deleted.'));
    appQ('DELETE FROM users WHERE id = ?', [$id]);
    appLog('info', 'account deleted', ['id' => $id]);
}
