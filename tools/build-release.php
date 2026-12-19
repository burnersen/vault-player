<?php
/*
 * vault-player (https://github.com/burnersen/vault-player)
 * Copyright (C) 2026 burnersen
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Builds the release files (command line only, users never need it):
 *
 *   php tools/build-release.php 1.2.3
 *
 * Writes into dist/ (07, B4, B14):
 *   vault-player-install.php   one file to upload, unpacks itself in the browser
 *   vault-player.zip           all files to unpack by hand
 *   SHA256SUMS.txt
 * The version comes from the tag and is written into the packed index.php;
 * the index.php in Git keeps "dev" (07, B1). Same names for every version,
 * so .../releases/latest/download/vault-player-install.php always works.
 */
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

function fail(string $msg): void
{
    fwrite(STDERR, "ERROR: $msg\n");
    exit(1);
}

$version = $argv[1] ?? '';
if (!preg_match('/^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?$/', $version)) {
    fail('give the version, e.g.: php tools/build-release.php 1.2.3');
}
$root = dirname(__DIR__);
$dist = $root . '/dist';
$name = 'vault-player';

// What belongs to the program: index.php, LICENSE and everything under app/.
$files = ['index.php', 'LICENSE'];
$it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root . '/app', FilesystemIterator::SKIP_DOTS));
foreach ($it as $f) {
    if ($f->isFile()) $files[] = str_replace('\\', '/', substr($f->getPathname(), strlen($root) + 1));
}
sort($files, SORT_STRING);

$content = [];
foreach ($files as $path) {
    $bin = file_get_contents($root . '/' . $path);
    if ($bin === false) fail("cannot read $path");
    $content[$path] = $bin;
}
$count = 0;
$content['index.php'] = preg_replace("~define\\('APP_VERSION', 'dev'\\);~", "define('APP_VERSION', '" . $version . "');", $content['index.php'], 1, $count);
if ($count !== 1) fail("index.php has no define('APP_VERSION', 'dev'); to fill in");

if (!is_dir($dist) && !mkdir($dist, 0755, true)) fail('cannot create dist/');
foreach (glob($dist . '/*') ?: [] as $old) unlink($old);

// 1) Installer: the template plus the packed files, one line each: path, SHA-256, Base64.
$tpl = (string)file_get_contents(__DIR__ . '/installer-template.php');
if (substr_count($tpl, '__halt_compiler();') !== 1) fail('the installer template must end with __halt_compiler(); exactly once');
$out = str_replace('@@VERSION@@', $version, rtrim($tpl)) . "\n";
foreach ($content as $path => $bin) {
    $out .= $path . "\t" . hash('sha256', $bin) . "\t" . base64_encode($bin) . "\n";
}
file_put_contents("$dist/$name-install.php", $out);

// 2) ZIP to unpack by hand, everything in one folder. The release workflow
// demands it (REQUIRE_ZIP=1); a test on a PHP without the zip extension may skip it.
$made = ["$name-install.php"];
if (!class_exists('ZipArchive')) {
    if (getenv('REQUIRE_ZIP') === '1') fail('the PHP extension zip is missing');
    fwrite(STDERR, "NOTE: no zip extension, the ZIP was left out\n");
} else {
    $zip = new ZipArchive();
    if ($zip->open("$dist/$name.zip", ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) fail('cannot create the ZIP');
    foreach ($content as $path => $bin) $zip->addFromString("$name/$path", $bin);
    foreach (['README.md', 'README.de.md', 'MANUAL.md', 'ANLEITUNG.md'] as $doc) {
        if (is_file("$root/$doc")) $zip->addFile("$root/$doc", "$name/$doc");
    }
    $zip->close();
    $made[] = "$name.zip";
}

$sums = '';
foreach ($made as $f) $sums .= hash_file('sha256', "$dist/$f") . '  ' . $f . "\n";
file_put_contents("$dist/SHA256SUMS.txt", $sums);
printf("dist/ for %s: %d files packed\n%s", $version, count($files), $sums);
