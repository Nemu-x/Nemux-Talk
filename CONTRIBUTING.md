# Contributing

Thank you for helping. Issues, code and documentation are in English.

## Before you write code

Open an issue for anything larger than a small fix. Changes to Talk itself belong to [nextcloud/spreed](https://github.com/nextcloud/spreed).

## Rules that are not up for discussion

- Only documented or verified endpoints of Nextcloud and Talk. Name the upstream file in the pull request when you add one.
- Never touch what belongs to other apps: no changes to their pages, tables, files, routes, caches, service workers or push subscriptions. The service worker stays inside the path of Nemux Talk.
- No HTML from strings, no tracking, no requests to third parties except the push service that the browser chose.
- No real names, domains, addresses, accounts or keys. Use `example.com`, `alice` and `bob`.

`scripts/check-repository.mjs` and the isolation tests check a part of this in CI.

## Working on it

The checks run in GitHub Actions; you can run them yourself with Node 24:

```sh
npm ci
npm run lint && npm run typecheck && npm test
npm run build && npm run package:app
```

[docs/testing.md](docs/testing.md) explains how the integration and browser tests start a temporary Nextcloud.

Strings go to `apps/web/src/i18n/en.json` and every other language file. To add a language, add a file there and import it in `index.ts`.

Help from AI tools is welcome, under the [policy of Nextcloud](https://github.com/nextcloud/.github/blob/master/AI_POLICY.md): understand what you send, name the tool and the model in an `Assisted-by:` line, and never claim a test that nobody did. Only people sign off.

Commits are small, with a subject line in the imperative. By contributing you agree that your work is published under AGPL-3.0-or-later.
