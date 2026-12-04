<?php
/*
 * vault-player (https://github.com/burnersen/vault-player)
 * Copyright (C) 2026 burnersen
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Settings of the installation, database (SQLite), changes of the format.
 */
defined('APP_VERSION') || exit;

/**
 * data/config.php: random name of the database and the secret of this
 * installation, made on the first call. A .php file cannot be downloaded,
 * and without the name nobody finds the database even if .htaccess is
 * ignored (08, S14).
 */
function appConfig(): array
{
    static $cfg = null;
    if ($cfg !== null) return $cfg;
    $file = appDataDir() . '/config.php';
    if (is_file($file)) {
        $c = require $file;
        if (is_array($c) && !empty($c['db']) && !empty($c['secret'])) return $cfg = $c;
        appLog('warn', 'config.php damaged, made new', []);
        @rename($file, $file . '.damaged-' . date('Ymd-His')); // ignore: kept aside if possible, a new one follows (05, K10)
    }
    $c = ['db' => 'app_' . bin2hex(random_bytes(12)) . '.sqlite', 'secret' => bin2hex(random_bytes(32))];
    appWriteAtomic($file, "<?php\n// Made by " . APP_NAME . ". Do not delete, do not share.\nreturn " . var_export($c, true) . ";\n");
    return $cfg = $c;
}

function appDb(): PDO
{
    static $pdo = null;
    if ($pdo !== null) return $pdo;
    if (!extension_loaded('pdo_sqlite')) {
        throw new UserError(appT('The PHP extension pdo_sqlite is missing.'), appT('Turn it on in the PHP settings of your web space.'), 500);
    }
    try {
        $pdo = new PDO('sqlite:' . appDataDir() . '/' . appConfig()['db']);
        $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
        $pdo->exec('PRAGMA busy_timeout = 5000');  // two requests at once wait instead of failing
        $pdo->exec('PRAGMA foreign_keys = ON');
        appMigrate($pdo);
    } catch (PDOException $e) {
        $pdo = null;
        throw new UserError(appT('The database could not be opened.'), appT('Is the disk full, or may PHP not write to data/?'), 500, $e);
    }
    return $pdo;
}

/**
 * Changes of the format, one step per version of the schema, in a
 * transaction. PRAGMA user_version says how far a database is. Never change
 * an old step: append a new one (05, K10).
 */
function appMigrations(): array
{
    return [
        1 => [
            'CREATE TABLE settings (k TEXT PRIMARY KEY, v TEXT NOT NULL)',
            'CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE COLLATE NOCASE,
                pass TEXT NOT NULL, is_admin INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)',
            'CREATE TABLE sessions (hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                csrf TEXT NOT NULL, expires INTEGER NOT NULL, touched INTEGER NOT NULL)',
            'CREATE TABLE throttle (k TEXT PRIMARY KEY, fails INTEGER NOT NULL, until_at INTEGER NOT NULL, last INTEGER NOT NULL)',
            // The CryptBridge servers; key_enc is the key of the pairing, sealed (servers.php).
            'CREATE TABLE servers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, url TEXT NOT NULL,
                client_id TEXT NOT NULL, key_enc TEXT NOT NULL, admin INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)',
            // Where a user stopped watching: one row per user, server and file.
            'CREATE TABLE progress (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE, path TEXT NOT NULL,
                pos REAL NOT NULL, dur REAL NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (user_id, server_id, path))',
            'CREATE INDEX progress_recent ON progress (user_id, updated_at)',
        ],
        2 => [
            // What a plain account may see on a server (servers.php, appMayRead). No row: nothing.
            'CREATE TABLE access (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                server_id INTEGER NOT NULL REFERENCES servers(id) ON DELETE CASCADE, path TEXT NOT NULL,
                PRIMARY KEY (user_id, server_id, path))',
        ],
    ];
}

function appMigrate(PDO $pdo): void
{
    $steps = appMigrations();
    $have = (int)$pdo->query('PRAGMA user_version')->fetchColumn();
    $want = max(array_keys($steps));
    if ($have >= $want) return;
    if ($have === 0) {
        // WAL: readers do not wait for a writer. Not possible on every host, then the default stays.
        try {
            $pdo->query('PRAGMA journal_mode = WAL')->fetchAll();
        } catch (PDOException $e) {
            appLog('info', 'no WAL on this host', ['cause' => $e->getMessage()]);
        }
    }
    $pdo->beginTransaction();
    try {
        for ($v = $have + 1; $v <= $want; $v++) {
            foreach ($steps[$v] as $sql) $pdo->exec($sql);
        }
        $pdo->exec('PRAGMA user_version = ' . $want);
        $pdo->commit();
    } catch (PDOException $e) {
        $pdo->rollBack();
        throw $e;
    }
    appLog('info', 'database format changed', ['from' => $have, 'to' => $want]);
}

/** A query with placeholders. Never put input into the SQL text itself (08, S14). */
function appQ(string $sql, array $args = []): PDOStatement
{
    $st = appDb()->prepare($sql);
    $st->execute($args);
    return $st;
}

function appGet(string $k, string $default = ''): string
{
    $v = appQ('SELECT v FROM settings WHERE k = ?', [$k])->fetchColumn();
    return $v === false ? $default : (string)$v;
}

function appSet(string $k, string $v): void
{
    appQ('INSERT INTO settings (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', [$k, $v]);
}
