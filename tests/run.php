<?php
/*
 * vault-player (https://github.com/burnersen/vault-player)
 * Copyright (C) 2026 burnersen
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * All tests, without PHPUnit or anything else to install (06, T13):
 *
 *   php tests/run.php
 *
 * Part 1 calls the functions directly. Part 2 starts the real program with
 * PHP's own web server on 127.0.0.1 in a temporary folder and goes through
 * it like a browser: set up, sign in, notes, wrong token, sign out, the
 * brake, the installer of a release. Nothing outside the temporary folders
 * is touched, nothing goes into the network.
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

$ROOT = dirname(__DIR__);
$TMP = sys_get_temp_dir() . '/vault-player-test-' . bin2hex(random_bytes(4));
mkdir($TMP, 0700, true);
$FAILED = 0;
$COUNT = 0;

function check(string $name, bool $ok, $got = null): void
{
    global $FAILED, $COUNT;
    $COUNT++;
    if ($ok) {
        echo "ok    $name\n";
        return;
    }
    $FAILED++;
    echo "FAIL  $name" . ($got !== null ? '  (got: ' . substr(var_export($got, true), 0, 300) . ')' : '') . "\n";
}

function rmTree(string $dir): void
{
    if (!is_dir($dir)) return;
    foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::CHILD_FIRST) as $f) {
        $f->isDir() ? rmdir($f->getPathname()) : unlink($f->getPathname());
    }
    rmdir($dir);
}

register_shutdown_function(function () use ($TMP) {
    rmTree($TMP);
});

/* ======================= part 1: functions ======================= */

define('APP_VERSION', 'test');
define('APP_NAME', 'vault-player');
define('APP_ROOT', $ROOT);
define('APP_DIR', $ROOT . '/app');
define('APP_DATA', $TMP . '/unit-data');
define('APP_COOKIE', 'VAULT_PLAYER_SESS');
define('APP_SESSION_DAYS', 90);
define('APP_MAX_USERS', 50);
// The languages of this project, as index.php says (new-project.sh may have cut them down).
define('APP_LANGS', preg_match("~define\\('APP_LANGS', '([a-z,]+)'\\)~", (string)file_get_contents($ROOT . '/index.php'), $lm) ? $lm[1] : 'en');
foreach (['errors', 'log', 'lang', 'files', 'db', 'security', 'throttle', 'auth', 'servers'] as $lib) require $ROOT . "/app/lib/$lib.php";
$LANGS = explode(',', APP_LANGS);
// The texts the web tests expect, in the language the server will answer in.
$WEBLANG = in_array('en', $LANGS, true) ? 'en' : $LANGS[0];
$TABLE = $WEBLANG === 'en' ? [] : (array)(require $ROOT . "/app/lang/$WEBLANG.php");
function X(string $s): string
{
    global $TABLE;
    return isset($TABLE[$s]) && $TABLE[$s] !== '' ? $TABLE[$s] : $s;
}
/** The part of a text before its first placeholder. */
function XS(string $s): string
{
    $t = X($s);
    $p = strpos($t, '%');
    return $p === false ? $t : substr($t, 0, $p);
}
if (in_array('de', $LANGS, true)) $_COOKIE['app_lang'] = 'de'; // before the first text: the language of a request is decided once

check('h() escapes markup and quotes', h('<a href="x">\'') === '&lt;a href=&quot;x&quot;&gt;&#039;', h('<a href="x">\''));
check('throttle: two free tries', appThrottleSeconds(1) === 0 && appThrottleSeconds(0) === 0);
check('throttle: grows', appThrottleSeconds(2) === 3 && appThrottleSeconds(5) === 60 && appThrottleSeconds(6) === 120);
check('throttle: at most 15 minutes', appThrottleSeconds(50) === 900);
check('throttle: free tries of a shared bucket', appThrottleSeconds(5 - 15) === 0);
check('name too short', appCheckName('a') !== '');
check('name with markup', appCheckName('a<b>') !== '');
check('name ok', appCheckName('Anna') === '');
check('password too short', appCheckPass('short') !== '');
check('password ok', appCheckPass('a good long passphrase') === '');

$_SERVER['REMOTE_ADDR'] = '2001:db8:1:2:3:4:5:6';
check('IPv6 is cut to its /64', appClientIp() === '20010db800010002/64', appClientIp());
$_SERVER['REMOTE_ADDR'] = 'not an address';
check('a broken address does not count as one', appClientIp() === '0');
$_SERVER['REMOTE_ADDR'] = '203.0.113.7';

