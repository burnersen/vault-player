<?php
/*
 * vault-player (https://github.com/burnersen/vault-player)
 * Copyright (C) 2026 burnersen
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Checks the texts of the user interface: every appT('...') in PHP and
 * T("...") in JavaScript has a translation in every table app/lang/<code>.php,
 * and no table keeps texts nobody uses any more (09, D12).
 *
 *   php tools/check-strings.php          report, exit code 1 when one is missing
 *   php tools/check-strings.php --list   all texts, for a new table
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
define('APP_VERSION', 'tools'); // lets the tables load, they end on "defined(...) || exit"

$root = dirname(__DIR__);
$found = [];
$files = [new SplFileInfo($root . '/index.php')];
foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root . '/app', FilesystemIterator::SKIP_DOTS)) as $f) $files[] = $f;
foreach ($files as $f) {
    $name = $f->getFilename();
    if (!$f->isFile() || strpos($f->getPathname(), DIRECTORY_SEPARATOR . 'lang' . DIRECTORY_SEPARATOR) !== false) continue;
    $src = (string)file_get_contents($f->getPathname());
    if (substr($name, -4) === '.php' && preg_match_all("~\\bappT(?:For)?\\(\\s*'((?:[^'\\\\]|\\\\.)*)'~", $src, $m)) {
        foreach ($m[1] as $s) $found[stripcslashes($s)] = true;
    }
    if (substr($name, -3) === '.js' && preg_match_all('~(?<![A-Za-z0-9_$.])T\(\s*"((?:[^"\\\\]|\\\\.)*)"~', $src, $m)) {
        foreach ($m[1] as $s) $found[stripcslashes($s)] = true;
    }
}
ksort($found);
if (in_array('--list', $argv, true)) {
    foreach (array_keys($found) as $s) echo var_export($s, true), " => '',\n";
    exit(0);
}

$bad = 0;
foreach (glob($root . '/app/lang/*.php') ?: [] as $file) {
    $table = require $file;
    $code = basename($file, '.php');
    if (!is_array($table)) {
        echo "$code: the file does not return a table\n";
        $bad = 1;
        continue;
    }
    foreach (array_keys($found) as $s) {
        if (!isset($table[$s]) || $table[$s] === '') {
            echo "MISSING ($code): $s\n";
            $bad = 1;
        }
    }
    foreach (array_keys($table) as $s) {
        if (!isset($found[$s])) {
            echo "UNUSED ($code): $s\n";
            $bad = 1;
        }
        // Placeholders must stay the same, or vsprintf breaks on the other language.
        preg_match_all('/%[sd]|\{\d+\}/', (string)$s, $a);
        preg_match_all('/%[sd]|\{\d+\}/', (string)$table[$s], $b);
        if ($a[0] !== $b[0]) {
            echo "PLACEHOLDERS ($code): $s\n";
            $bad = 1;
        }
    }
}
printf("%d texts, %s\n", count($found), $bad ? 'see above' : 'all tables complete');
exit($bad);
