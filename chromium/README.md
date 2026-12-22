# Fari Guard for Chrome and Edge

The Chromium build of Fari Guard, for Chrome, Edge, Brave, Opera and Vivaldi (version 145 or later). It is a separate build with its own source, version, tests and releases. The Firefox build in [`extension/`](../extension) is not changed by anything here.

Chromium extensions can't stop requests from their own code. They hand the browser a set of rules, and the browser does the blocking. So this build turns Fari Guard's filter lists and settings into those rules, and keeps the rest of Fari Guard: profiles, Fix this site, element hiding, the malware page and the popup. What it can and can't do is in the [changelog](CHANGELOG.md).

## Install

Fari Guard will be on the Chrome Web Store and Edge Add-ons once they publish it. Until then:

1. Download `FariGuard-chromium.zip` from the newest [Chromium release](https://github.com/Father-Web3/FariGuard/releases?q=chromium&expanded=true) and unzip it.
2. Open `chrome://extensions` (in Edge, `edge://extensions`), turn on **Developer mode** and choose **Load unpacked**. Pick the unzipped folder.
3. Pin Fari Guard from the puzzle-piece menu. To protect private windows, choose **Details** and turn on **Allow in Incognito** (in Edge, **Allow in InPrivate**).

Use one ad blocker at a time.

## Layout

| Path | What it is |
| --- | --- |
| `src/` | The extension source. Shared logic started as a copy of `extension/` and now changes on its own. |
| `src/background.js` | Service worker: keeps Chrome's rules in step with settings and lists, and handles element hiding, pop-ups, the blocked count and Fix this site. |
| `src/dnr.js` | Turns filters and settings into Chrome's declarativeNetRequest rules, with priorities that follow the Firefox engine. |
| `src/explain.js` | Finds the filter behind a blocked request when Fix this site asks, because Chrome doesn't say which one it used. |
| `src/causes.js` | Ranks the rows in Fix this site, the most likely cause first, and says what allowing one lets through. |
| `src/compat.js` | The `browser.*` API the pages use, made from `chrome.*`. |
| `build.js` | Builds `dist/unpacked/`, `dist/FariGuard-chromium.zip` and `dist/SHA256SUMS`. |
| `update_lists.py` | Refreshes the built-in EasyList, EasyPrivacy and malware list in `src/`. |
| `tests/dnr.test.js` | Unit tests for the rules and for lists added by link. |
| `tests/worker.test.js` | The service worker against a stand-in for Chrome: inherited profiles, a save failing at every step, unreadable settings, the filter behind each block. |
| `tests/shared.test.js` | The [cases both builds must decide the same way](../tests/shared/decisions.json), with the known differences. `tests/model.js` reads rules as Chrome does. |
| `REVIEW.md` | A guide for reviewing this build. |
| `tests/chrome.py` | Loads the package in a real Chromium and checks blocking, hiding, Fix this site, Off, the malware page, stand-ins, lists by link and the shared cases. |

## Build and test

```sh
node --test chromium/tests/*.test.js
node chromium/build.js
python3 -m venv .venv && .venv/bin/pip install playwright==1.66.1 && .venv/bin/python -m playwright install chromium
.venv/bin/python chromium/tests/chrome.py
```

`chrome.py` binds ports 80 and 443 on 127.0.0.1. On Linux, run `sudo sysctl -w net.ipv4.ip_unprivileged_port_start=0` first, or run it as root. Branded Chrome 137 and later ignores `--load-extension`, so the test uses Playwright's Chromium, or Chrome for Testing with `FARI_CHROME=/path/to/chrome`. The workflows run it twice: in Playwright's current Chromium, and in Chrome 145, the oldest version the manifest allows. When you raise `minimum_chrome_version`, raise `CHROME_OLDEST` in both Chromium workflows too.

[Chromium checks](../.github/workflows/chromium.yml) runs all of this on every pull request that touches `chromium/` or the shared cases.

## Release

1. Raise `version` in `src/manifest.json`. It is independent of the Firefox version.
2. Refresh the built-in lists: run `python3 chromium/update_lists.py`, or push a branch commit with `[lists-chromium]` in its message.
3. Give the version a dated section in [CHANGELOG.md](CHANGELOG.md).
4. Merge to main with a squash title that starts with `[release-chromium]`, or run [Chromium release](../.github/workflows/chromium-release.yml) by hand. It tests, builds, tags `chromium-v<version>` and attaches the ZIP and `SHA256SUMS`. Chromium releases are never marked latest, so the Firefox download link keeps pointing at Firefox.
5. Upload the same ZIP to the Chrome Web Store and to Edge Add-ons. The listing text and the answers to their privacy questions are in [STORE.md](STORE.md).