if (in_array('de', $LANGS, true)) check('German table is used', appT('Sign in') !== 'Sign in', appT('Sign in'));
check('placeholders are filled in', strpos(appT('Set up %s', 'X'), 'X') !== false);

$db = appDb();
check('database created with the current format', (int)$db->query('PRAGMA user_version')->fetchColumn() === max(array_keys(appMigrations())));
check('data/ is locked', is_file(APP_DATA . '/.htaccess') && is_file(APP_DATA . '/index.html'));
check('config.php holds a random name and secret', preg_match('/^app_[0-9a-f]{24}\.sqlite$/', appConfig()['db']) === 1 && strlen(appConfig()['secret']) === 64);
appSet('x', '1');
appSet('x', '2');
check('settings: a key is replaced, not doubled', appGet('x') === '2');
check('settings: default for a missing key', appGet('nope', 'd') === 'd');

appWriteAtomic(APP_DATA . '/t.txt', 'hello');
check('atomic write leaves no .part', is_file(APP_DATA . '/t.txt') && !is_file(APP_DATA . '/t.txt.part'));

appThrottleFail('t');
check('one failure: still free', appThrottleWait('t') === 0);
appThrottleFail('t');
check('second failure: wait', appThrottleWait('t') > 0);
appThrottleClear('t');
check('clear: free again', appThrottleWait('t') === 0);

appLog('info', 'test line', ['n' => 1]);
$lines = file(APP_DATA . '/logs/app.log', FILE_IGNORE_NEW_LINES) ?: [];
$line = json_decode((string)end($lines), true);
check('log: one JSON line', is_array($line) && $line['msg'] === 'test line' && $line['n'] === 1);

// --- servers: pairing code, sealed key, tokens like CryptBridge's player.py checks them ---
$key = random_bytes(32);
$pair = function (array $data): string {
    return APP_PAIRING_PREFIX . appB64e((string)json_encode($data, JSON_UNESCAPED_SLASHES));
};
$good = ['v' => 1, 'server' => 'https://vault.example.org/.player', 'name' => 'vault.example.org', 'id' => 'ab12cd34', 'key' => appB64e($key), 'admin' => true];
$c = appParsePairingCode("  " . $pair($good) . "\n");
check('pairing code: read', $c['url'] === 'https://vault.example.org/.player' && $c['client_id'] === 'ab12cd34' && $c['key'] === $key && $c['admin'] === true, $c);
foreach ([
    'not a code' => 'hello',
    'http to another computer' => $pair(['server' => 'http://vault.example.org/.player'] + $good),
    'script address' => $pair(['server' => 'javascript:alert(1)'] + $good),
    'short key' => $pair(['key' => appB64e('short')] + $good),
    'bad id' => $pair(['id' => '../x'] + $good),
    'other version' => $pair(['v' => 2] + $good),
] as $what => $bad) {
    $refused = false;
    try {
        appParsePairingCode($bad);
    } catch (UserError $e) {
        $refused = true;
    }
    check("pairing code refused: $what", $refused);
}
check('server address: http only for this computer', appCheckServerUrl('http://127.0.0.1:8091') !== '' && appCheckServerUrl('http://example.org') === '');
check('origin of a server address', appOrigin('https://Vault.Example.org:8443/.player') === 'https://vault.example.org:8443');
$sealed = appSealKey($key);
check('key is sealed, not stored as it is', strpos($sealed, appB64e($key)) === false && appOpenKey($sealed) === $key);
check('a damaged sealed key opens nothing', appOpenKey(substr($sealed, 0, -4) . 'AAAA') === '');
$t = appSignToken('ab12cd34', $key, 'r', '/', 60, 'Anna');
$parts = explode('.', $t['token']);
$claims = json_decode(appB64d($parts[1]), true);
check('token: three parts, claims as player.py reads them', count($parts) === 3 && $claims['s'] === 'r' && $claims['p'] === '/' && $claims['u'] === 'Anna' && $claims['e'] === $t['exp'], $claims);
check('token: signature over ID and claims', hash_equals(hash_hmac('sha256', $parts[0] . '.' . $parts[1], $key, true), appB64d($parts[2])));
$claims = json_decode(appB64d(explode('.', appSignToken('ab12cd34', $key, 'r', ['/Films', '/Series/S1'], 60, 'Ben')['token'])[1]), true);
check('token: the given paths as a list', $claims['p'] === ['/Films', '/Series/S1'] && !isset($claims['f']), $claims);
$claims = json_decode(appB64d(explode('.', appSignToken('ab12cd34', $key, 'r', ['f' => '/Films/a.mkv'], 60, 'Ben')['token'])[1]), true);
check('token: one file', $claims['f'] === '/Films/a.mkv' && !isset($claims['p']), $claims);
$given = ['/Films', '/Series/S1/e1.mkv'];
check('may read: a file in a given folder', appMayRead($given, '/Films/a.mkv'));
check('may read: not in a subfolder of a given folder', !appMayRead($given, '/Films/Kids/a.mkv'));
check('may read: a given file and its subtitles', appMayRead($given, '/Series/S1/e1.mkv') && appMayRead($given, '/Series/S1/e1.de.srt') && appMayRead($given, '/Series/S1/e1.vtt'));
check('may read: not the files next to a given file', !appMayRead($given, '/Series/S1/e2.mkv') && !appMayRead($given, '/Series/S1/e10.srt'));
check('may read: nothing elsewhere', !appMayRead($given, '/Backup/x.zip') && !appMayRead([], '/Films/a.mkv'));
check('access paths: cleaned', appCleanAccessPath('Films//Kids/') === '/Films/Kids' && appCleanAccessPath('/Films/../x') === ''
    && appCleanAccessPath('/Films/.trash/x') === '' && appCleanAccessPath('/') === '' && appCleanAccessPath(['x']) === '');

