# Fari Guard for Chromium 0.4.0: review guide

The Chromium (Manifest V3) build of Fari Guard, for Chrome, Edge, Brave, Opera and Vivaldi 121+.

- Pull request: https://github.com/Father-Web3/FariGuard/pull/27 (branch `chromium`)
- Browse the code: https://github.com/Father-Web3/FariGuard/tree/chromium/chromium
- Get it locally:

```sh
git clone --branch chromium https://github.com/Father-Web3/FariGuard.git
cd FariGuard
node chromium/build.js     # Node 18+, no dependencies
```

The build writes `chromium/dist/unpacked/`. To install it, open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and pick that folder. The build is deterministic. At commit `e282081` the store package `chromium/dist/FariGuard-chromium.zip` has SHA-256 `b896db03dad0dcace966150268f26976e85f3cf8741f82afb383607097e72435`.

## Scope

The Chromium build is separate from the Firefox build. Everything is in `chromium/`, plus three new workflows. Nothing in `extension/`, `build.py`, `update_lists.py`, `tests/` or the existing workflows changes. The Chromium source began as a copy of `extension/`. To see every line that differs from the Firefox files, about 1,500 lines, most of them the new service worker, run this from the repository root:

```sh
for f in background.js blocked.html blocked.js engine.js feeds.js manifest.json popup.html popup.js rules.js settings.html settings.js stand-ins.js syntax.js; do
  git diff --no-index extension/$f chromium/src/$f
done
```

| File in `chromium/src/` | Compared with Firefox |
| --- | --- |
| `background.js` | Rewritten as a service worker (about 700 lines). Start here. |
| `dnr.js` | New. Turns filters and settings into declarativeNetRequest rules. |
| `compat.js` | New. `browser.*` from `chrome.*`, including promise replies from `runtime.onMessage`. |
| `feeds.js` | +93 −22. Lists added by link, a compiler hook, a few exports. |
| `settings.html`, `settings.js` | Add a list by link, the rule-budget line, Chrome wording. DNS-alias and redirect switches removed. |
| `rules.js` | +6 −2. An `onRule` callback in `compile`, and `substitutes` exported. |
| `stand-ins.js` | +11 −1. `source(key)` writes each stand-in as a file. |
| `engine.js`, `syntax.js`, `popup.*`, `blocked.*` | One- or two-line changes: an export, `env_chromium`, wording, the shim script tag, how the warning page reads the address. |
| `manifest.json` | Manifest V3. |
| `content.js`, `cosmetics.js`, `layout.js`, `style.css`, lists | Identical to Firefox. `dns.js` isn't included. |

## How blocking works

Chromium extensions can't cancel requests from JavaScript. Chrome blocks from rules in three layers:

