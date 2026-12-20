<p align="center"><img src="brand/fari-guard-github.png" width="720" alt="Fari Guard · Content blocker for Firefox"></p>

**Fari Guard brings Georgian ad filters, per-site protection profiles and reversible timed exceptions to Firefox.** If a player or login breaks, try allowing one service for 30 seconds while everything else stays protected.

Fari means shield in Georgian (ფარი). The extension uses an original JavaScript engine with local filtering. No account is required. The Georgian filters are on by default. Turn them off in **Settings → Personal rules and Georgian filters**. They live in [`extension/georgian.txt`](extension/georgian.txt) and cover .ge websites and the Georgian movie sites people use: mykadri, kinolab, mykino and mondostudio, plus the ad, casino and tracking domains they load.

## Install on Firefox desktop 140+

Fari Guard has been submitted to Mozilla Add-ons. Until the listing is published, install the GitHub release as a temporary add-on:

1. Download [FariGuard.zip](https://github.com/Father-Web3/FariGuard/releases/latest/download/FariGuard.zip) from the [latest release](https://github.com/Father-Web3/FariGuard/releases/latest). Keep it zipped. You can verify it against [SHA256SUMS](https://github.com/Father-Web3/FariGuard/releases/latest/download/SHA256SUMS).
2. Open `about:debugging#/runtime/this-firefox` and choose **Load Temporary Add-on**. Select the ZIP.
3. Pin the shield from the extensions menu and reload the sites you want to test.

The GitHub ZIP is unsigned. Firefox unloads temporary extensions on restart and may discard their data. Use a test profile and avoid running multiple blockers together. The development branch contains changes beyond this release.

## Protection and Fix this site

<img src="brand/protection.png" width="355" alt="Protection tab showing profile and link cleaning settings"> <img src="brand/repair.png" width="355" alt="Fix this site showing timed service exceptions">

Screenshots use illustrative site data.

## Choose a profile

| Profile | Behavior |
| --- | --- |
| Balanced | Block listed ad and tracker resources, selected ad paths and Firefox tracker matches. |
| Streaming | Add restrictions on third-party pings, beacons and plug-ins while leaving ordinary video frames available. |
| Strict | Add third-party script, frame, ping, beacon, object and strict tracker restrictions. |
| Maximum | Deny third-party resources by default. Expect breakage. |
| Custom | Choose additional third-party resource types to block. |
| Off | Suspend protections within the selected scope. |

A profile can cover a registrable domain and its subdomains, or only the current hostname. Tighter profiles start with the whole domain. **Off** starts with the current hostname only and warns you before turning protection off for a whole domain. Exact profiles take priority. Saved service exceptions and hidden elements stay on their original host. Settings lets you reset a shared profile separately.

**Fix this site** shows blocked hosts, reasons, request types and counts. Pick a service to test for 30 seconds, 5 minutes, 1 hour or the current tab on this site. Each test reloads the page. Keep the exception only if it works and you trust that service. Page visits blocked by document filters are listed on the page you were leaving, so they can be tested the same way. The exception covers one destination hostname and resource type on one site. Only one trial runs at a time per tab. Expiry affects future requests. Reload to remove code that already ran.

**Hide an element** lets you click an unwanted element. Escape cancels. Undo hide removes the most recent rule on that site. Saved positions can change when a website redesigns its layout.

**Settings** manages custom domain lists, optional tracker-parameter cleaning, external fonts, popup handling, list updates, rollback and global settings import/export. Use one ASCII domain per line. See [filter precedence](FILTERS.md) before adding exceptions. Allowing a domain can weaken protection.

## Filters and updates

EasyList and EasyPrivacy are built in and on by default, next to HaGeZi's domain list. A built-in malware list from abuse.ch URLhaus shows a warning page before known malware sites open, with Go back and Continue anyway. They are copies inside the extension, so protection works from the first page, and daily checks keep them current. [Filter syntax and examples](FILTERS.md) cover built-in lists, optional subscriptions, personal rules, Georgian filters and supported substitutions. List updates are on by default and run once a day. Turn off **Check daily for list updates** in Settings to keep the built-in copies without contacting list sites. The schedule survives browser restarts. GitHub commits never install extension code in Firefox automatically.

## Limits

**Private windows** are protected once you allow Fari Guard there (about:addons → Fari Guard → Run in Private Windows). Nothing from them is saved, and site changes can only be made from a normal window. The bundled HaGeZi Multi Light list contains 91,545 entries. It is domain data, not a complete rule engine. Direct visits stay available by default. A separate setting enables explicit `$document`, `$doc` and `$all` filters for GET page visits, including possible downloads. Their exceptions apply to navigation only. Ordinary resource rules never cancel direct visits. The popup control closes newly opened tabs matching known blocked destinations and can miss redirects. It can also close a deliberate click. First-party ads, in-stream video ads, anti-blocker detection and cookie consent flows are not universally handled. There is no guaranteed fingerprinting prevention or claim of superiority over other blockers. Link cleaning is opt-in and can break unusual signed links.

Fari Guard is free and stays free. If it helps you, you can [support Father Lab](https://fatherlab.dev/donate) on Ko-fi or with crypto. Donations don’t unlock anything.

[Changelog](CHANGELOG.md) · [Contributing and builds](CONTRIBUTING.md) · [Test results](GLOBAL.md) · [Performance](QUALITY.md) · [Privacy](PRIVACY.md) · [Report an issue](https://github.com/Father-Web3/FariGuard/issues) · [GPLv3](LICENSE) · [Data attribution](extension/NOTICE.md)