/* ======================= part 2: the real program ======================= */

/** A free port: bind to 0, read it, close. */
function freePort(): int
{
    $s = stream_socket_server('tcp://127.0.0.1:0');
    $name = stream_socket_get_name($s, false);
    fclose($s);
    return (int)substr((string)$name, strrpos((string)$name, ':') + 1);
}

/** Starts php -S for $docroot; gives the base address. The process ends with the tests. */
function serve(string $docroot, array $env): string
{
    $port = freePort();
    // output_buffering=0 like many hosts and the official PHP images: a header
    // sent after the first byte of the page then fails here too, not only there.
    $cmd = [PHP_BINARY, '-d', 'output_buffering=0', '-S', "127.0.0.1:$port", '-t', $docroot];
    $proc = proc_open($cmd, [0 => ['pipe', 'r'], 1 => ['file', '/dev/null', 'w'], 2 => ['file', '/dev/null', 'w']], $pipes, $docroot, $env + getenv());
    if (!is_resource($proc)) {
        echo "FAIL  cannot start php -S\n";
        exit(1);
    }
    register_shutdown_function(function () use ($proc) {
        proc_terminate($proc);
    });
    for ($i = 0; $i < 50; $i++) {
        $c = @fsockopen('127.0.0.1', $port);
        if ($c) {
            fclose($c);
            break;
        }
        usleep(100000);
    }
    return "http://127.0.0.1:$port";
}

/** One request like a browser with a cookie jar. Gives status, headers (lower case) and body. */
function req(string $url, string $method = 'GET', $body = null, array $headers = []): array
{
    static $jar = [];
    if ($url === 'reset-cookies') {
        $jar = [];
        return [];
    }
    $h = $headers;
    if ($jar) {
        $pairs = [];
        foreach ($jar as $k => $v) $pairs[] = "$k=$v";
        $h[] = 'Cookie: ' . implode('; ', $pairs);
    }
    if (is_array($body)) {
        $body = http_build_query($body);
        $h[] = 'Content-Type: application/x-www-form-urlencoded';
    }
    $ctx = stream_context_create(['http' => ['method' => $method, 'header' => implode("\r\n", $h), 'content' => (string)$body,
        'ignore_errors' => true, 'follow_location' => 0, 'timeout' => 20]]);
    $out = @file_get_contents($url, false, $ctx);
    $status = 0;
    $hs = [];
    foreach ($http_response_header ?? [] as $line) {
        if (preg_match('~^HTTP/\S+ (\d+)~', $line, $m)) {
            $status = (int)$m[1];
            continue;
        }
        $p = strpos($line, ':');
        if ($p === false) continue;
        $k = strtolower(trim(substr($line, 0, $p)));
        $v = trim(substr($line, $p + 1));
        $hs[$k][] = $v;
        if ($k === 'set-cookie' && preg_match('/^([^=]+)=([^;]*)/', $v, $c)) {
            if ($c[2] === '' || stripos($v, 'expires=Thu, 01 Jan 1970') !== false || stripos($v, 'max-age=0') !== false) unset($jar[$c[1]]);
            else $jar[$c[1]] = $c[2];
        }
    }
    return ['status' => $status, 'headers' => $hs, 'body' => (string)$out];
}

