<p align="center"><img src="brand/fari-guard-github.png" width="720" alt="Fari Guard · Content blocker for Firefox"></p>

**A Firefox content blocker with per-site profiles and reversible exceptions.** Fari means shield in Georgian (ფარი). Independent, original JavaScript engine. No other extension, account, or build framework required.

**0.3.4 · Stage 3 · Firefox desktop 140+**  
The development build is unsigned. Mozilla submissions and GitHub development builds have separate lifecycles. The previous 0.1.0 tag is unchanged.

[Stage 3.5 global testing](GLOBAL.md) · [Firefox quality report](QUALITY.md) · [Automated checks](https://github.com/Father-Web3/FariGuard/actions/workflows/check.yml)

[Firefox icon](brand/fari-guard-128.png) · [Fari Guard logo](extension/shield.svg) · [Small toolbar icon](extension/toolbar.svg)

## Try it

1. [Download the source ZIP](https://github.com/Father-Web3/FariGuard/archive/refs/heads/main.zip) and extract it.
2. In Firefox, open `about:debugging#/runtime/this-firefox` and click **Load Temporary Add-on**.
3. Choose `extension/manifest.json` inside the extracted project. Reload any pages already open.
4. Open the extensions menu and pin Fari Guard. Click the shield to change the current site's profile.

Firefox unloads a temporary extension on restart. Temporary data may be lost. Use a separate test profile. Avoid running multiple blockers together when testing results.

## Choose a profile

| Profile | Behavior |
| --- | --- |
| Balanced | Block listed ad and tracker resources, selected ad paths and Firefox tracker matches. |
| Streaming | Add restrictions on third-party pings, beacons and plug-ins while leaving ordinary video frames available. |
| Strict | Add third-party script, frame, ping, beacon, object and strict tracker restrictions. |
| Maximum | Deny third-party resources by default. Expect breakage. |
| Custom | Choose additional third-party resource types to block. |
| Off | Suspend protections for an exact site hostname. |

**Fix this site** shows blocked hosts, reasons, request types and counts. Pick a service to test for 30 seconds, 5 minutes, 1 hour or the current tab on this site. Each test reloads the page. Keep the exception only if it works and you trust that service. The exception covers one destination hostname and resource type on one site. Only one trial runs at a time per tab. Expiry affects future requests. Reload to remove code that already ran.

**Hide an element** lets you click an unwanted element. Escape cancels. Undo hide removes the most recent rule on that site. Saved positions can change when a website redesigns its layout.

**Settings** manages custom domain lists, optional tracker-parameter cleaning, external fonts, popup handling, list updates, rollback and global settings import/export. Use one ASCII domain per line. The engine checks site exceptions first, then global allow rules, global blocks, bundled rules and profile restrictions. Allowing a domain can weaken protection.

## Filter compatibility

Open **Settings → Additional filters**. Enable EasyList, EasyPrivacy, AdGuard Turkish or AdGuard Russian individually. Each list is optional. A download goes to the selected publisher via HTTPS. Remove a list to delete its local copy. The daily update switch also refreshes enabled lists. The rollback button only restores HaGeZi. Enable the built-in Georgian starter rules under **Personal rules and Georgian filters** to target common advertising labels and paths on .ge domains. These are handcrafted heuristics with limited coverage.

Paste trusted plain-text rules and press **Apply filters**. Reload the page. For example, to block a script on one site, allow a specific file, and hide marked sponsors:

```text
||cdn.example.net/ads/*$script,domain=paper.example
@@||cdn.example.net/ads/player.js$script,domain=paper.example
paper.example##aside:has(.sponsored-label)
paper.example#@#.ad-banner
```

The parser supports a **subset** of EasyList, EasyPrivacy and AdGuard syntax. This includes domain anchors, start/end anchors, separators, wildcards, basic resource types and negation, first/third-party restrictions, source (`domain=` / `from=`) and destination (`to=`) scopes, match-case, network exceptions and standard CSS hiding with exceptions. A single wildcard in the leftmost host label can match within that label, as in `||ad*.cdn.example^`. Implicit wildcard patterns need a positive source or destination scope. Domain-wide `@@||example.org^$generichide` disables generic hiding on that site while keeping site-specific rules. The top page supplies the site scope. Hostnames can use ASCII, Punycode or internationalized labels. Entity scopes such as `example.*##.sponsor` use the bundled Public Suffix List, including private suffixes. Network entity anchors require a path such as `||example.*/ads/`. Only the bounded pattern and condition subsets below are supported. Unsupported scriptlets, procedural selectors and unknown modifiers are skipped. Use the filter report to check counts and examples. Duplicate detection and conflict reporting compare identical text after removing exception markers. Within the optional engine, `$important` takes precedence, and exceptions win at equal priority. An exact `$badfilter` cancels a matching rule, including the exception marker and modifier order. For positive `domain=` lists, cancellation can also remove individual, exactly matching domains while keeping the rest of the rule. Negated scopes still need an exact cancellation. Downloaded cancellation directives cannot remove personal or Georgian rules. Added exceptions do not override the bundled domain list, personal domain blocks or profile restrictions.

### Stage 3 filter support

- Conditional lists support nested `!#if`, `!#else` and `!#endif`, parentheses, `!`, `&&` and `||`. Firefox desktop sets `env_firefox` true. Other known browsers, mobile and other products are false. Unknown names or invalid expressions select neither branch. Unbalanced directives reject the edit. The report includes inactive lines among skipped lines. If a saved source fails to compile on upgrade, the extension retains its text and shows it as inactive while other valid sources continue working. Correct the personal rules or refresh the affected subscription to reactivate it.
- Slash-delimited ASCII patterns such as `/campaign-[0-9]+\.js$/$script` use a local finite-state matcher. It supports start and end anchors, literals, dot, positive character classes, digit and word escapes, and single-atom `?`, `*` and `+` repetition. It requires an indexable literal of at least three characters. Groups, alternation and backreferences are unsupported. Limits are 30 atoms, 192 pattern characters, ASCII URLs up to 8,192 characters and 256 active expressions across lists.

- Site-scoped literal text checks support `:has-text()`, `:contains()` and `:-abp-contains()` on short CSS paths. A scoped rule like `paper.ge#?#article.offer:has(> header > span:contains(რეკლამა))` checks up to 20 labels within each matching card. For example, `paper.ge##.sponsor-label:has-text(რეკლამა)` hides a matching label until its text changes. The opt-in Georgian starter includes two such rules. Checks default to case-sensitive matching. Short, slash-delimited literal alternatives can include start and end anchors and an optional `i` flag. `paper.ge#?#h3:contains(/^Sponsored$/):upward(1)` hides the parent of an exact label. Traversal stops at three levels. Each site has a limit of 24 local operations and text checks examine up to 200 matches per selector per scan. Dynamic changes are batched.
- One supported scriptlet form is `news.example#%#//scriptlet("remove-attr", "ping", "a[ping]")`. Local code removes link auditing attributes and leaves link destinations intact. Scope it to a specific site. Use `#@%#` to cancel it. Other fixed operations include removing one class and removing selected attributes such as `style` and `data-*`. A scoped rule like `paper.ge#$?#.ad-box { remove: true; }` removes a matching element. These mutations may require a reload to undo. No script text from a list is executed.
- For matching GET resources, `/slot.js$script,redirect=noopjs` returns a local empty script. Other fixed substitutes include plain text, JSON, an empty frame, empty VAST and VMAP responses and a transparent GIF. Arbitrary redirect URLs are rejected. Browser policies can still prevent a substitute from loading.
- Selected hostname masks such as `||cdn.ad*.example.org/promo/` match individual DNS labels. An explicit `$all` rule also covers popups and, with document protection enabled, top-level GET requests.
- Use `*$script,domain=news.example,denyallow=player.example|cdn.example` to restrict scripts on a source site while excluding particular destinations from that rule. Other protections still apply. Use a positive source scope and no `to=` or anchored host pattern with `denyallow=`.
- Domain-wide `$elemhide` exceptions turn off automatic hiding. `$specifichide` exceptions suppress site-specific hiding while retaining generic protection. Selections made with **Hide an element** remain separate.
- Scoped `#?#` filters can use selectors Firefox supports natively. Scoped `#$#` filters accept up to five `!important` declarations with restricted properties and values. Supported values include `display: none`, `visibility: hidden`, `background-image: none`, `background: none`, `margin-top: 0` and `padding-top: 0`. Fari Guard generates all declarations locally. `#@?#` and `#@$#` reverse those rules within their own families.
- Ordinary resource filters no longer close new tabs or stop top-level redirects. Explicit `$popup` rules still target new tabs, and destination blocklists still apply when the corresponding protection is enabled.

The DNS alias check is opt-in. It asks Firefox for the canonical hostname of eligible same-site resources and checks that hostname against domain lists. Failures and timeouts allow the original request. Leave it off if extra DNS lookups are undesirable. Optional redirect protection checks cross-host HTTP redirects on top-level GET requests. Popup protection also checks new blank tabs that quickly navigate to a blocked destination. These checks can interfere with legitimate redirects and cannot catch all client-side redirects.

## Limits

Fari Guard is an early independent implementation. The bundled HaGeZi Multi Light list contains 91,545 entries in this version. It is domain data, not a complete rule engine. Direct visits stay available by default. A separate setting enables explicit `$document`, `$doc` and `$all` filters for GET page visits, including possible downloads. Their exceptions apply to navigation only. Ordinary resource rules never cancel direct visits. The popup control closes newly opened tabs matching known blocked destinations and can miss redirects. It can also close a deliberate click. First-party ads, in-stream video ads, anti-blocker detection and cookie consent flows are not universally handled. There is no guaranteed fingerprinting prevention or claim of superiority over other blockers. Link cleaning is opt-in and can break unusual signed links.

## Build and update

Run from the repository root with Node 20+ and Python 3.9+.

```sh
node --test tests/*.test.js
python3 build.py
```

Load `dist/FariGuard.zip` as a temporary add-on or select the unpacked manifest. The build uses the Python standard library. The Firefox integration test additionally uses Selenium, Firefox and geckodriver. See [contributing](CONTRIBUTING.md) for the workflow.

To get a new development version, pull the latest commit and reload the extension in Firefox. **GitHub changes do not automatically install code in browsers.** A stable release needs Mozilla signing. Maintainers should keep the same ID, increment the version in both manifests and submit reviewed builds to Mozilla Add-ons for hosted updates.

[Privacy](PRIVACY.md) · [Report an issue](https://github.com/Father-Web3/FariGuard/issues) · [GPLv3](LICENSE) · [Data attribution](extension/NOTICE.md)
