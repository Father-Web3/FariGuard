# Fari Guard for Chrome and Edge

The Chromium build of Fari Guard, for Chrome, Edge, Brave, Opera and Vivaldi (version 145 or later). It is a separate build with its own source and tests, released together with the Firefox build. The Firefox build in [`extension/`](../extension) is not changed by anything here.

Chromium extensions can't stop requests from their own code. They hand the browser a set of rules, and the browser does the blocking. So this build turns Fari Guard's filter lists and settings into those rules, and keeps the rest of Fari Guard: profiles, Fix this site, element hiding, the malware page and the popup. What it can and can't do is in the [changelog](CHANGELOG.md).

## Install

In Chrome, [add Fari Guard from the Chrome Web Store](https://chromewebstore.google.com/detail/fari-guard/dhigjpnlbjaneajhlljolphkpphgnemp). In Edge, [add it from Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/clekopgjebkpclhhkaclcjpbjgleijgf). It updates itself from there. Both stores review each version first, so a new one can reach GitHub earlier. To use it before that:

1. Download [FariGuard-chromium.zip](https://github.com/Father-Web3/FariGuard/releases/latest/download/FariGuard-chromium.zip) and unzip it.
2. Open `chrome://extensions` (in Edge, `edge://extensions`), turn on **Developer mode** and choose **Load unpacked**. Pick the unzipped folder.
3. Pin Fari Guard from the puzzle-piece menu. To protect private windows, choose **Details** and turn on **Allow in Incognito** (in Edge, **Allow in InPrivate**).

Use one ad blocker at a time.

## Layout

| Path | What it is |
| --- | --- |
| `src/` | The extension source. Shared logic started as a copy of `extension/` and now changes on its own. |
| `src/background.js` | Service worker: keeps Chrome's rules in step with settings and lists, and handles element hiding, pop-ups, the blocked count and Fix this site. |
| `src/dnr.js` | Turns filters and settings into Chrome's declarativeNetRequest rules, with priorities that follow the Firefox engine. |
| `src/scriptlets.js`, `src/page-fixes.js`, `src/fixes.js` | Read scriptlet filters and check their values, hold the functions they can name, and start them on a page. |
| `src/explain.js` | Finds the filter behind a blocked request when Fix this site asks, because Chrome doesn't say which one it used. |
| `src/causes.js` | Ranks the rows in Fix this site, the most likely cause first, and says what allowing one lets through. |
| `src/backup.js`, `src/restore.js` | Check a settings file, and show in Settings what it changes. |
| `src/report.js` | Writes the text for Report a problem. |
| `src/compat.js` | The `browser.*` API the worker and the warning page use, made from `chrome.*`. |
| `src/setup.html`, `src/setup.js`, `src/setup.css` | The page that opens once, after a new install. |
| `src/opening.js` | What the popup and Settings ask the worker when they open. |
| `build.js` | Builds `dist/unpacked/`, `dist/FariGuard-chromium.zip` and `dist/SHA256SUMS`. |
| `tests/dnr.test.js` | Unit tests for the rules and for lists added by link. |
| `tests/worker.test.js` | The service worker against a stand-in for Chrome: inherited profiles, a save failing at every step, unreadable settings, the filter behind each block. |
| `tests/shared.test.js` | The [cases both builds must decide the same way](../tests/shared/decisions.json), with the known differences. `tests/model.js` reads rules as Chrome does. |
| `tests/browser/` | Smaller tests in a real browser. `kit.py` says how to write one, and `run.py` runs them. |
| `REVIEW.md` | A guide for reviewing this build. |
| `tests/chrome.py` | Loads the package in a real Chromium and checks blocking, hiding, Fix this site, Off, the malware page, stand-ins, lists by link and the shared cases. |

## Build and test

```sh
node --test chromium/tests/*.test.js
node chromium/build.js
python3 -m venv .venv && .venv/bin/pip install playwright==1.66.1 && .venv/bin/python -m playwright install chromium
.venv/bin/python chromium/tests/chrome.py
.venv/bin/python chromium/tests/browser/run.py
```

`chrome.py` serves its made-up sites on free ports of 127.0.0.1. Branded Chrome 137 and later ignores `--load-extension`, so the test uses Playwright's Chromium, or Chrome for Testing with `FARI_CHROME=/path/to/chrome`. `chromium/tests/browser/run.py` runs the smaller tests in that folder, each in its own browser. The workflows run `chrome.py` twice: in Playwright's current Chromium, and in Chrome 145, the oldest version the manifest allows. When you raise `minimum_chrome_version`, raise `CHROME_OLDEST` in `chromium.yml` and `release.yml` too.

[Chromium checks](../.github/workflows/chromium.yml) runs all of this on every pull request.

## Release

Both builds go out together, in one GitHub release with one version. The steps are in [CONTRIBUTING.md](../CONTRIBUTING.md#release-and-signing). For this build:

1. Raise `version` in `src/manifest.json`, also when only the Firefox build changed.
2. Refresh the built-in lists: run `python3 update_lists.py` at the top of the repository, or push a branch commit with `[lists]` in its message. Both builds get the same copies.
3. Give the version a dated section in [CHANGELOG.md](CHANGELOG.md).
4. After the release, upload `FariGuard-chromium.zip` to the Chrome Web Store and to Edge Add-ons. The listing text and the answers to their privacy questions are in [STORE.md](STORE.md).