function formToken(string $html): string
{
    return preg_match('/name="form_token" value="([0-9a-f]{32})"/', $html, $m) ? $m[1] : '';
}

$base = serve($ROOT, ['VAULT_PLAYER_DATA' => $TMP . '/web-data']);
$enHeader = ['Accept-Language: en'];

// The theme comes from a cookie before the first paint: black also turns the bar of the phone black; unknown values are ignored.
$r = req("$base/index.php", 'GET', null, array_merge($enHeader, ['Cookie: app_theme=black']));
check('theme black from the cookie, with a black theme-color', strpos($r['body'], '<html lang="en" data-theme="black">') !== false
    && strpos($r['body'], '<meta name="theme-color" content="#000000">') !== false);
$r = req("$base/index.php", 'GET', null, array_merge($enHeader, ['Cookie: app_theme=pink']));
check('unknown theme in the cookie is ignored', strpos($r['body'], '<html lang="en">') !== false && strpos($r['body'], 'content="#1c3f78"') !== false);
req('reset-cookies');

$r = req("$base/index.php", 'GET', null, $enHeader);
check('first start shows set up', $r['status'] === 200 && strpos($r['body'], h(X('Create account'))) !== false, $r['status']);
check('page has a strict Content-Security-Policy', strpos(implode('', $r['headers']['content-security-policy'] ?? []), "script-src 'self'") !== false);
check('no inline script or style in the page', !preg_match('/<script>|style="|onclick=/i', $r['body']));
$tok = formToken($r['body']);

$r = req("$base/index.php?action=setup", 'POST', ['form_token' => ($tok[0] === 'f' ? 'e' : 'f') . substr($tok, 1), 'name' => 'Anna', 'pass' => 'a good long passphrase', 'pass2' => 'a good long passphrase'], $enHeader);
check('set up without the right form token is refused', $r['status'] === 200 && strpos($r['body'], h(X('The page was open too long. Please try again.'))) !== false);

$r = req("$base/index.php?action=setup", 'POST', ['form_token' => $tok, 'name' => 'Anna', 'pass' => 'a good long passphrase', 'pass2' => 'a good long passphrase'], $enHeader);
check('set up works and signs in', $r['status'] === 302, $r['status']);

$r = req("$base/index.php", 'GET', null, $enHeader);
$csrf = preg_match('/data-csrf="([0-9a-f]+)"/', $r['body'], $m) ? $m[1] : '';
check('main page after set up', $r['status'] === 200 && $csrf !== '', $r['status']);

$json = ['Content-Type: application/json', 'Accept-Language: en'];
$post = function (string $action, array $body) use ($base, $json, &$csrf) {
    return req("$base/index.php?action=$action", 'POST', json_encode($body), array_merge($json, ["X-CSRF: $csrf"]));
};
// A pairing left in data/ by "cryptbridge player web" is taken over by the first administrator page.
file_put_contents($TMP . '/web-data/pair-server.txt', $pair(['server' => 'https://other.example.org/.player', 'id' => 'ffff0000', 'name' => 'Other'] + $good));
req("$base/index.php?action=state", 'GET', null, $enHeader);
$state = json_decode(req("$base/index.php?action=state", 'GET', null, $enHeader)['body'], true);
check('pairing file: taken over and deleted', ($state['servers'][0]['name'] ?? '') === 'Other' && !is_file($TMP . '/web-data/pair-server.txt'), $state['servers'] ?? null);
$post('server_remove', ['id' => $state['servers'][0]['id'] ?? 0]);
$r = $post('server_add', ['code' => $pair($good), 'name' => '']);
check('pair a server', $r['status'] === 200, $r['body']);
$r = $post('server_add', ['code' => $pair($good), 'name' => 'Home']);
$r = req("$base/index.php?action=state", 'GET', null, $enHeader);
$state = json_decode($r['body'], true);
check('the same pairing again replaces, no second server', count($state['servers'] ?? []) === 1 && $state['servers'][0]['name'] === 'Home', $r['body']);
check('the state holds no key', strpos($r['body'], appB64e($key)) === false && strpos($r['body'], 'key') === false);
$sid = $state['servers'][0]['id'] ?? 0;
$r = req("$base/index.php", 'GET', null, $enHeader);
check('the page may reach and play from the server, nothing else', strpos(implode('', $r['headers']['content-security-policy'] ?? []), "media-src 'self' blob: https://vault.example.org;") !== false);
$r = req("$base/index.php?action=token&server=$sid&scope=a", 'GET', null, $enHeader);
$tk = json_decode($r['body'], true);
$tp = explode('.', $tk['token'] ?? '..');
check('admin token for the administrator, signed with the key', $r['status'] === 200 && $tk['url'] === 'https://vault.example.org/.player'
    && hash_equals(hash_hmac('sha256', $tp[0] . '.' . $tp[1], $key, true), appB64d($tp[2])) && json_decode(appB64d($tp[1]), true)['s'] === 'a', $r['body']);