1. **Packaged rule sets** (`build.js` → `rules/*.json`), about 13,000 rules on by default: `core` (Fari Guard's built-in ad domains, ad-path regex, 6 stand-in redirects), `easylist` 3,711, `easyprivacy` 9,271, `georgian` 13, `hagezi` (one rule, 91,545 domains), `malware` (one rule, 2,309 hosts). `easylist-documents` and `easyprivacy-documents` hold `$document` rules and are off unless page-visit blocking is on.
2. **Dynamic rules**, written by `sync()` in `background.js`. Slot 0 holds the rules made from settings (`Dnr.settings`). Every list that runs as dynamic rules gets its own slot of 100,000 IDs: My filters, optional lists, lists added by link, and newer downloads of EasyList, EasyPrivacy, HaGeZi and the malware list. A newer download replaces its packaged set, and new rules go in before the old set turns off. The budget is 28,500 rules (Chrome allows 30,000; 1,500 stay free), 5,000 redirects and 1,000 regexes.
3. **Session rules** for one tab: Fix this site trials and Continue anyway on the malware page.

Priorities in `dnr.js` follow the order of decisions in Firefox's `engine.js`. At equal priority Chrome ranks allow above block above redirect.

| Band | Priority | Action |
| --- | --- | --- |
| Fix this site trial (one tab) | 9000 | allow |
| Off on a site or domain | 8000 | allowAllRequests on the page |
| Saved site exception | 7000 | allow or block |
| Allow list / Block list | 6000 / 5900 | allow / block |
| Continue anyway (one tab) | 5001 | allow |
| Malware | 5000 | block, or redirect to the warning page |
| Local stand-in scripts | 4500 | redirect |
| Strict, Maximum, Streaming, Custom, external fonts | 4000 | block third party |
| Filter lists | 1000–1007 | block, substitute, allow, $important |
| Link cleaning | 100 / 101 | redirect / allow signed links |

The service worker handles what rules can't: element hiding (`scripting.insertCSS`, user origin), closing pop-ups (`webNavigation`), the blocked count and the Fix this site list (`webRequest.onErrorOccurred` with `ERR_BLOCKED_BY_CLIENT`, read only). Per-tab state goes to `storage.session`, so it survives Chrome stopping the worker. On wake the worker compiles only the element-hiding and `$popup` lines, about 120 ms instead of 440 ms, because network rules already live in Chrome.

## Where to look hardest

1. **`sync()` in `background.js`.** Slot bookkeeping, the budget check, falling back to packaged EasyList or EasyPrivacy when downloads don't fit, the rollback in `changeLists` and `refreshLists` when Chrome refuses, and the order of the rule-set switch-over.
2. **Rule conversion in `dnr.js` (`fromFilter`).** urlFilter is the filter's own pattern, with `||*` and `|*` trimmed. Plain `||domain^` filters merge into one rule per option set. Skipped: `.*` entity domains, glob hosts, pop-up-only filters (the worker handles those). `$all` becomes one subresource rule plus one page rule.
3. **Lists added by link (`feeds.js`: `linkAddress`, `readLink`, `edit` → `addLink`).** HTTPS only, no credentials in the URL, the address after any redirects must still be HTTPS, 8 MB cap, up to 10 lists. A download must look like an Adblock-style list (`[Adblock` header or `! Title:` style lines), or be at least 90% hosts or domain lines. Those become `||domain^`. A web page or loose text is refused, because single words would otherwise become match-anywhere URL patterns. The lists are data only: scriptlets and JavaScript are never run.
4. **`compat.js`.** Listener wrapping, `this` binding, and errors returned as `{error}`.
5. **Permissions.** `declarativeNetRequest`, `storage`, `unlimitedStorage`, `alarms`, `webNavigation`, `webRequest` (observe only), `scripting`, host access to all sites. No `tabs` (host access covers `tab.url`), no `declarativeNetRequestFeedback`. Justifications are in `chromium/STORE.md`.

## Known differences from Firefox

- Chromium can't do three things the Firefox build does: CNAME uncloaking (no DNS API), Firefox's tracker classification, and stopping server redirects to blocked sites.
- `topDomains` (Chrome 145+) scopes profiles, exceptions and trials to the site in the address bar, as on Firefox. Older Chrome falls back to `initiatorDomains`, the requesting frame. The worker detects support at startup.
- A site's own profile also covers its subdomains unless they have their own, because Chrome's domain conditions include subdomains.
- HaGeZi and the built-in ad domains also block first-party requests from the same host. Firefox exempts a page's own exact host.
- Fix this site names domain-list, user-list, site-rule and profile reasons. A request blocked by an EasyList or EasyPrivacy pattern shows as "Filter list".
- Link cleaning removes a fixed list of parameters, every common `utm_` name included. Firefox matches any `utm_` parameter.
- `$badfilter` in My filters cancels rules in dynamic lists, not in the packaged rule sets.
- Continue anyway allows every request to that host in that tab. On Firefox, filters still apply to that host's own requests.

## Build and test

```sh
node --test chromium/tests/*.test.js          # 13 unit tests
node chromium/build.js                         # chromium/dist/unpacked/, ZIP, SHA256SUMS
python3 -m venv .venv && .venv/bin/pip install playwright==1.66.1
.venv/bin/python -m playwright install chromium
sudo sysctl -w net.ipv4.ip_unprivileged_port_start=0   # the test serves on 80 and 443
.venv/bin/python chromium/tests/chrome.py      # 43 checks in a real Chromium
```

`chrome.py` checks:

- blocking, with ordinary content still loading;
- element hiding, the blocked count and badge, and the Fix this site rows;
- a trial and Undo, Off, Strict;
- the malware page and Continue anyway;
- the Tag Manager stand-in with a custom data layer name;
- lists by link, including refusing a web page and an http link;
- My filters;
- refusing a list over the rule limit with nothing changed;
- a newer EasyList replacing the packaged set;
- the worker being stopped and woken.

All 43 pass in Chrome 158 and in Playwright's Chromium on GitHub Actions. The Firefox suite still passes (147 tests), and `build.py` gives the same Firefox ZIP.

To try it by hand, load `chromium/dist/unpacked/` as above. The worker's console is under **Inspect views: service worker** on the extension's card.
