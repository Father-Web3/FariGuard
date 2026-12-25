<p align="center"><img src="brand/fari-guard-banner.png" width="720" alt="Fari Guard, a content blocker for Firefox, Chrome and Edge"></p>

<p align="center"><b>An ad and tracker blocker for Firefox, Chrome and Edge, with a profile for every site and a Fix this site button for pages that break.</b></p>

<p align="center"><a href="https://addons.mozilla.org/firefox/addon/fari-guard/">Add to Firefox</a> · <a href="https://chromewebstore.google.com/detail/fari-guard/dhigjpnlbjaneajhlljolphkpphgnemp">Add to Chrome</a> · <a href="https://microsoftedge.microsoft.com/addons/detail/clekopgjebkpclhhkaclcjpbjgleijgf">Add to Edge</a> · <a href="#install">How to install</a> · <a href="CHANGELOG.md">What's new</a> · <a href="PRIVACY.md">Privacy</a></p>

Fari (ფარი) means shield in Georgian. Fari Guard blocks ads, trackers and pop-ups in Firefox, Chrome and Edge. In Firefox it filters with its own engine, written from scratch. In Chrome and Edge it turns the same filter lists and settings into the browser's own blocking rules. Everything happens on your computer. There's no account, no analytics and no ads.

<p align="center"><img src="brand/popup-protection-0.8.0.png" width="320" alt="The Fari Guard popup on a news site: 24 requests blocked, and a button for each site profile"> &nbsp; <img src="brand/popup-most-likely-cause-0.8.0.png" width="320" alt="Fix this site, with the most likely cause first, the filter that blocked it and what allowing it lets through"></p>

## What it does