$r = req("$base/index.php?action=token&server=$sid&scope=r&for=download&file=" . rawurlencode('/Films/a.mkv'), 'GET', null, $enHeader);
$claims = json_decode(appB64d(explode('.', json_decode($r['body'], true)['token'] ?? '..')[1]), true);
check('download token of an administrator: this one file only', $r['status'] === 200 && ($claims['f'] ?? '') === '/Films/a.mkv' && !isset($claims['p']), $r['body']);
$r = req("$base/index.php?action=token&server=$sid&scope=r&for=link&file=" . rawurlencode('/Films/a.mkv'), 'GET', null, $enHeader);
$claims = json_decode(appB64d(explode('.', json_decode($r['body'], true)['token'] ?? '..')[1]), true);
check('link token: one file, 30 minutes', $r['status'] === 200 && ($claims['f'] ?? '') === '/Films/a.mkv'
    && json_decode($r['body'], true)['exp'] - time() <= APP_TOKEN_LINK_SECONDS && json_decode($r['body'], true)['exp'] - time() > APP_TOKEN_LINK_SECONDS - 60, $r['body']);
check('link token without a file: refused', req("$base/index.php?action=token&server=$sid&scope=r&for=link", 'GET', null, $enHeader)['status'] === 400);
check('token for something unknown: refused', req("$base/index.php?action=token&server=$sid&scope=r&for=all&file=%2Fx", 'GET', null, $enHeader)['status'] === 400);
$r = $post('progress_save', ['server' => $sid, 'path' => '/Films/a.mkv', 'pos' => 600.5, 'dur' => 5400]);
$r = $post('progress_save', ['server' => $sid, 'path' => '/Films/a.mkv', 'pos' => 700, 'dur' => 5400]);
$state = json_decode(req("$base/index.php?action=state", 'GET', null, $enHeader)['body'], true);
check('progress: kept once, the newest place', count($state['progress']) === 1 && $state['progress'][0]['pos'] == 700, $state['progress'] ?? null);
$r = $post('progress_save', ['server' => $sid, 'path' => '/../etc/passwd', 'pos' => 1, 'dur' => 2]);
check('progress: a path with .. is refused', $r['status'] === 400, $r['body']);

$r = $post('user_add', ['name' => 'Ben', 'pass' => 'another long passphrase', 'admin' => false]);
check('administrator adds a plain user', $r['status'] === 200, $r['body']);
$ben = (int)(json_decode($r['body'], true)['id'] ?? 0);
$r = $post('user_add', ['name' => 'Cleo', 'pass' => 'a third long passphrase', 'admin' => false]);
$r = req("$base/index.php?action=access&user=$ben", 'GET', null, $enHeader);
check('a new account sees nothing', ($a = json_decode($r['body'], true)) && $a['access'][0]['paths'] === [], $r['body']);
$r = $post('access_set', ['user' => $ben, 'server' => $sid, 'paths' => ['/Films/Kids/', '/Films/a.mkv', '/Films/Kids']]);
check('access: given folders and files, cleaned and once', $r['status'] === 200 && json_decode($r['body'], true)['paths'] === ['/Films/Kids', '/Films/a.mkv'], $r['body']);
foreach (['..' => '/Films/../x', 'hidden' => '/Films/.trash/x', 'not a list' => 'x'] as $what => $bad) {
    $r = $post('access_set', ['user' => $ben, 'server' => $sid, 'paths' => $what === 'not a list' ? $bad : [$bad]]);
    check("access: refused, $what", $r['status'] === 400, $r['body']);
}
$r = $post('access_set', ['user' => $ben, 'server' => $sid, 'paths' => array_map(function ($i) { return "/Films/f$i"; }, range(0, 1000))]);
check('access: too many paths refused', $r['status'] === 400, $r['body']);
$r = $post('access_moved', ['server' => $sid, 'from' => '/Films/Kids', 'to' => '/Films/Children']);
$a = json_decode(req("$base/index.php?action=access&user=$ben", 'GET', null, $enHeader)['body'], true);
check('access goes along when a folder is renamed', $r['status'] === 200 && $a['access'][0]['paths'] === ['/Films/Children', '/Films/a.mkv'], $a);
$post('access_moved', ['server' => $sid, 'from' => '/Films/Kid', 'to' => '/Films/X']);
$a = json_decode(req("$base/index.php?action=access&user=$ben", 'GET', null, $enHeader)['body'], true);
check('access: a similar name is not moved along', $a['access'][0]['paths'] === ['/Films/Children', '/Films/a.mkv'], $a);
$r = $post('user_add', ['name' => 'ben', 'pass' => 'another long passphrase', 'admin' => false]);
check('a second account of the same name is refused', $r['status'] === 409, $r['body']);
$users = json_decode(req("$base/index.php?action=users", 'GET', null, $enHeader)['body'], true)['users'] ?? [];
$anna = $users[0]['name'] === 'Anna' ? $users[0] : $users[1];
$r = $post('user_update', ['id' => $anna['id'], 'admin' => false]);
check('the last administrator stays one', $r['status'] === 400, $r['body']);
$r = $post('user_delete', ['id' => $anna['id']]);
check('nobody deletes their own account', $r['status'] === 400, $r['body']);

