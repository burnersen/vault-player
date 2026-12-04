# Instructions for AI in this project

Applies to every AI working here (`AGENTS.md` points here). This file is public: only write what anyone may read. Private notes go to `_notes/` (not committed).

## Basis

- This project follows the **dev-starterkit** (`burnersen/dev-starterkit`, private). Kit version when created: **3.3**, template `php-web`. Before larger work, fetch the kit, read `00-INDEX.md` and only the guides the task needs (`02` section 7 for PHP, `03` to `09`, `13` for the look). If the kit is newer than the version above, say in one sentence what changed according to the newest entries at the end of `CHANGELOG.md`.
- **Language**: everything written into this repo is English (code, comments, commits, `README.md`, docs, release notes). `README.de.md` is the German README, it comes second (`09`, D13). The chat with the user is German, casual, without dashes. The language of the user interface is in the profile below; new texts go through `appT()` / `T()` and get their German line in `app/lang/de.php` (`09`, D12).
- First say how you understood the task, wait for an okay on anything larger.
- Commands the user runs: one complete block to copy, with a backup first and the command to undo (`01-workflow.md`).

## Profile

| | |
|---|---|
| Purpose | Web player for the vaults of a CryptBridge Linux server: watch in any browser (also iPhone), accounts for watching and for managing files, lossless cut and MKV to MP4 on the server |
| Visibility | public |
| Language of code, comments, commits, docs | English |
| Language of the user interface | German and English (switchable) |
| Platforms | web space with PHP 7.4 or newer and pdo_sqlite (Apache; nginx with its own deny rules) |
| License | AGPL-3.0-only |

## Commands

```
find . -name '*.php' -not -path './.git/*' -exec php -l {} \; | grep -v 'No syntax errors'   # must stay empty
php tests/run.php                   # all tests, starts the program with php -S on 127.0.0.1
php tools/check-strings.php         # every text has its translation
node --check app/assets/app.js
php tools/build-release.php 1.2.3   # dist/ (the release workflow does this)
```

Release: write `.github/release-notes/1.2.3.md`, then push the tag `v1.2.3` or start "Release > Run workflow" (`07-build-and-release.md`).

## Structure

See the head comment of `index.php`. The rules that hold the program together:

- `index.php` is the only entry point; `app/` and `data/` are locked (`.htaccess`, random names for every secret file). Every file in `app/` starts with `defined('APP_VERSION') || exit;`.
- Errors: throw `UserError(message, hint, status)`; `appShowError()` in `errors.php` is the one place that shows them (page, JSON or command line). Warnings become exceptions, `@` only with a comment why.
- Database: only `appQ()` with placeholders. A change of the format is a new step at the end of `appMigrations()`, never a change of an old one.
- JSON actions in `app/routes/api.php`: reading is GET, changing is POST with `X-CSRF`; every input is checked there; rows of a user are always selected with the user's id in the condition.
- Pages: no inline script or style (strict CSP), text into the DOM only with `textContent`. The look is the house style (`app.css`, the part between the house style markers stays identical to the kit, `13-user-interface.md`).
- Must run on PHP 7.4: no `match`, no `str_contains`, no `?->`, no union types, no named arguments. The CI tests 7.4 and a new PHP.

## Before every commit

Go through the checklists of `03` to `09` in the kit, at least: syntax and tests green on both PHP versions, texts complete, no secrets and private paths, `data/` not in Git, README (both) and release notes updated when something changes for users. Then `bash <kit>/tools/check-project.sh .`

## The kit learns along

If something comes up that helps other projects too (a bug that can come back, a good solution, a library with a good or bad result, a build trick, a better rule), add it to the kit right away, without asking, and tell the user afterwards in one sentence what went in. Append only, never reload whole files: `21-kit-learns.md` of the kit.
