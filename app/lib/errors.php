<?php
/*
 * vault-player (https://github.com/burnersen/vault-player)
 * Copyright (C) 2026 burnersen
 * SPDX-License-Identifier: AGPL-3.0-only
 *
 * Errors: one class for everything the user can react to, and one place
 * that shows the rest (03, F3, F4, F19). The page or the JSON answer gets a
 * message in everyday words plus a hint; the technical cause goes to the log.
 */
defined('APP_VERSION') || exit;

/** Something the user can react to: Msg says what happened, Hint what to do. */
class UserError extends Exception
{
    /** @var string */
    public $hint;
    /** @var int */
    public $status;

    public function __construct(string $msg, string $hint = '', int $status = 400, ?Throwable $cause = null)
    {
        parent::__construct($msg, 0, $cause);
        $this->hint = $hint;
        $this->status = $status;
    }
}

/** True while a JSON action runs: errors are answered as JSON then. */
function appWantsJson(?bool $set = null): bool
{
    static $json = false;
    if ($set !== null) $json = $set;
    return $json;
}

/**
 * Warnings and notices become exceptions, so none is lost (03, F1). Calls
 * with @ in front stay quiet on purpose: error_reporting() leaves their bit out.
 * Uncaught exceptions and fatal errors end in appFatalPage().
 */
function appCatchErrors(): void
{
    set_error_handler(function (int $no, string $msg, string $file, int $line): bool {
        if (!(error_reporting() & $no)) return false;
        throw new ErrorException($msg, 0, $no, $file, $line);
    });
    set_exception_handler(function (Throwable $e): void {
        appShowError($e);
    });
    register_shutdown_function(function (): void {
        $e = error_get_last();
        if ($e === null || !($e['type'] & (E_ERROR | E_PARSE | E_CORE_ERROR | E_COMPILE_ERROR))) return;
        appLog('error', 'fatal', ['msg' => $e['message'], 'file' => basename($e['file']), 'line' => $e['line']]);
        if (!headers_sent()) appShowError(new Exception('fatal'), false);
    });
}

/** The one place that shows an error. A UserError keeps its words, anything else is logged and gets a general text. */
function appShowError(Throwable $e, bool $log = true): void
{
    if ($e instanceof UserError) {
        $msg = $e->getMessage();
        $hint = $e->hint;
        $status = $e->status;
        if ($log && $e->getPrevious()) appLog('warn', $msg, ['cause' => appCause($e->getPrevious())]);
    } else {
        $msg = appT('Something went wrong on the server.');
        $hint = appT('Please try again. If it happens again, the log in data/logs/ says why.');
        $status = 500;
        if ($log) appLog('error', 'unexpected', ['cause' => appCause($e)]);
    }
    if (headers_sent()) exit(1);
    http_response_code($status);
    header('Cache-Control: no-store');
    if (appWantsJson() || PHP_SAPI === 'cli') {
        if (PHP_SAPI === 'cli') {
            fwrite(STDERR, $msg . ($hint !== '' ? "\n" . $hint : '') . "\n");
            exit(1);
        }
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode(['error' => $msg, 'hint' => $hint], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        exit;
    }
    header('Content-Type: text/plain; charset=utf-8');
    echo $msg, "\n", $hint, "\n";
    exit;
}

/** The technical cause for the log: class, message, file and line, never the arguments (they can hold passwords). */
function appCause(Throwable $e): string
{
    return get_class($e) . ': ' . $e->getMessage() . ' (' . basename($e->getFile()) . ':' . $e->getLine() . ')';
}