$r = $post('note_add', ['text' => 'x']);
$e = json_decode($r['body'], true);
check('unknown action: 404', $r['status'] === 404, $r['body']);
$r = req("$base/index.php?action=server_add", 'POST', json_encode(['code' => 'x']), array_merge($json, ['X-CSRF: wrong']));
$e = json_decode($r['body'], true);
check('wrong token: 403 with message and hint', $r['status'] === 403 && !empty($e['error']) && !empty($e['hint']), $r['body']);
$r = $post('server_add', ['code' => ['x']]);
check('an array instead of text is refused', $r['status'] === 400, $r['body']);
$r = req("$base/index.php?action=state", 'POST', '{}', array_merge($json, ["X-CSRF: $csrf"]));
check('reading action by POST is refused', $r['status'] === 405);

// A plain user: watches what was given, gets no admin token, cannot add servers or accounts.
$r = $post('logout', []);
req('reset-cookies');
$r = req("$base/index.php", 'GET', null, $enHeader);
$r = req("$base/index.php?action=login", 'POST', ['form_token' => formToken($r['body']), 'name' => 'Ben', 'pass' => 'another long passphrase'], $enHeader);
$r = req("$base/index.php", 'GET', null, $enHeader);
$csrf = preg_match('/data-csrf="([0-9a-f]+)"/', $r['body'], $m) ? $m[1] : '';
check('plain user signs in', $csrf !== '');
$r = req("$base/index.php?action=token&server=$sid&scope=r", 'GET', null, $enHeader);
$claims = json_decode(appB64d(explode('.', json_decode($r['body'], true)['token'] ?? '..')[1]), true);
check('plain user: read token with what was given', $r['status'] === 200 && $claims['s'] === 'r' && $claims['p'] === ['/Films/Children', '/Films/a.mkv'], $r['body']);
check('plain user: the folder list is short-lived', json_decode($r['body'], true)['exp'] - time() <= APP_TOKEN_GIVEN_SECONDS);
foreach (['/Films/a.mkv' => 200, '/Films/a.de.srt' => 200, '/Films/Children/x.mkv' => 200, '/Films/Children/Sub/x.mkv' => 403, '/Films/b.mkv' => 403, '/Backup/x' => 403] as $file => $want) {
    $r = req("$base/index.php?action=token&server=$sid&scope=r&file=" . rawurlencode($file), 'GET', null, $enHeader);
    $ok = $r['status'] === $want;
    if ($ok && $want === 200) $ok = json_decode(appB64d(explode('.', json_decode($r['body'], true)['token'])[1]), true)['f'] === $file;
    check("plain user: file token for $file: $want", $ok, $r['body']);
}
$post('progress_save', ['server' => $sid, 'path' => '/Films/a.mkv', 'pos' => 100, 'dur' => 5400]);
$post('progress_save', ['server' => $sid, 'path' => '/Films/b.mkv', 'pos' => 100, 'dur' => 5400]);
$state = json_decode(req("$base/index.php?action=state", 'GET', null, $enHeader)['body'], true);
check('plain user: sees the server, continue only with what is given', count($state['servers']) === 1 && array_column($state['progress'], 'path') === ['/Films/a.mkv'], $state);
$post('progress_forget', ['server' => $sid, 'path' => '/Films/a.mkv']);
$post('progress_forget', ['server' => $sid, 'path' => '/Films/b.mkv']);
$r = req("$base/index.php?action=token&server=$sid&scope=a", 'GET', null, $enHeader);
check('plain user: no admin token', $r['status'] === 403, $r['body']);
check('plain user: no new server', $post('server_add', ['code' => $pair($good)])['status'] === 403);
check('plain user: no accounts', req("$base/index.php?action=users", 'GET', null, $enHeader)['status'] === 403);
$state = json_decode(req("$base/index.php?action=state", 'GET', null, $enHeader)['body'], true);
check('plain user: progress of others stays theirs', $state['progress'] === [], $state['progress'] ?? null);
$r = req("$base/index.php?action=asset&f=../index.php", 'GET');
check('assets only from the list', $r['status'] === 404);
$r = req("$base/index.php?action=asset&f=app.css", 'GET');
check('asset is served as CSS', $r['status'] === 200 && strpos(implode('', $r['headers']['content-type'] ?? []), 'text/css') === 0);
foreach (['icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'] as $png) {
    $r = req("$base/index.php?action=asset&f=$png", 'GET');
    check("$png is served as a PNG", $r['status'] === 200 && strpos(implode('', $r['headers']['content-type'] ?? []), 'image/png') === 0 && substr($r['body'], 1, 3) === 'PNG');
}
$r = req("$base/index.php", 'GET');
check('pages fit the screen and do not zoom (a quick second tap in the player stays a tap)',
    strpos($r['body'], 'maximum-scale=1, user-scalable=no') !== false && strpos($r['body'], 'width=device-width') !== false);
