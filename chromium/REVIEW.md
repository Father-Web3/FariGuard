# Fari Guard for Chromium 0.8.0: review guide

The Chromium (Manifest V3) build of Fari Guard, for Chrome, Edge, Brave, Opera and Vivaldi 145+.

- First pull request: https://github.com/Father-Web3/FariGuard/pull/27
- Browse the code: https://github.com/Father-Web3/FariGuard/tree/main/chromium
- What changed after the review of 0.4.1: see [its section](#changes-after-the-review-of-041). The speed work in 0.4.3 is in [its section](#speed-in-043), 0.5.0 in [its own](#changes-in-050), 0.6.0 in [its own](#changes-in-060), what 0.7.0 corrects is in [its own](#corrections-in-070), what it adds in [another](#changes-in-070), and 0.8.0 in [the last one](#changes-in-080).
- Get it locally:

```sh
git clone https://github.com/Father-Web3/FariGuard.git
cd FariGuard
node chromium/build.js     # Node 18+, no dependencies
```

The build writes `chromium/dist/unpacked/`. To install it, open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and pick that folder. The build is deterministic. It writes the SHA-256 of the store package, `chromium/dist/FariGuard-chromium.zip`, to `chromium/dist/SHA256SUMS`. At a release tag, that is the one published with the release. The source files check out with LF line endings on every system, so a Windows checkout gives the same bytes.

## Scope

The Chromium build is separate from the Firefox build. Everything is in `chromium/`, plus its workflow and what it shares with Firefox: the test cases (`tests/shared/`), the release workflow, and `update_lists.py`, which writes the same built-in lists to both builds. The Chromium source began as a copy of `extension/`. To see every line that differs from the Firefox files, most of them in the service worker, run this from the repository root:

```sh
for f in background.js blocked.html blocked.js engine.js feeds.js fixes.js manifest.json popup.html popup.js rules.js settings.html settings.js stand-ins.js style.css syntax.js; do
  git diff --no-index extension/$f chromium/src/$f
done
```

| File in `chromium/src/` | Compared with Firefox |
| --- | --- |
| `background.js` | Rewritten as a service worker. Start here. |
| `fixes.js` | Its own in each build. Starts the functions a scriptlet names: `scripting.executeScript` here, `contentScripts.register` in Firefox. |
| `dnr.js` | New. Turns filters and settings into declarativeNetRequest rules. |
| `compat.js` | New. `browser.*` from `chrome.*`, including promise replies from `runtime.onMessage`. For the worker and the warning page. |
| `opening.js` | New. The first questions of the popup and Settings. Firefox asks them in `popup.js` and `settings.js`. |
| `explain.js` | New. Finds the filter behind a blocked request, for Fix this site. |
| `feeds.js` | What the worker keeps about a list instead of its text, a few exports. |
| `settings.html`, `settings.js` | The rule-budget line, Chrome wording. DNS-alias and redirect switches removed. |
| `rules.js` | An `onRule` callback in `compile`, one index over several parts (`join`), a check of one filter alone (`fits`). |
| `stand-ins.js` | `source(key)` writes each stand-in as a file. |
| `popup.*`, `style.css` | Best matches, inherited profiles and their one style, the `opening.js` tag. |
| `engine.js`, `syntax.js`, `blocked.*` | Small changes: an export, `env_chromium`, prepared suffixes, the `compat.js` tag and how the warning page reads the address. |
| `manifest.json` | Manifest V3. |
| `backup.js`, `causes.js`, `content.js`, `cosmetics.js`, `lang.js`, `layout.js`, `page-fixes.js`, `report.js`, `restore.js`, `scriptlets.js`, `setup.js`, `setup.css`, `language-*.json`, lists | Identical to Firefox. `dns.js` isn't included. |

## How blocking works

Chromium extensions can't cancel requests from JavaScript. Chrome blocks from rules in three layers:

1. **Packaged rule sets** (`build.js` → `rules/*.json`), about 13,000 rules on by default (the build prints the exact numbers): `core` (Fari Guard's built-in ad domains, ad-path regex, 6 stand-in redirects), `easylist`, `easyprivacy`, `georgian` (Fari List), `hagezi` (one rule for all its domains), `malware` (one rule for all its hosts). `easylist-documents`, `easyprivacy-documents` and `georgian-documents` hold `$document` rules and are off unless page-visit blocking is on.
2. **Dynamic rules**, written by `sync()` in `background.js`. Slot 0 holds the rules made from settings (`Dnr.settings`). Every list that runs as dynamic rules gets its own slot of 100,000 IDs: My filters, optional lists, lists added by link, and newer downloads of EasyList, EasyPrivacy, HaGeZi and the malware list. Each list compiles on its own, with the `$badfilter` lines of the others, so no list's rules depend on which lists come before it. A newer download replaces its packaged set, and new rules go in before the old set turns off. In a full check, removals come from the rules Chrome actually holds (`getDynamicRules`), and every regular expression is checked with `isRegexSupported` before it is added. The budget is 28,500 rules (Chrome allows 30,000; 1,500 stay free), 5,000 redirects and 1,000 regexes.
3. **Session rules** for one tab: Fix this site trials and Continue anyway on the malware page. One more session rule upgrades Fari Guard's own `http://` requests to HTTPS, so a list link that redirects through plain http never sends anything in the clear.

Priorities in `dnr.js` follow the order of decisions in Firefox's `engine.js`. At equal priority Chrome ranks allow above block above redirect.

| Band | Priority | Action |
| --- | --- | --- |
| Fix this site trial (one tab, one exact host) | 9000 | allow |
| Off on a site or domain | 8000 | allowAllRequests on the page |
| Saved site exception (one exact host) | 7000 | allow or block |
| Allow list / Block list | 6000 / 5900 | allow / block |
| Continue anyway (one tab) | 5001 | allow |
| Malware | 5000 | block, or redirect to the warning page |
| Strict, Maximum, Streaming, Custom, external fonts | 4000 | block third party |
| Filter lists | 1000–1007 | block, substitute, allow, $important |
| Local stand-in scripts | 1001 | redirect: beats a plain block, loses to any `@@` exception |
| Link cleaning | 100 / 101 | redirect / allow signed links |

The service worker handles what rules can't: element hiding, on the page and in its frames (`scripting.insertCSS`, user origin), closing pop-ups (`webNavigation`, and `webRequest.onBeforeRequest` for where one that opened blank or on a page of the same site goes, read only), the blocked count and the Fix this site list (`webRequest.onErrorOccurred` with `ERR_BLOCKED_BY_CLIENT`, read only). Per-tab state goes to `storage.session`, so it survives Chrome stopping the worker. On wake the worker reads a prepared index of the element-hiding and `$popup` lines instead of compiling them, because network rules already live in Chrome. See [Speed in 0.4.3](#speed-in-043).

## Where to look hardest

1. **`sync()` in `background.js`.** Slot bookkeeping, the budget check, falling back to packaged EasyList or EasyPrivacy when downloads don't fit, reconciling with Chrome's live rules, and the order of the rule-set switch-over. `save()` and `commit()` bring back the previous settings and rules when Chrome refuses them or they can't be saved. `sync()` records what it is about to change as unknown before it touches Chrome's rules, and trusts a recorded list only while Chrome holds as many of its rules as were put in.
2. **Rule conversion in `dnr.js` (`fromFilter`).** urlFilter is the filter's own pattern, with `||*` and `|*` trimmed. Plain `||domain^` filters merge into one rule per option set. A `*` in a host goes to Chrome as it is written. Skipped: sites under any ending (`domain=name.*`), pop-up-only filters (the worker handles those). `$all` becomes one subresource rule plus one page rule.
3. **Lists added by link (`feeds.js`: `linkAddress`, `readLink`, `edit` → `addLink`).** HTTPS only, no credentials in the URL, the address after any redirects must still be HTTPS, 8 MB cap, up to 10 lists. A download must look like an Adblock-style list (`[Adblock` header or `! Title:` style lines), or be at least 90% hosts or domain lines. Those become `||domain^`. A web page or loose text is refused, because single words would otherwise become match-anywhere URL patterns. The lists are data only. Scriptlets in them are skipped, and JavaScript is never run.
4. **`compat.js`.** Listener wrapping, `this` binding, and errors returned as `{error}`.
5. **Permissions.** `declarativeNetRequest`, `storage`, `unlimitedStorage`, `alarms`, `webNavigation`, `webRequest` (observe only), `scripting`, host access to all sites. No `tabs` (host access covers `tab.url`), no `declarativeNetRequestFeedback`. Justifications are in `chromium/STORE.md`.

## Known differences from Firefox

Differences in what happens to a request are listed in [`tests/shared/decisions.json`](../tests/shared/decisions.json), each with cases that show it. Both builds run that file, and Chrome itself decides the cases in `chrome.py`. A listed difference that no longer shows fails the test, and so does one in these cases that isn't listed.

- Ads in frames from `data:` and `blob:` addresses, and in sandboxed frames without an address, are hidden here too. Firefox lets no extension into those.
- Chromium can't do three things the Firefox build does: CNAME uncloaking (no DNS API), Firefox's tracker classification, and stopping server redirects to blocked sites.
- A site's own profile also covers its subdomains unless they have their own, because Chrome's domain conditions include subdomains. `Dnr.governing()` works out the profile the same way for the toolbar, element hiding, counts and pop-ups, and the popup names the site a profile is inherited from. On the domain itself the popup doesn't offer a choice, since the profile always covers the subdomains.
- In a private window a known malware site stops at the browser's own error page. With `incognito: spanning`, Chromium doesn't show extension pages there.
- HaGeZi and the built-in ad domains also block first-party requests from the same host. Firefox exempts a page's own exact host.
- Inside a frame, `domain=` and first or third party mean the frame. On Firefox they mean the page in the address bar.
- A filter for sites under any ending (`domain=name.*`) is skipped, because Chrome has no condition for it.
- When a filter that blocks and one that asks for an empty copy (`redirect=noopjs`) both match, Chrome uses the copy. Firefox uses whichever comes first.
- A data request (`fetch` or `XMLHttpRequest`) that a filter answers with an empty copy gets it as a `data:` address. On a site whose own policy (`connect-src`) doesn't allow `data:`, it ends with an error instead. A packaged file would show the page the extension's address. In Firefox such a request always ends with an error.
- The known tag scripts are swapped for local stand-ins even when the list that blocks them is off. Firefox then lets them load.
- Fix this site shows a best match, because Chrome doesn't say which filter it used. Firefox shows the filter that decided. See [Changes in 0.5.0](#changes-in-050).
- Link cleaning removes a fixed list of parameters, every common `utm_` name included. Firefox matches any `utm_` parameter.
- `$badfilter` in My filters cancels rules in downloaded and linked lists, not in the packaged rule sets. Use an `@@` exception for those.
- Under Strict, Maximum, Streaming and Custom, a blocked tag script isn't swapped for its stand-in. Firefox swaps it. The stand-ins sit below `@@` exceptions so that a user's exception always wins.
- Scriptlets start a few milliseconds after the page. Firefox runs them before any script of the page. See [Scriptlets](#scriptlets).
- Continue anyway allows every request to that host in that tab. On Firefox, filters still apply to that host's own requests.

## Build and test

```sh
node --test chromium/tests/*.test.js          # unit tests
node chromium/build.js                         # chromium/dist/unpacked/, ZIP, SHA256SUMS
python3 -m venv .venv && .venv/bin/pip install playwright==1.66.1
.venv/bin/python -m playwright install chromium
.venv/bin/python chromium/tests/chrome.py      # checks in a real Chromium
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
- the worker being stopped and woken, also right after a filter was saved;
- text filters on a page that keeps loading;
- two Settings tabs, a save that fails, profiles inherited by subdomains, exact-host exceptions, page visits, the age notice, and the popup in a window without a website;
- the filter behind each block against the rule Chrome names, the popup with the most likely cause first, and the cases shared with Firefox.

It prints a line for each check. The Chromium workflow runs them in Playwright's current Chromium and in Chrome 145, the oldest version the manifest allows, together with the smaller tests in `chromium/tests/browser/`.

To try it by hand, load `chromium/dist/unpacked/` as above. The worker's console is under **Inspect views: service worker** on the extension's card.

## Changes after the first review

Every finding from the pre-release review was reproduced in Chrome 158 first, then fixed. Each fix has a check in `chrome.py` or `dnr.test.js`.

| # | Finding | Fix |
| --- | --- | --- |
| P0 1 | Link cleaning's regexes exceed Chrome's 2 KB limit, and every later save fails. | Cleaning uses no regular expressions. One redirect rule per scope matches any query (`urlFilter: '?'`), and Chrome leaves an address alone when none of the listed parameters is in it. Signed and sign-in links are kept by 40 plain `allow` filters (`?token=`, `&x-amz-` and so on). The suggested split into four regexes was also refused by Chrome 158 (`memoryLimitExceeded`). `save()` changes settings only after Chrome has taken the rules, and keeps the previous ones otherwise. Checks: tracking parameters removed, signed links kept, an address without tracking parameters left alone, a site with cleaning off, other settings still saving. |
| P0 2 | A site can frame `blocked.html` and use Continue anyway to unblock any domain. | `frame-ancestors 'none'` in the extension pages' CSP. `blocked.js` removes its buttons in a frame. The worker accepts `pass` only from the top frame of `blocked.html`, and only for a host on the malware list. Checks: the framed page shows no button, `pass` from any other page is refused, Continue anyway for a non-malware site is refused. |
| P1 3 | `sync()` trusts its own records over Chrome's rules. | Removals come from `getDynamicRules()`: changed slots, slot 0 when it changed, and anything not in a kept slot. Each regex is checked with `isRegexSupported` and left out if Chrome can't compile it, so one rule can't fail the whole update. The state is saved only after Chrome takes the update. |
| P1 4 | `$badfilter` in My filters doesn't reach already-compiled dynamic lists. | Each dynamic list's key includes the `$badfilter` lines of every list, and each list compiles on its own with the others' `$badfilter` lines. Check: a `$badfilter` in My filters cancels a rule in a downloaded EasyList. |
| P1 5 | A trial's session rule survives navigation. | Leaving the web ends the trial and removes its rule. On Chrome 130–144, moving to another site ended it too, until 0.5.0 dropped those versions. Check: no trial rule after `about:blank`. |
| P1 6 | One bad selector stops the whole procedural scan. | Each `querySelectorAll` in `content.js` is guarded on its own. Without `CSS` in the worker, `validSelector` checks the selector's shape: brackets and quotes must pair, and an unquoted attribute value can't hold a space. |
| P2 7 | `blocked.html`, `resources/*` and `stand-ins/*` can be fetched to detect Fari Guard. | All three use `use_dynamic_url`. The malware rule redirects to the warning page at this session's address (`chrome.runtime.dynamicId`), the worker rewrites that rule when it starts, and it recognises its own pages by either ID. A rule left with an old session's address still stops the visit, with the browser's error page. Since 0.4.1. Checks: a page can't fetch a stand-in or the warning page. |
| P2 8 | A subdomain that cleans under a domain that doesn't is ignored. | Each profile that cleans gets its own rule, minus the names below it that don't. |
| P2 9 | A domain profile and a site profile of the same name both apply. | One profile per name, and the site's own wins. |
| P2 10 | `$all` filters stop closing pop-ups after the worker wakes. | The waking worker's compile keeps `$all` lines. Check: the pop-up closes while the worker wakes. |
| P2 11 | Stand-ins override `@@` exceptions. | Stand-ins moved to priority 1001: above a plain block, below every exception. Check: an `@@…$important` in My filters loads the real script. |
| P2 12 | A blank pop-up can navigate before a waking worker records it. | The check runs after startup, behind the handler that records it. |
| P2 13 | A list link redirecting to http sends one plain-http request. | A session rule upgrades the extension's own `http://` requests to HTTPS before they leave. Pages are untouched. Check: the extension's own fetch of an http address never uses http. |
| P2 14 | EasyList and EasyPrivacy share rules in the build. | Each packaged list compiles on its own. |
| P2 15 | `\|\|mykadri.*/preroll/` is skipped. | `\|\|name.*/path` filters become a small regular expression for any top-level domain. That covers 81 rules in EasyList and EasyPrivacy as well as the Georgian one. Check: the preroll script is blocked. Later replaced: Chrome gets the filter as it is written. |
| P2 16 | Messages and small errors. | The limit message names what went over. The initial limit is 28,500. The docstring is fixed. |
| Speed | Cold wake re-reads everything. | The build writes the element-hiding and pop-up lines of the packaged lists to `cosmetic/`, and the worker reads the packaged HaGeZi list with a plain split, which the build checks against the full parser. The worker no longer injects the stylesheet twice when the page asks first. |

## Changes after the review of 0.4.1

Each finding was reproduced first: 15 of the new checks in `chrome.py` fail on the published 0.4.1 package and pass now.

| Finding | Fix | Check |
| --- | --- | --- |
| P1. Saving one setting can undo another, from an older Settings tab. | `settings` is gone. `domains` saves only the two lists, merged with the ones saved meanwhile. `rules` saves only My filters, and answers `conflict` when they changed since the page loaded. `import` saves a reviewed settings file, and only the switches it names. Open Settings pages follow changes (`{changed}` messages) and keep unsaved edits. | Two real Settings tabs in `chrome.py`; both orders in `worker.test.js`. |
| P1. The Georgian filters hide an age notice. | The four rules are gone, and a unit test refuses new ones for age, consent, security or payment notices. | `mykino.cc` page in `chrome.py`. |
| P1. The toolbar and the rules disagree on subdomains and localhost. Try and Keep reach child hosts. | `Dnr.governing()` everywhere. Rules for localhost and other one-word hosts; a bare public suffix gets no profile. Exceptions use `\|https://host^` and `\|http://host^` with `requestDomains`. | Parent, child, child override, sibling, domain and exact, localhost. |
| P1. Page visits blocked with page blocking off. | A rule with `excludedResourceTypes` always excludes `main_frame`. | A page at `/local-ad-manager/`; every packaged rule in `dnr.test.js`. |
| P1. The privacy claim is too broad for Chrome 121. | `minimum_chrome_version` is 130, where `use_dynamic_url` works. The changelog says what is protected. | The workflow runs `chrome.py` in the oldest supported Chrome. |
| P2. Unreadable storage counts as a fresh install. | Nothing is saved, scheduled, downloaded or synced until a read works. Retries at startup, on every message and by alarm. | `worker.test.js`. |
| P2. A filter that couldn't be saved stays active. | Saving is part of the rollback. | A failure at every single write, once and lasting, then a restart. |
| P2. Private windows show an error instead of the warning. | Documented in Settings and the privacy policy. The visit is still stopped. | |
| P2. Case, host wildcards and excluded entity domains. | `matchCase` reaches the rule, `\|\|ad*.example.com` becomes a small regular expression (later replaced: Chrome gets it as it is written), and a filter with an exclusion Chrome can't express is skipped. | `dnr.test.js` compares rules with addresses. |
| P2. `! Title:` changes what a host list means. | A bare host name in a linked list becomes `\|\|host^`, unless the list declares Adblock syntax. | `dnr.test.js`. |
| P2. The popup shows another window's site. | Only Android looks at other windows. | A popup window in `chrome.py`. |
| P2. Rule count and list counts go stale. Every unexplained block is called a filter list. | Counts follow each reply and drop removed lists. The reason reads "Filter list, or another extension". | `chrome.py`, `worker.test.js`. |
| Release. | `.github/publish-release.sh` tells a missing release or tag (404) from an API error, resolves annotated tags, and checks the tag before publishing, while the release is still a draft, and again after. The build checks the malware list with the extension's own reader. | |

The review's speed ideas are in 0.4.3, below.

## Speed in 0.4.3

Measured in Chromium 159 on a two-core Linux machine, 0.4.2 and 0.4.3 taking turns, from a message in Settings to its answer. Medians:

| | 0.4.2 | 0.4.3 |
| --- | --- | --- |
| Wake, fresh install | 228 ms | 39 ms |
| Wake, after a daily update | 313 ms | 37 ms |
| Add a filter, fresh install | 426 ms | 17 ms |
| Add a filter, after a daily update | 816 ms | 20 ms |
| The same with the worker asleep | 1,367 ms | 76 ms |

After one daily update the downloaded lists run as about 13,000 dynamic rules that hold 190,000 domains. Reading them back took Chrome 240 ms on every wake and every save, and rewriting them 440 ms on every save. Compiling was the smaller part.

**What changed.**

1. **A prepared index** (`Filters.prepare` and `Filters.load` in `rules.js`). The compiled element-hiding and pop-up rules as text: where each filter is looked up, and its original line, which is parsed again the first time something asks for it. The build writes one for the packaged lists (`prepared/`). The worker saves its own when lists change.
2. **A record for waking up** (`wake` in `storage.local`): the lists in use with a fingerprint of each, their `$badfilter` lines, versions and counts, and My filters. It is written in the same storage call as what it describes. List texts, HaGeZi and the malware hosts load when something needs them.
3. **My filters compile alone** and go in front of the index of the other lists (`Filters.join`). A `$badfilter` line in the old or new text takes the full path, because it reaches into other lists.
4. **Chrome's rules are read back once per browser session**, not on every wake. `settled` in `storage.session` says that Chrome and storage agree. It is removed before anything changes in either, and set when no change is under way, so a worker that was stopped in the middle is followed by a full check.
5. **Added filters work as session rules first** when downloaded lists are among the dynamic rules, and move to the dynamic rules in the background. Only when every earlier line is still there; anything else waits for Chrome.
6. **Page checks** (`matcher` in `content.js`) search the added and changed parts of a page, and the whole page when a selector looks at siblings, contents or state.

**Where to look hardest.** `changing()`, `unsettle()` and the end of `sync()`: when `settled` goes and comes back. `goAhead()`: when a session rule may stand in for a dynamic one. `recall()`, `rebuild()` and `verify()`: when the record may be used.

**How it was compared with 0.4.2.** No difference was found in:

- 514,348 requests made from every filter in the built-in lists, and the page styles of the 10,902 sites they name;
- random sequences of edits, toggles, downloads, updates, linked lists, profiles, worker stops and browser restarts, comparing Chrome's rules, page styles, closed pop-ups and Settings after each step;
- the same with the worker stopped at a random storage or browser call in the middle of a change, comparing what the next worker ends up with;
- 11,700 checks of randomly changing pages, comparing the page's HTML.

Not the same on purpose: in a linked list without an `[Adblock …]` line, `name##selector` is now a filter for that site. 0.4.2 read it as a host with a comment and blocked the site (`hostLine` in `feeds.js`). Rules that Chrome lost for some other reason come back at the next browser start instead of the next wake, and when a filter of yours is also in a built-in list, Settings counts it in both.

## Changes in 0.5.0

**Best match** (`explain.js`, `candidates()` and `explain()` in `background.js`). Chrome reports that a request was blocked, not by which rule. Asking it (`getMatchedRules`) needs another permission. So when the popup opens, the worker picks the lines of the lists in use that could match one of the blocked requests (`Explain.pick`: about 300 of 130,000), compiles only those, list by list as `slotRules` does, leaves out what `Dnr.fromFilter` can't turn into a rule, and lets `Engine.compile` decide. Domain and party options are read against the requesting frame, as Chrome does. Everything found this way says "Best match". Two things are certain and don't: a local stand-in, which Chrome reports as a redirect, and a pop-up, which the worker closes itself.

**Addresses.** The search needs the address of a request. The worker holds up to three for each row, in its own memory (`page.asked`), and never writes them to `storage.session` or `storage.local`. After Chrome stops the worker they are gone. A filter for a whole host can still be found then. For others the row says to refresh the page.

**Most likely cause** (`causes.js`). A score from the request type, the kind of list or setting, how much the filter covers, words in the host name, whether the host belongs to the site, and what was already tried. It runs in the popup only. The cases under `causes` in `tests/shared/decisions.json` say what must come first.

**Chrome 145.** Chrome 130 could report the first blocked request of a page just before the page itself, so its row was missing until a refresh. Chrome 145 didn't in the checks. `supportsTop()`, the `top` option in `Dnr.settings` and `Dnr.trial`, and the `initiatorDomains` fallback are gone. `topDomains` is always used, as 0.4.3 already did on 145 and later.

**Where to look hardest.** `possible()` in `explain.js`: it must never drop a line that could match. `record()` and `explain()`: which addresses are held and when they go. `rowsOf()` and `persist()`: what leaves the worker.

**How it was compared with 0.4.3.**

- Made from the same lists, the packaged rule sets, the prepared index and the stand-in files are byte for byte the same.
- `Dnr.settings` and `Dnr.trial` give the same rules for 20,000 random settings.
- 120,000 requests made from the filters in the built-in lists get the same decision from the picked lines as from the whole lists.
- 46,680 of them were put to Chrome with `testMatchOutcome`. Where Chrome blocks, the filter shown is in the very rule it used (two in three) or in another rule of the same rank. In 7, an exception for an address that ends in a bare `?` applies in Chrome and not in Fari Guard's own matcher. That is as before.

Speed, measured as for 0.4.3, on a slower machine. Medians:

| | 0.4.3 | 0.5.0 |
| --- | --- | --- |
| Wake, fresh install | 61 ms | 61 ms |
| Wake, after a list update | 58 ms | 59 ms |
| Add a filter, fresh install | 25 ms | 24 ms |
| Add a filter, after a list update | 180 ms | 175 ms |
| The same with the worker asleep | 69 ms | 65 ms |
| Open the popup | 2.3 ms | 2.7 ms |
| Find the filters, after the popup is open | | 162 ms |
| Load a page of 384 blocked requests | 309 ms | 313 ms |

The last row is within the noise (±6 ms). In the worker alone, a page with 40 blocked requests costs 0.08 ms more, to hold their addresses.

## Changes in 0.6.0

**Fari List** (`georgian.txt`, `feeds.js`). The Georgian filters are now an unmodified copy of [Fari List](https://github.com/Father-Web3/fari-list) and a built-in list like EasyList: its own entry in the catalog, a packaged rule set, a daily download from raw.githubusercontent.com and a slot of dynamic rules when the download is newer. The `georgian` message and the `ge` and `geDefault` settings are gone. `Feeds.upgrade()` turns a saved `ge: false` into `off.Georgian`, so the filters stay off for someone who turned them off.

- Its title holds an emoji and a Georgian name, so a download must carry "Fari List" in the title and `https://github.com/Father-Web3/fari-list` as the homepage (`titled()`).
- Its version reads `2026.12.22.3`, the third of that day. `version()` turns that into a number that can be compared, and an older copy is refused as for the others.
- It is short: a download needs 2,000 bytes and 20 usable rules, where other lists need 15,000 and 100.
- Its `$document` rules are in `georgian-documents`, off unless page-visit blocking is on.

**Scam sites.** Lines of Fari List that name a whole host, `||host^$document`, are also scam sites (`scams()` in `feeds.js`, kept in `facts`). While the list and the malware warning are on, a visit to one opens the warning page: `Dnr.settings()` adds them to the redirect rule for malware sites and blocks their resources at the same priority. Continue anyway works as for malware, and `pass` still refuses any other host. No other list can name one, because EasyList and others use `$document` for ad servers.

**Languages** (`lang.js`, `language-*.json`, the same in both builds). English text is in the pages and scripts and is the key to its translation. The choice is its own key in `storage.local`, never part of the settings. English is the default and reads no file. A page fetches one JSON file from the package. Translations only ever become `textContent` or an attribute that is read out, never HTML. Messages from the worker stay English and are translated in the page (`Lang.said`). The hide tool gets its few words from the popup. Chrome has no Georgian of its own, so `_locales` couldn't offer it.

**Where to look hardest.** `upgrade()`, `titled()`, `version()` and `scams()` in `feeds.js`, and `collect()` and `why()` in `lang.js`.

**How it was compared with 0.5.0.** EasyList's, EasyPrivacy's, HaGeZi's, the malware and the core rule sets are byte for byte the same. With the Georgian list left out, 496,600 requests made from the built-in filters get the same decision. With it, every one of the 244 decisions that differ among 993,414 requests comes from a Georgian filter. The requests captured for Fari List (`tests/shared/fari-list.json`) are decided right in the unit tests of both builds and by Chrome itself: 58 ads, trackers and scam sites blocked, where 0.5.0 blocked 32, and none of 39 films, players and pages, where 0.5.0 blocked four. Three of the 58 are pop-ups, which Chrome has no rule for. The worker closes those, so Chrome decides the other 94.

Speed: waking takes 47 ms (47 before) and adding a filter 20 ms (20). The popup is filled in about 3 ms later, 50 ms instead of 47, because it loads one more script, and 6 ms later in another language, which also loads a file. Decisions in Firefox's engine take as long as before.

## Corrections in 0.7.0

**Lists** (`feeds.js`, `background.js`). A version more than a day ahead of the clock counts as none. An older or much shorter copy is refused at first, and taken when the publisher still serves it 20 hours later (`takes()`, `doubt()`, `insists()`). `checks` keeps since when, and which packaged version a download replaced (`over`). After a failed daily check, `plan()` sets the same alarm to 1, 2 and 4 hours for the lists in `retry`.

**Warning page** (`feeds.js`, `engine.js`, `dnr.js`). Fari List and the malware list can't name a public suffix or one of a few very well-known sites. `@@||host^$document` and `@@||host^` in My filters count against both (`Engine.exceptions()`): as `excludedRequestDomains`, because no filter's allow rule can outrank these rules.

**Filters with a `*` in the host** go to Chrome as `urlFilter`, the way they are written. Most of the regular expressions they needed are gone.

**Limits** (`rules.js`, `limiter()`). Each list may hold only so many filters that cost time on every request or page. Each list is counted on its own, so it loses the same ones wherever it is compiled. If its exceptions don't all fit, its blocking filters of that kind are left out too.

**Pop-ups that open blank.** `webRequest.onBeforeRequest` (main frame, read only) sees where one goes first. `targets` in `storage.session` outlives the worker for the 2.5 seconds it matters.

**Saved data** is checked once, where it is read (`Engine.tidy()`, `Feeds.tidy()`, `soundRecord()`, `recorded()`). A damaged part falls back to its default or is made again, and isn't written over just because it was read.

**Replaced files.** `CODE` in `background.js` is the version of the running worker. Settings compares it with the manifest and offers a restart, for unpacked copies only.

**First files of a page** (`background.js`, `early`). Chrome 145 can report them under the `documentId` of the page before. What is blocked between the answer for a page and its commit goes to the new page's list (`webRequest.onResponseStarted`, main frame, read only).

**Where to look hardest.** `doubt()` and `current()` in `feeds.js`, `limiter()` and `exposed()` in `rules.js`, `sync()` in `background.js` and `review()` in `settings.js`.

**How it was compared with 0.6.0.** With the same lists in both, 4,811,700 requests made from the built-in filters differ in 5,709 decisions. Each comes from a filter with a `*` in its host, or from an address that ends in a lone `?` or `#`. Hiding rules are the same on all 8,762 sites named in the lists.

## Changes in 0.7.0

**Ads in frames** (`injectFrame()` in `background.js`). When a frame commits, the worker inserts the same kind of stylesheet as for a page, into that one document (`documentIds`). There is no content script in frames. The site in the address bar decides Off and the switch, and the frame's own site decides the filters and exceptions. `frameSite()` finds the site of a frame without an address. For a page that Chrome loads ahead of a visit, the page itself decides, not the one the tab still shows. The general styles would cost about 3 MB in each frame with the default lists and 10 MB with big ones. Chrome shares nothing between documents, also not with `files`, one call for many frames or another origin. So a frame gets the styles for its own site and the few general selectors that don't start with a class or ID. For the others `skim()` runs one fixed function there, four times in 10 seconds (`Cosmetics.names()`, in the extension's own world). It returns the classes and IDs of up to 10,000 elements, and only names that are in the lists go into a stylesheet. Selectors that no browser refuses now share rules, 500 at a time (`sheet()` in `cosmetics.js`), which makes the stylesheet less than half as long. Text and attribute filters, and items hidden by hand, stay with the page itself.

**Pop-ups that open on a page of the same site** (`follow()`, `popupGoes()` and `touched()` in `background.js`, `attend()` in `content.js`). Such a tab is followed for 5 seconds after it shows, in the same `targets` as a blank one, and closes when the page goes on to an ad site. That also counts when a server sends it there, or through another site that shows nothing. It isn't followed any more once it shows another site, or once the person clicks, types or pins it. The page says only that there was a click or a key. Which sites are ad sites is decided as before.

**Settings file** (`backup.js`, `restore.js`, `importFile()` in `background.js`). The export holds the settings of 0.6.0 at the same places, and next to them `sites`, `families`, `hidden`, `filters` (My filters), `lists` (names from the catalog), `links` (address and title) and `language`. `format` is 2. A file is data from anyone, so `Backup.read()` makes every part anew from values Fari Guard could have saved itself: exact host names, no public suffixes, known request types, only the selectors that Hide an element makes, HTTPS links. Entries that don't fit are left out and counted. A part of the wrong kind refuses the whole file. The worker checks twice, for the review and again for the save, and the page only ever writes text. Page blocking and daily checks still can't be turned on by a file. The review downloads nothing. After Save settings the missing lists download, then settings, lists, language and the worker's record go into one `storage.local.set`, once Chrome took the rules. If that fails, all of it stays as it was. A list that can't be downloaded stays off, or keeps its link, and is named.

**Hidden items** come back one by one (`show` in `background.js`).

**Earlier copies of lists** (`Feeds.keep()`, `goBack`). When a download replaces a list, the copy that was in use goes into a key of its own (`earlier:EasyList`), in the same storage call as the new list. `checks.earlier` says which there are, so neither startup nor Settings reads a text. Going back swaps the two copies and sets `undo`: while it is set, a download that equals the copy that was left is refused (`left` in `edit()` and `refresh()`, and by version for the domain and malware lists). A copy that equals the packaged one uses the packaged rule set again. If storage has no room for the earlier copy, the update is saved without it. `unlimitedStorage` was there before. The Firefox build doesn't need it: Firefox gives an extension up to a tenth of the disk, 10 GB at most.

**Report a problem** (`report.js`). `Report.make()` is a pure function: what the popup knows goes in, the text and the address of a new GitHub issue come out. `namesSite()` decides whether a host or a filter has the site's name in it: its address, any name in it other than the ending, also written with other hyphens. Those are replaced as a whole. The person's own filters and the titles of lists they added are never in it. The text sits in a code block without backticks, line breaks or text direction marks from outside, so nothing in it can address someone on GitHub. The address stays under 7,000 characters, and rows that don't fit are counted. `tabs.create` runs only on the click on Open on GitHub.

**Opening the popup and Settings.** `opening.js` is the first script of both pages. It asks the worker while the page loads its other files, and Settings drops an answer when a change is announced before it listens. The popup sends the tab's address along with `read`, so the worker doesn't ask Chrome for it again. Only Fari Guard's own pages can do that. `causes.js` loads after `popup.js`, and Fix this site is drawn when someone opens it. The search for the filters still starts when the popup opens. In Settings, `draw()` keeps the newest content of a closed section until the section opens: the filter lists, the rules in use, the saved sites and the line about private windows. `lang.js` keeps the texts of the language in use in the page's own `localStorage`, marked with the version, so the next page has them before its first frame and doesn't wait for a file. No page is painted before its scripts ran (`blocking="render"`). Before, Chrome often showed one or two frames in English first.

### Scriptlets

A filter such as `news.example##+js(set-cookie, cookie_consent, rejected)` asks for one of 21 functions. All of them are in `page-fixes.js`, in the package, and are original code.

**The store rule.** [Additional Requirements for Manifest V3](https://developer.chrome.com/docs/webstore/program-policies/mv3-requirements) lets an extension load data from outside, "but these external resources must not contain any logic". It names as violations running a fetched string, and "building an interpreter to run complex commands fetched from a remote source". It allows "a remote configuration file for [...] determining enabled features, where all logic for the functionality is contained within the extension package". Mozilla's [add-on policies](https://extensionworkshop.com/documentation/publish/add-on-policies/) say that add-ons "must be self-contained and not load remote code for execution". So a line picks one function by name and gives it a few values. Lines can't be combined, ordered or made to depend on each other, no function takes code, and no regular expression is made from a list.

**The way of a filter.** `parse()` in `rules.js` sees `+js(` and asks `Scriptlets.parse()`. That finds the function by name and hands it the values. Each function has its own reader, which gives plain data back, or `undefined` for anything it doesn't know. `Filters.scripts(site)` gives what is left for a site after exceptions. `inject()` in `background.js` passes it to `fixes.run()` when a page commits, before anything else. That calls `scripting.executeScript` with `func` from the package and the values as `args`, for that `documentId`. Cookies, storage and `remove-node-text` run in the isolated world, where the page can't reach them, and the rest in the main world. `remove-class` and `remove-attr` are the operations `content.js` had before.

**What a harmful list could do**, on any site, a bank's too:

| Function | The worst it can do |
| --- | --- |
| Cookies, storage | Save a harmless word under a name the list chooses: accept a cookie notice, change a preference. Names known to hold a sign-in or a token are refused, and a value the site saved stays when a page script could read it. A site that keeps its sign-in under a name that isn't known could get the word next to it. |
| `set-constant` | Switch a flag of the page's own scripts, or make one of their functions do nothing. That can break the page or skip a check it makes in the browser, which a server has to repeat anyway. Not the browser's own functions, and not names like `sanitize` or `csrf`. |
| `abort-*`, `remove-node-text`, timers, listeners | Stop scripts, like a request filter that blocks them. A page can break. |
| `adjust-*` | Make a timer run up to 1,000 times sooner, so that a page asks its server more often. |
| `prevent-fetch`, `no-xhr-if` | Make the page believe that reading something gave an empty answer. Not for POST, so a payment is never shown as sent when it wasn't. |
| `no-window-open-if` | Stop a sign-in window from opening. |
| `json-prune` | Leave out a part of data on the page, as a hiding filter can. |
| `remove-class`, `remove-attr` | Show or disable something. Not attributes that protect a page, such as `sandbox`, `integrity`, `nonce` or `rel`. |

None of them reads a value out, sends anything, opens an address or runs text. Lists added by link can't use them at all.

**The page.** The functions leave no global name, no attribute and no address of the extension behind. Wrapped functions are proxies, so they read as native code. The values are in a closure. The functions take what they need from the browser when they start, so a page that replaces `Array.prototype.some` or `Error.prepareStackTrace` later neither sees the values nor stops them.

**Order.** In Chrome the functions start about 4 ms after the document. In 520 test pages with Chrome 161 and 145 that was before the first script from a file in all but one, and never before an inline script in the first part of the page. Packaged scripts registered for a site would be earlier, but can't be given values.

**Loading again.** `set-cookie-reload` asks the worker, which reloads a page once for each site and tab, only when a filter for the site asks for it, and never one that came from a form.

**Speed.** A page without scriptlets costs one more look at the filters for its host. With AdGuard Base, AdGuard Cookie Notices and Fanboy's Annoyances on, pages load as fast as before, with and without scriptlets. The packaged index grows by 13 KB.

**Where to look hardest for scriptlets.** The readers in `scriptlets.js`, above all `answer`, `guarded`, `personal` and `needle()`, then `place()` and `reach()` in `page-fixes.js`.

**Where to look hardest.** `read()` in `backup.js`, `keep()` and `adopt()` in `feeds.js`, `apply()`, `injectFrame()` and `popupGoes()` in `background.js` and `namesSite()` in `report.js`.

## Changes in 0.8.0

**The setup page** (`setup.html`, `setup.js`, `setup.css`, `openSetup()` and `setUp()` in `background.js`). It opens when `onInstalled` says `install` and nothing is saved yet. The worker first saves `setup:'open'` and then opens the tab, so it can't open twice. If there is no window for it, `setup` is `'due'` and the next start of the browser opens it. Updates and installs with anything saved never do. The page is not in `web_accessible_resources`, and `frame-ancestors 'none'` covers it too.

The page only reads until **Done**. Then it sends one message, which the worker takes from that page alone, in the top frame of a tab, and only when it opened the page itself. List names have to be in the catalog and the language in `Backup.read()`. The worker downloads what was chosen, makes the rules, and saves the lists and the language in one `set`, so a page or a browser that closes halfway leaves the old state or the new one. After that it refreshes the lists in use, as the daily check does. Names that failed come back to the page, which can send them again. When Chrome has no room for the rules, nothing is saved and the page says so. The page needs no permission of its own.

**Link cleaning** (`leave()` and `onBeforeRedirect` in `background.js`, `Dnr.leave()`). Some sites put a tracking parameter back into their own address, by a redirect or from the page. The worker sees the same address come round again and adds one session rule: in this tab, this site's addresses stay as they are. It goes with the tab.

**Pages from the back and forward cache** (`dress()` in `background.js`). Chrome keeps the styles of a page together with it. `styled` remembers what a document got, by its `documentId`, so on the way back only what is new is inserted.

**Ad and tracker domains** (`Dnr.trackerRules()`). A company's own domain is blocked on other sites only. One below another site is blocked there too.

**Block and Allow** (`Engine.typed()`). Each line is a domain, a link, `*.name` or a name in another script. A line that is none of these is named in the message.

**List downloads** follow a publisher's redirect, over HTTPS only, and not into a private network (`readBody()` and `localHost()` in `feeds.js`).

**Where to look hardest.** `setUpNow()` and `leave()` in `background.js`, and `trackerRules()` in `dnr.js`.
