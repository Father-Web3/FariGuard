<p align="center"><img src="brand/fari-guard-github.png" width="720" alt="Fari Guard, a content blocker for Firefox"></p>

<p align="center"><b>An ad and tracker blocker for Firefox on computers and Android, with a profile for every site and a Fix this site button for pages that break.</b></p>

<p align="center"><a href="https://github.com/Father-Web3/FariGuard/releases/latest/download/FariGuard.zip">Download for Firefox</a> · <a href="#install">How to install</a> · <a href="CHANGELOG.md">What's new</a> · <a href="PRIVACY.md">Privacy</a></p>

Fari (ფარი) means shield in Georgian. Fari Guard blocks ads, trackers and pop-ups in Firefox with its own filtering engine, written from scratch. Everything happens on your computer. There's no account, no analytics and no ads.

<p align="center"><img src="brand/popup-protection.png" width="320" alt="The Fari Guard popup on a news site: 24 requests blocked, and a button for each site profile"> &nbsp; <img src="brand/popup-fix-this-site.png" width="320" alt="Fix this site, listing each blocked service with a Try button"></p>

## What it does

- **Protects from the first page.** EasyList, EasyPrivacy, HaGeZi's list of ad and tracker domains, and a malware list are built in. Nothing has to download first.
- **A profile for every site.** Choose how strict to be on each site with one click, from Balanced to Maximum, or turn protection off for just that site.
- **Fix this site.** If a video, login or checkout stops working, see what was blocked and let one service through for a few minutes. Keep it only if it helped.
- **Warns before malware sites.** Sites on the abuse.ch URLhaus list show a warning page first, with Go back and Continue anyway.
- **Georgian filters, on by default.** They cover .ge websites and the Georgian movie sites people use, like mykadri, kinolab, mykino and mondostudio.
- **23 more lists, one switch away.** Cookie notices, social buttons, annoying pop-ups and 11 regional lists are in Settings, ready to turn on.
- **Private windows.** Fari Guard protects them once you allow it, and saves nothing from them.
- **Firefox for Android too.** The same extension runs on Android phones and tablets, with a phone-sized popup and touch-friendly hiding.

## Install

Fari Guard is waiting for review on Mozilla Add-ons. Once it's published there, you'll install it from Mozilla in one click and it will update itself. Until then:

**On a computer**

1. Download [FariGuard.zip](https://github.com/Father-Web3/FariGuard/releases/latest/download/FariGuard.zip) and keep it zipped. You can check it against [SHA256SUMS](https://github.com/Father-Web3/FariGuard/releases/latest/download/SHA256SUMS).
2. In Firefox 140 or later, open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…** and choose the ZIP.
3. Open the extensions menu (the puzzle piece) and pin **Fari Guard**. Click the shield on any site to choose its profile or fix a page.

Firefox removes temporary add-ons when it restarts, so repeat step 2 after a restart. To protect private windows, open `about:addons`, choose Fari Guard and set **Run in Private Windows** to **Allow**. Use one ad blocker at a time.

**On Android:** Fari Guard works in Firefox for Android 142 or later, and installs from the same Mozilla listing once it's published. The popup opens from the Firefox menu under Extensions. To hide something by hand, tap it, then tap **Hide**, or **Larger** to pick the box around it. Firefox on iPhone doesn't support extensions.

## How to use it

### Choose a profile

Click the shield, then the profile you want. **Apply & reload** turns green when you've changed something.

| Profile | What it blocks |
| --- | --- |
| **Balanced** (default) | Known ads, trackers and ad placements. Pages work as usual. |
| **Streaming** | Balanced, plus third-party beacons, pings and plug-ins. Video players keep working. |
| **Strict** | Also third-party scripts, frames and tracking content. Some sites may break. |
| **Maximum** | Every third-party request. Expect broken videos, logins and payments. |
| **Custom** | Balanced, plus the request types you tick. |
| **Off** | Nothing on this site. |

A profile can cover the whole domain, such as every `example.com` site, or just the one you're on. Turning a site **Off** starts with just that site, and asks before covering a whole domain.

### Fix a page that broke

Open **Fix this site** in the popup. It lists everything blocked on the page, and why. Pick how long to allow one service: 30 seconds, 5 minutes, 1 hour, or this tab. Then click **Try**. The page reloads with that service let through, and everything else stays blocked.

If the page works, click **Keep on site**. If it doesn't, click **Undo**. You can still keep a trial for 10 minutes after it ends.

### Hide something by hand

Click **Hide an element**, then click the thing you want gone. Press Escape to cancel. **Undo hide** brings back the last thing you hid on that site.

### Turn on more filter lists

<p align="center"><img src="brand/settings-filter-lists.png" width="720" alt="Settings, Filter lists: groups for ads, privacy and cookie notices, each list with an on/off switch"></p>

Open **Settings → Filter lists**. Lists are grouped into ads, privacy, cookie notices, social widgets, annoyances, and regions and languages. Search finds one by name. Each list downloads from its publisher when you switch it on, and shows how many of its rules Fari Guard uses.

The cookie lists hide consent banners without answering them, so sites treat you as not having agreed.

### Block or allow a domain yourself

**Settings → Block and allow** takes one domain per line, and subdomains are included. Allowed domains win over blocked ones. **Settings → My filters** accepts EasyList-style rules. See [filter syntax and examples](FILTERS.md).

## Updates and privacy

- **Lists update once a day.** Fari Guard downloads them from the publishers' own sites: easylist.to, GitHub (HaGeZi and AdGuard's lists), malware-filter.gitlab.io and secure.fanboy.co.nz. The requests carry no cookies and no page addresses. To keep the built-in copies and contact no one, turn off **Check daily for list updates** under **Settings → Protection**.
- **Nothing leaves your computer.** Fari Guard has no account, analytics or ads, and never sends your browsing history anywhere.
- **Lists can't run code.** Fari Guard reads filter lists with its own engine. Rules that would run code on a page are skipped.

Details are in the [privacy policy](PRIVACY.md).

## Good to know

- Ads inside videos, such as YouTube's, aren't blocked. Ads a site serves from its own domain may get through too.
- Link cleaning, which removes tracking tags like `utm_source`, is off by default because it can break some links. Turn it on in **Settings → Browsing**.
- Strict and Maximum break more sites. Use Fix this site, or step down to Balanced, when that happens.
- Pop-up closing can miss some pop-ups, and rarely closes a tab you opened on purpose.

## Support Fari Guard

Fari Guard is free and stays free. If it helps you, you can [support Father Lab](https://fatherlab.dev/donate) on Ko-fi or with crypto. Donations don't unlock anything. Found an ad it misses or a site it breaks? [Report it](https://github.com/Father-Web3/FariGuard/issues).

## For developers

[Changelog](CHANGELOG.md) · [Contributing and builds](CONTRIBUTING.md) · [Filter syntax](FILTERS.md) · [Test results](GLOBAL.md) · [Performance](QUALITY.md) · [Security](SECURITY.md) · [Data attribution](extension/NOTICE.md) · [GPLv3](LICENSE)