$r = req("$base/index.php?action=manifest", 'GET');
$m = json_decode($r['body'], true);
check('app manifest without sign in, relative addresses, icons for any and maskable',
    $r['status'] === 200 && strpos(implode('', $r['headers']['content-type'] ?? []), 'application/manifest+json') === 0
    && ($m['start_url'] ?? '') === './' && ($m['scope'] ?? '') === './' && ($m['display'] ?? '') === 'standalone'
    && count($m['icons'] ?? []) === 3 && strpos($m['icons'][0]['src'], '?action=asset&f=icon-192.png') === 0, $m);
$r = req("$base/index.php?action=sw", 'GET');
check('service worker: JavaScript that only answers page loads when the network fails',
    $r['status'] === 200 && strpos(implode('', $r['headers']['content-type'] ?? []), 'text/javascript') === 0
    && strpos($r['body'], 'r.mode !== "navigate"') !== false && strpos($r['body'], '<script') === false
    && strpos(implode('', $r['headers']['content-security-policy'] ?? []), "connect-src 'self'") !== false);
foreach (['app.js', 'viewer.js', 'settings.js', 'browse.js', 'fetch.js', 'search.js'] as $js) {
    $r = req("$base/index.php?action=asset&f=$js", 'GET');
    check("$js is served as JavaScript", $r['status'] === 200 && strpos(implode('', $r['headers']['content-type'] ?? []), 'text/javascript') === 0);
}

check('plain user: may not give itself folders', $post('access_set', ['user' => $ben, 'server' => $sid, 'paths' => ['/Backup']])['status'] === 403);
$r = req("$base/index.php?action=logout", 'POST', '{}', array_merge($json, ["X-CSRF: $csrf"]));
check('sign out', $r['status'] === 200);

$r = req("$base/index.php?action=state", 'GET', null, $enHeader);
check('after sign out: 401', $r['status'] === 401);

// An account that was given nothing sees no server and gets no token.
req('reset-cookies');
$r = req("$base/index.php", 'GET', null, $enHeader);
req("$base/index.php?action=login", 'POST', ['form_token' => formToken($r['body']), 'name' => 'Cleo', 'pass' => 'a third long passphrase'], $enHeader);
$state = json_decode(req("$base/index.php?action=state", 'GET', null, $enHeader)['body'], true);
check('nothing given: no server', ($state['servers'] ?? null) === [], $state);
check('nothing given: no token', req("$base/index.php?action=token&server=$sid&scope=r", 'GET', null, $enHeader)['status'] === 403);

