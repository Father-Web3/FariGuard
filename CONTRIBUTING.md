# Contribute to Fari Guard

## Background tests

Group related changes and their regression tests in one push. [Firefox checks](https://github.com/Father-Web3/FariGuard/actions/workflows/check.yml) runs the standard tests, build and temporary installation once for each pull request update and for code pushes to main. Pushes to main that change only Markdown skip this workflow. To run extra checks in parallel, choose a manual suite or include one marker in the latest main commit message.

| Manual suite | Main push marker | Added checks |
| --- | --- | --- |
| quick | none | Standard checks only |
| quality | `[quality]` | Live lists, benchmarks and public page smoke tests |
| effectiveness | `[effectiveness]` | Paired live ad and tracker measurements |
| interactions | `[interactions]` | Public Firefox interaction checks |
| vimeo | `[vimeo]` | Independent Firefox comparisons for both Vimeo clips |
| video | `[video]` | Controlled pre-roll, Media Source Extensions and public video playback |
| batch | `[batch]` | Quality, effectiveness, video, interactions and the saved follow-up panel |
| full | `[full]` | Quality, effectiveness, video, interactions and the complete global panel |
| Stage 4 comparison workflow | A pushed commit message that starts with `[compare]`, on any branch. It runs once for that commit; later pushes don't repeat it. A squash merge titled that way runs again on main | FariGuard and uBlock Origin on 50 public homepages, measured by one independent observer |

The standard Firefox checks include the controlled ad, tracker, popup, redirect and legitimate-content fixture. They also exercise the local account, cart and widget checks. The existing `[global]` and `[global-recheck]` markers run their respective panels alongside standard checks. Inspect the run summary and open logs for failures. A completed global test can still have sites needing review.

## Development

Fork the repository, create a branch, make a focused change and open a pull request against main. Describe the behavior before and after, identify permissions or data flow changes and add a regression test. Contributions are under GPL-3.0. Anyone can propose changes. Maintainers review and merge them.

- extension/engine.js implements matching and link cleaning.
- extension/syntax.js evaluates bounded list conditions and ASCII patterns.
- extension/rules.js parses and indexes the supported text filter subset.
- extension/prepare.js compiles the lists in a worker for the next start (Filters.prepare and Filters.load in rules.js).
- extension/feeds.js handles fixed filter sources, lists added by link and validation.
- extension/dns.js handles bounded Firefox DNS alias lookups.
- extension/background.js connects Firefox request events, settings and per-tab state.
- extension/content.js handles page cleanup and element selection.
- extension/causes.js ranks the rows in Fix this site, the most likely cause first, and says what allowing one lets through.
- extension/popup.* and settings.* contain the interface.
- extension/lang.js and language-*.json hold its languages.

### Translations

The pages and scripts hold the English text, and that text is the key to its translation in `extension/language-<code>.json`. To correct one, edit it there and copy the file to `chromium/src/`, where it must be the same. Keep the words in braces, like `{site}`, as they are. A text with a number in it has one entry for each plural form of the language. Names of buttons inside a sentence must match the button.

To add a language, add its file to both builds and its own name to `names` in both copies of `lang.js`. `node tests/texts.js` lists every text, and `node --test tests/lang.test.js` checks that none is missing. New English text needs a translation in every language before the tests pass.

For a change to what is blocked, add a test for what must be blocked and one for what must stay, and compare both versions on the same lists, as described under [Measuring](#measuring).

Run `node --test tests/*.test.js` and `python3 build.py`. For the integration check, install Selenium 4.35.0 in a virtual environment with Firefox and geckodriver available, then run `python tests/firefox.py`. The check compares the same local page with and without the extension in a disposable browser profile.

Manually verify profile changes, exceptions, element hiding and undo, list update failure, and settings import/export. Test legitimate sign-in, payment and video flows using sample sites. Never post tokens, account details or raw browsing logs. Report security issues privately, as described in [SECURITY.md](SECURITY.md).

The Firefox and Chromium builds are separate, but both must decide the cases in tests/shared/decisions.json the same way, except for the differences listed there. When a change affects what is blocked, add a case. If the builds can't agree, list the difference and say why. `tests/shared.test.js` and `chromium/tests/shared.test.js` run the file, `tests/firefox.py` runs it in Firefox, and `chromium/tests/chrome.py` asks Chrome.

For a bundled data refresh, use the source linked in extension/NOTICE.md, preserve the file and its header, update the blob ID, version and README count, and run all tests. To refresh the built-in EasyList, EasyPrivacy and malware list, run `python3 update_lists.py`, or push a branch commit with `[lists]` in its message and the [Built-in lists](https://github.com/Father-Web3/FariGuard/actions/workflows/lists.yml) workflow commits the checked copies and their NOTICE entry to that branch. Run it by hand on main to get a `lists-refresh-<run>` branch for a pull request. Refresh them before each release. Do not fetch or execute remote scripts. No contributor needs a Mozilla signing key. Keep credentials out of the repository.

### Measuring

Compare two versions on the same computer, one right after the other, and repeat before you draw a conclusion. Times change from run to run.

- **Engine.** `BASELINE_DIR=old/extension node --expose-gc tests/benchmark.cjs extension/easylist.txt extension/easyprivacy.txt` runs the Firefox engine from an older copy of the repository and the current one on the same lists. For each it prints the filters used and skipped, the time to compile them, the time per request and a fingerprint of 1,000 decisions. Two fingerprints that differ mean that something is blocked differently.
- **Startup.** `python tests/startup.py old/FariGuard-firefox.zip dist/FariGuard-firefox.zip` times how long Firefox waits for the extension when it starts.
- **Public pages.** The [comparison](https://github.com/Father-Web3/FariGuard/actions/workflows/compare.yml) workflow, started by hand, visits 50 homepages without a blocker, with Fari Guard and with uBlock Origin, and counts the requests that reach a server. One visit per page can't settle a small difference.

## Release and signing

The Firefox and Chromium builds go out in one GitHub release. To publish it, give the version a dated section in CHANGELOG.md and in chromium/CHANGELOG.md, then merge to main with a squash title that starts with `[release]`, or run the [Release](https://github.com/Father-Web3/FariGuard/actions/workflows/release.yml) workflow by hand. It tests both builds, in Firefox, in Chromium and in the oldest supported Chrome, tags the commit `v<version>` and attaches `FariGuard-firefox.zip`, `FariGuard-chromium.zip` and one `SHA256SUMS`. The notes come from both changelogs, and what both say word for word is listed once. If one build has no changes, its section says so. It never replaces an existing tag.

Keep the Gecko ID unchanged. Give `extension/manifest.json`, `package.json` and `chromium/src/manifest.json` the same new version. Run the checks above and build on a clean checkout. From `dist/`, verify `sha256sum -c SHA256SUMS` or `shasum -a 256 -c SHA256SUMS`. Never replace a published archive with a different build.

Use the existing Fari Guard listing in the [Mozilla Developer Hub](https://addons.mozilla.org/developers/addons/). Choose **New Version**. For AMO-hosted updates use the listed channel. For independent distribution choose **On your own**, submit the reviewed ZIP, complete validation and wait for Mozilla to sign it. A submission or successful validation alone does not establish signing. Keep the source snapshot, build commands and third-party notices available for reviewers.

Download the signed XPI, test installation and restart in a fresh Firefox profile, then publish it with a separate checksum. Keep the original ZIP checksum unchanged. This project does not bundle a self-hosted update URL. Plan manual upgrades for self-distributed builds. See [Mozilla's distribution guide](https://extensionworkshop.com/documentation/publish/signing-and-distribution-overview/).