- **Protects from the first page.** EasyList, EasyPrivacy, Fari List, HaGeZi's list of ad and tracker domains, and a malware list are built in. Nothing has to download first.
- **One page to set it up.** It opens once after the install, in your browser's language. Choose your language, whether to hide cookie notices and social buttons, and the countries whose websites you visit. Protection is already on, so you can also just close it.
- **A profile for every site.** Choose how strict to be on each site with one click, from Balanced to Maximum, or turn protection off for just that site.
- **Fix this site.** If a video, login or checkout stops working, see what was blocked and let one service through for a few minutes. Keep it only if it helped.
- **Warns before malware and scam sites.** Sites on the abuse.ch URLhaus list, and scam sites named by Fari List, show a warning page first, with Go back and Continue anyway.
- **Georgian websites, on by default.** [Fari List](https://github.com/Father-Web3/fari-list) blocks ads, video ads, pop-ups and trackers on .ge websites and Georgian movie sites, and updates once a day. Films and players keep working.
- **23 more lists, one switch away.** Cookie notices, social buttons, annoying pop-ups and 11 regional lists are in Settings, ready to turn on.
- **In 12 languages.** English, German, Spanish, French, Georgian, Polish, Portuguese (Brazil), Turkish, Russian, Ukrainian and Chinese (Simplified and Traditional). Choose one on the setup page or in Settings.
- **Private windows.** Fari Guard protects them once you allow it, and saves nothing from them.
- **Firefox for Android too.** The same extension runs on Android phones and tablets, with a phone-sized popup and touch-friendly hiding.
- **Chrome and Edge too.** A separate build runs in Chrome, Edge, Brave, Opera and Vivaldi, with the same profiles, Fix this site and filter lists.

## Install

### Firefox

**[Add Fari Guard from Mozilla Add-ons](https://addons.mozilla.org/firefox/addon/fari-guard/)**, on a computer or in Firefox for Android 142 or later. It updates itself from there. Then open the extensions menu (the puzzle piece) and pin **Fari Guard**. Click the shield on any site to choose its profile or fix a page.

To protect private windows, open `about:addons`, choose Fari Guard and set **Run in Private Windows** to **Allow**. Use one ad blocker at a time.

**On Android:** the popup opens from the Firefox menu under Extensions. To hide something by hand, tap it, then tap **Hide**, or **Larger** to pick the box around it. Firefox on iPhone doesn't support extensions.

**The newest release from GitHub**

Mozilla reviews each version first, so a new one can reach GitHub earlier. To use it on a computer before that:

1. Download [FariGuard-firefox.zip](https://github.com/Father-Web3/FariGuard/releases/latest/download/FariGuard-firefox.zip) and keep it zipped. You can check it against [SHA256SUMS](https://github.com/Father-Web3/FariGuard/releases/latest/download/SHA256SUMS).
2. In Firefox 140 or later, open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…** and choose the ZIP.

Firefox removes temporary add-ons when it restarts, so repeat step 2 after a restart.

### Chrome and Edge

**Chrome: [add Fari Guard from the Chrome Web Store](https://chromewebstore.google.com/detail/fari-guard/dhigjpnlbjaneajhlljolphkpphgnemp)**. Brave, Opera and Vivaldi can install it from the same page.

**Edge: [add Fari Guard from Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/clekopgjebkpclhhkaclcjpbjgleijgf)**.

It updates itself from there. Then pin **Fari Guard** from the puzzle-piece menu.

To protect private windows, open its **Details** and turn on **Allow in Incognito** (in Edge, **Allow in InPrivate**).

**The newest release from GitHub**

Both stores review each version first, so a new one can reach GitHub earlier. To use it before that:

1. Download [FariGuard-chromium.zip](https://github.com/Father-Web3/FariGuard/releases/latest/download/FariGuard-chromium.zip) and unzip it. You can check the ZIP against [SHA256SUMS](https://github.com/Father-Web3/FariGuard/releases/latest/download/SHA256SUMS).
2. Open `chrome://extensions` (in Edge, `edge://extensions`), turn on **Developer mode** and click **Load unpacked**. Choose the unzipped folder.
3. If you have the version from the store too, turn that one off.

It works in Chrome and Edge 145 or later, and in Brave, Opera and Vivaldi. Keep the unzipped folder where it is, because the browser loads Fari Guard from it. To update, replace the files in that folder with the new ones and click the reload arrow on Fari Guard's card in `chrome://extensions`. Restarting the browser isn't enough, and your settings stay. The Chrome and Edge build has its own [changelog](chromium/CHANGELOG.md), and a few Firefox features that Chromium can't support, which the changelog lists.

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

A profile can cover the whole domain, such as every `example.com` site, or just the one you're on. Turning a site **Off** starts with just that site, and covers the whole domain only if you tick that.

### Fix a page that broke

Open **Fix this site** in the popup. It lists everything blocked on the page, the most likely cause first. Each row names the filter or setting that blocked it and says what allowing it lets through. Pick how long to allow one service: 30 seconds, 5 minutes, 1 hour, or this tab. Then click **Try**. The page reloads with that service let through, and everything else stays blocked.

If the page works, click **Keep on site**. If it doesn't, click **Undo**, and the next likely cause comes first. You can still keep a trial for 10 minutes after it ends.

Chrome and Edge don't tell an extension which filter blocked a request. There, Fari Guard finds the filter that fits and marks it **Best match**.

### Hide something by hand

Click **Hide an element**, then click the thing you want gone. Press Escape to cancel. **Undo hide** brings back the last thing you hid on that site. To bring back an older one, open **Settings → Saved sites**, open the site's hidden items and click **Show again**.

### Turn on more filter lists

<p align="center"><img src="brand/settings-filter-lists-0.8.0.png" width="720" alt="Settings, Filter lists: groups for ads, privacy and cookie notices, each list with an on/off switch"></p>

Open **Settings → Filter lists**. Lists are grouped into ads, privacy, cookie notices, social widgets, annoyances, and regions and languages. Search finds one by name. Each list downloads from its publisher when you switch it on, and shows how many of its rules Fari Guard uses.

The EasyList Cookie List only hides cookie notices, so sites treat you as not having agreed. **AdGuard Cookie Notices** and **Fanboy’s Annoyances** hide them too, and on many sites also answer them, by saving a cookie or a note there. About a third of these answers refuse or allow only what is needed. The others save a word such as `true` or `1`, which on some sites means that you saw the notice and on others that you accept. Answers whose name speaks of age or terms are skipped. To stop the answers, turn the list off and clear the site’s data. The cookies go when you close the browser, unless it is set to reopen your last tabs.

If an update of a list breaks something, click **Go back to the last copy** under it. Fari Guard then leaves the broken copy alone, and takes the next one the publisher makes. The domain list and the malware list have the same button on their pages.

**Add a list by link** at the top of Filter lists takes an HTTPS link to an Adblock-style list, a hosts file or a domain list, up to 10 of them. Each one updates with the daily check. Only add lists from publishers you trust.

### Block or allow a domain yourself

**Settings → Block and allow** takes one domain per line, and subdomains are included. You can also paste a link or write `*.example.com`. Allowed domains win over blocked ones. **Settings → My filters** accepts EasyList-style rules. See [filter syntax and examples](FILTERS.md).

### Back up your settings

**Settings → Block and allow → Export settings** saves everything you set in one file: switches, domain lists, saved sites, My filters, the lists that are on and the language. **Load settings file** shows every change the file makes, the risky ones first, and saves nothing until you press **Save settings**. Files from Firefox work in Chrome and Edge, and the other way round. The file names your saved sites, so share it with care.

### Change the language

After a new install, the setup page opens in your browser's language if Fari Guard has it, and in English otherwise. What you choose there stays when you press **Done**. To change it later, open **Settings** and pick a language from the menu under the sections, or at the top on a phone. The popup, Settings and the warning page change at once. Something reads wrong? [Tell us on GitHub](https://github.com/Father-Web3/FariGuard/issues) or [fix it](CONTRIBUTING.md#translations).

## Updates and privacy

- **Lists update once a day.** Fari Guard downloads them from the publishers' own sites: easylist.to, GitHub (HaGeZi, Fari List and AdGuard's lists), malware-filter.gitlab.io and secure.fanboy.co.nz. A list you add by link downloads from that link. The requests carry no cookies and no page addresses. To contact no one, turn off **Check daily for list updates** under **Settings → Protection**. Every list then stays at the copy it has.
- **Nothing leaves your computer.** Fari Guard has no account, analytics or ads, and never sends your browsing history anywhere. A report goes to GitHub only when you write one and click.
- **Lists can't bring code.** Fari Guard reads filter lists with its own engine. A list can ask for one of a few small page fixes that are part of Fari Guard, such as answering a cookie notice or stopping a script that looks for ad blockers. It can only name the fix and give it checked values. Any other rule that would run code on a page is skipped.

Details are in the privacy policies for [Firefox](PRIVACY.md) and for [Chrome and Edge](chromium/PRIVACY.md).

## Good to know

- Ads inside videos, such as YouTube's, aren't blocked. Ads a site serves from its own domain may get through too.
- Link cleaning, which removes tracking tags like `utm_source`, is off by default because it can break some links. Turn it on in **Settings → Browsing**.
- Strict and Maximum break more sites. Use Fix this site, or step down to Balanced, when that happens.
- Pop-up closing can miss some pop-ups, and rarely closes a tab you opened on purpose. A new tab you click or type in stays open.

## Support Fari Guard

Fari Guard is free and stays free. If it helps you, you can [support Father Lab](https://fatherlab.dev/donate) on Ko-fi or with crypto. Donations don't unlock anything. Found an ad it misses or a site it breaks? Open the popup on that page and choose **Fix this site → Report a problem**. It writes the report for you and shows it first. It doesn't name the site unless you tick the box, and nothing is sent until you click **Open on GitHub**.

## For developers

[Changelog](CHANGELOG.md) · [Chrome and Edge build](chromium/README.md) · [Chrome and Edge changelog](chromium/CHANGELOG.md) · [Contributing and builds](CONTRIBUTING.md) · [Filter syntax](FILTERS.md) · [Security](SECURITY.md) · [Data attribution](extension/NOTICE.md) · [GPLv3](LICENSE)
