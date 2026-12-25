# Contribute to Fari Guard

## Checks on GitHub

| Workflow | Runs | What it does |
| --- | --- | --- |
| [Firefox checks](https://github.com/Father-Web3/FariGuard/actions/workflows/check.yml) | On every pull request, and on pushes to main that change more than Markdown | Unit tests, the build, and the package in the current Firefox and the oldest supported one. In the current one also startup time, blocking next to legitimate content, accounts and a cart, and a video with ad breaks, all on local pages |
| [Chromium checks](https://github.com/Father-Web3/FariGuard/actions/workflows/chromium.yml) | On every pull request, and on pushes to main that change that build | Unit tests, the build, and the package in the current Chromium and the oldest supported Chrome |
| [Firefox for Android](https://github.com/Father-Web3/FariGuard/actions/workflows/android.yml) | By hand, or for a branch push with `[android]` in the commit message | Installs the package in Firefox for Android on an emulator and checks that it blocks, the setup page and the language in Settings |
| [Comparison with uBlock Origin](https://github.com/Father-Web3/FariGuard/actions/workflows/compare.yml) | By hand | Counts what reaches a server on 50 public homepages |
| [Release](https://github.com/Father-Web3/FariGuard/actions/workflows/release.yml) | By hand, or for a commit on main whose title starts with `[release]` | See [Release and signing](#release-and-signing) |

Read the log as well as the result. Put a related change and its test in one push.

## Development

Fork the repository, create a branch, make a focused change and open a pull request against main. Describe the behavior before and after, identify permissions or data flow changes and add a regression test. Contributions are under GPL-3.0. Anyone can propose changes. Maintainers review and merge them.

- extension/engine.js implements matching and link cleaning.
- extension/syntax.js evaluates bounded list conditions and ASCII patterns.
- extension/rules.js parses and indexes the supported text filter subset.
- extension/scriptlets.js reads scriptlet filters and checks their values. extension/page-fixes.js holds the functions, and extension/fixes.js starts them.
- extension/prepare.js compiles the lists in a worker for the next start (Filters.prepare and Filters.load in rules.js).
- extension/feeds.js handles fixed filter sources, lists added by link and validation.
- extension/dns.js handles bounded Firefox DNS alias lookups.
- extension/background.js connects Firefox request events, settings and per-tab state.
- extension/content.js handles page cleanup and element selection.
- extension/backup.js checks a settings file: only what Fari Guard could have saved itself gets through.
- extension/restore.js exports settings and shows what a settings file changes. Settings loads it when one of the two is used.
- extension/report.js writes the report for Report a problem and keeps the site's name out of it. The popup and Settings load it when the button is pressed.
- extension/causes.js ranks the rows in Fix this site, the most likely cause first, and says what allowing one lets through.
- extension/popup.* and settings.* contain the interface.
- In settings.js, `draw()` holds back what belongs to a closed section until someone opens it. A test that looks at such a section opens it first.
- extension/lang.js and language-*.json hold its languages.
- extension/setup.* is the page that opens once, after a new install. It shows choices and sends them with Done. `setUp()` in background.js checks and saves them.

### Translations

The pages and scripts hold the English text, and that text is the key to its translation in `extension/language-<code>.json`. To correct one, edit it there and copy the file to `chromium/src/`, where it must be the same. Keep the words in braces, like `{site}`, as they are. A text with a number in it has one entry for each plural form of the language. Names of buttons inside a sentence must match the button.

To add a language, add its file to both builds and its own name to `names` in both copies of `lang.js`. `node tests/texts.js` lists every text, and `node --test tests/lang.test.js` checks that none is missing. New English text needs a translation in every language before the tests pass.

For a change to what is blocked, add a test for what must be blocked and one for what must stay, and compare both versions on the same lists, as described under [Measuring](#measuring).

Run `node --test tests/*.test.js` and `python3 build.py`. For the integration check, install Selenium 4.35.0 in a virtual environment with Firefox and geckodriver available, then run `python tests/firefox.py`. The check compares the same local page with and without the extension in a disposable browser profile. `python tests/browser/run.py` runs the smaller tests in `tests/browser/`, each in its own Firefox. `tests/browser/kit.py` says how to write one. The [Chrome and Edge build](chromium/README.md) has the same under `chromium/tests/`.

Manually verify profile changes, exceptions, element hiding and undo, list update failure, and settings import/export. Test legitimate sign-in, payment and video flows using sample sites. Never post tokens, account details or raw browsing logs. Report security issues privately, as described in [SECURITY.md](SECURITY.md).

The Firefox and Chromium builds are separate, but both must decide the cases in tests/shared/decisions.json the same way, except for the differences listed there. When a change affects what is blocked, add a case. If the builds can't agree, list the difference and say why. `tests/shared.test.js` and `chromium/tests/shared.test.js` run the file, `tests/firefox.py` runs it in Firefox, and `chromium/tests/chrome.py` asks Chrome.

Both builds hold the same copies of the built-in lists. To refresh EasyList, EasyPrivacy, Fari List and the malware list, run `python3 update_lists.py`. It downloads each list once, checks it and its date, and writes the same copy and NOTICE entry to `extension/` and `chromium/src/`. Or push a branch commit with `[lists]` in its message, and the [Built-in lists](https://github.com/Father-Web3/FariGuard/actions/workflows/lists.yml) workflow does it and commits the result to that branch. Run by hand on main, it makes a `lists-refresh-<run>` branch for a pull request. Refresh the lists before each release. HaGeZi's list (`light.txt`) and the Public Suffix List are refreshed by hand: take the file from the source linked in NOTICE.md, keep it and its header as they are, update the version and blob ID in both NOTICE.md files, and run all tests. Do not fetch or execute remote scripts. No contributor needs a Mozilla signing key. Keep credentials out of the repository.

### Measuring

Compare two versions on the same computer, one right after the other, and repeat before you draw a conclusion. Times change from run to run.

- **Engine.** `BASELINE_DIR=old/extension node --expose-gc tests/benchmark.cjs extension/easylist.txt extension/easyprivacy.txt` runs the Firefox engine from an older copy of the repository and the current one on the same lists. For each it prints the filters used and skipped, the time to compile them, the time per request and a fingerprint of 1,000 decisions. Two fingerprints that differ mean that something is blocked differently.
- **Startup.** `python tests/startup.py old/FariGuard-firefox.zip dist/FariGuard-firefox.zip` times how long Firefox waits for the extension when it starts.
- **Public pages.** The [comparison](https://github.com/Father-Web3/FariGuard/actions/workflows/compare.yml) workflow, started by hand, visits 50 homepages without a blocker, with Fari Guard and with uBlock Origin, and counts the requests that reach a server. One visit per page can't settle a small difference.

## Release and signing

The Firefox and Chromium builds go out in one GitHub release. To publish it, give the version a dated section in CHANGELOG.md and in chromium/CHANGELOG.md, then merge to main with a squash title that starts with `[release]`, or run the [Release](https://github.com/Father-Web3/FariGuard/actions/workflows/release.yml) workflow by hand. It tests both builds, in Firefox and Chromium and in the oldest supported Firefox and Chrome, tags the commit `v<version>` and attaches `FariGuard-firefox.zip`, `FariGuard-chromium.zip` and one `SHA256SUMS`. The notes come from both changelogs, and what both say word for word is listed once. If one build has no changes, its section says so. It never replaces an existing tag.

Keep the Gecko ID unchanged. Give `extension/manifest.json`, `package.json` and `chromium/src/manifest.json` the same new version. When the popup or Settings looks different, take the pictures again: `python tests/screenshots.py`, with Selenium and Playwright installed, makes the README's and the stores'. Run the checks above and build on a clean checkout. From `dist/`, verify `sha256sum -c SHA256SUMS` or `shasum -a 256 -c SHA256SUMS`. Never replace a published archive with a different build.

Use the existing Fari Guard listing in the [Mozilla Developer Hub](https://addons.mozilla.org/developers/addons/). Choose **New Version**. For AMO-hosted updates use the listed channel. For independent distribution choose **On your own**, submit the reviewed ZIP, complete validation and wait for Mozilla to sign it. A submission or successful validation alone does not establish signing. Keep the source snapshot, build commands and third-party notices available for reviewers.

Download the signed XPI, test installation and restart in a fresh Firefox profile, then publish it with a separate checksum. Keep the original ZIP checksum unchanged. This project does not bundle a self-hosted update URL. Plan manual upgrades for self-distributed builds. See [Mozilla's distribution guide](https://extensionworkshop.com/documentation/publish/signing-and-distribution-overview/).