req('reset-cookies');
$r = req("$base/index.php", 'GET', null, $enHeader);
$tok = formToken($r['body']);
check('sign in page after set up', strpos($r['body'], h(X('Sign in'))) !== false && $tok !== '');
$r = req("$base/index.php?action=login", 'POST', ['form_token' => $tok, 'name' => 'Anna', 'pass' => 'wrong'], $enHeader);
check('wrong password: message', strpos($r['body'], h(X('Wrong name or password.'))) !== false);
$r = req("$base/index.php?action=login", 'POST', ['form_token' => $tok, 'name' => 'anna', 'pass' => 'wrong'], $enHeader);
$r = req("$base/index.php?action=login", 'POST', ['form_token' => $tok, 'name' => 'anna', 'pass' => 'wrong again'], $enHeader);
$r = req("$base/index.php?action=login", 'POST', ['form_token' => $tok, 'name' => 'Anna', 'pass' => 'a good long passphrase'], $enHeader);
check('brake: after failures even the right password waits', strpos($r['body'], h(XS('Too many failed tries. Please try again in %d seconds.'))) !== false, substr($r['body'], 0, 200));

if (count($LANGS) > 1 && in_array('de', $LANGS, true)) {
    $r = req("$base/index.php", 'GET', null, ['Accept-Language: de-DE,de;q=0.9']);
    check('German browser gets German', strpos($r['body'], 'lang="de"') !== false);
}

$log = (string)@file_get_contents($TMP . '/web-data/logs/app.log');
check('the log has events', strpos($log, 'sign in failed') !== false);
check('no password in the log', strpos($log, 'passphrase') === false && strpos($log, 'wrong') === false);

/* ======================= part 3: release and installer ======================= */

$work = $TMP . '/build';
mkdir($work);
foreach (['index.php', 'LICENSE', 'README.md', 'tools/build-release.php', 'tools/installer-template.php'] as $f) {
    if (!is_file("$ROOT/$f")) continue;
    @mkdir(dirname("$work/$f"), 0755, true);
    copy("$ROOT/$f", "$work/$f");
}
foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator("$ROOT/app", FilesystemIterator::SKIP_DOTS)) as $f) {
    $rel = substr($f->getPathname(), strlen($ROOT) + 1);
    @mkdir(dirname("$work/$rel"), 0755, true);
    copy($f->getPathname(), "$work/$rel");
}
if (!is_file("$work/LICENSE")) file_put_contents("$work/LICENSE", 'license text'); // the template inside the kit has none yet
exec(escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg("$work/tools/build-release.php") . ' 9.8.7 2>&1', $o, $code);
check('build-release.php builds', $code === 0 && is_file("$work/dist/vault-player-install.php") && (is_file("$work/dist/vault-player.zip") || !class_exists('ZipArchive')), implode("\n", $o));
exec(escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg("$work/tools/build-release.php") . ' 1.0 2>&1', $o2, $code2);
check('build-release.php refuses a bad version', $code2 !== 0);

$site = $TMP . '/site';
mkdir($site);
copy("$work/dist/vault-player-install.php", "$site/vault-player-install.php");
$siteBase = serve($site, ['VAULT_PLAYER_DATA' => $site . '/data']);
req('reset-cookies');
$r = req("$siteBase/vault-player-install.php", 'GET', null, $enHeader);
check('installer shows its page', $r['status'] === 200 && strpos($r['body'], 'Install now') !== false, substr($r['body'], 0, 300));
$r = req("$siteBase/vault-player-install.php", 'POST', ['go' => '1'], $enHeader);
check('installer installs and sends to index.php', $r['status'] === 302, $r['status']);
check('installer deleted itself', !is_file("$site/vault-player-install.php"));
check('installed index.php has the version', strpos((string)file_get_contents("$site/index.php"), "define('APP_VERSION', '9.8.7');") !== false);
$r = req("$siteBase/index.php", 'GET', null, $enHeader);
check('installed program starts', $r['status'] === 200 && strpos($r['body'], 'vault-player 9.8.7') !== false, $r['status']);

$bad = (string)file_get_contents("$work/dist/vault-player-install.php");
file_put_contents("$site/broken-install.php", substr($bad, 0, (int)(strlen($bad) * 0.8)));
$before = md5_file("$site/index.php");
$r = req("$siteBase/broken-install.php", 'POST', ['go' => '1'], $enHeader);
check('a cut off installer changes nothing', strpos($r['body'], 'damaged') !== false && md5_file("$site/index.php") === $before);

/* ======================= part 4: building blocks the project took ======================= */

// add-block.sh copies a block's tests here as tests/block-<name>.php. Each runs on its own.
foreach (glob(__DIR__ . '/block-*.php') ?: [] as $t) {
    exec(escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg($t) . ' 2>&1', $out, $code);
    check('building block tests ' . basename($t), $code === 0, implode("\n", array_slice($out, -5)));
    $out = [];
}

echo "\n$COUNT checks, " . ($FAILED ? "$FAILED FAILED" : 'all green') . "\n";
exit($FAILED ? 1 : 0);
