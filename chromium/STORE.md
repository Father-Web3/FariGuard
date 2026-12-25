# Store listing: Chrome Web Store and Edge Add-ons

Text and answers to paste when submitting `FariGuard-chromium.zip`. The same ZIP goes to both stores.

## Listing

**Name:** Fari Guard

**Summary** (132 characters at most): Filter ads and trackers, clean shared links and control individual services on each website.

**Category:** Privacy & Security (Chrome), Productivity (Edge)

**Language:** English. The interface also has German, Spanish, French, Georgian, Polish, Portuguese (Brazil), Turkish, Russian, Ukrainian and Chinese (Simplified and Traditional), chosen on the setup page or in Settings.

**Description:**

> Fari (ფარი) means shield in Georgian. Fari Guard blocks ads, trackers, pop-ups and known malware sites. Everything happens on your computer. There's no account, no analytics and no ads.
>
> • Protects from the first page. EasyList, EasyPrivacy, HaGeZi's list of ad and tracker domains and a malware list are built in.
> • One page to set it up, after the install: your language, cookie notices, social buttons and the countries whose websites you visit. Protection is already on, so you can also just close it.
> • A profile for every site: Balanced, Streaming, Strict, Maximum or Custom, or turn protection off for just that site or a whole domain.
> • Fix this site. If a video, login or checkout stops working, see what was blocked and let one service through for a few minutes. Keep it only if it helped.
> • Warns before malware and scam sites, with Go back and Continue anyway.
> • Georgian websites, on by default: Fari List blocks ads, video ads, pop-ups and trackers on .ge websites and Georgian movie sites.
> • 23 more lists one switch away, for cookie notices, social buttons, annoyances and 11 regions, or add any list by its link.
> • Lists update once a day from their publishers. Turn that off and every list stays at the copy it has, with no one contacted.
> • In 12 languages: English, German, Spanish, French, Georgian, Polish, Portuguese (Brazil), Turkish, Russian, Ukrainian and Chinese (Simplified and Traditional).
> • Optional cookie lists hide cookie notices, and on some sites answer them by saving a cookie or a note there. Some answers refuse, some accept. You turn these lists on yourself.
> • Hide any element by hand, block or allow whole domains, and write your own filters.
>
> Free and open source under GPLv3: https://github.com/Father-Web3/FariGuard

**Homepage:** https://fatherlab.dev
**Support:** https://github.com/Father-Web3/FariGuard/issues
**Privacy policy:** https://github.com/Father-Web3/FariGuard/blob/main/chromium/PRIVACY.md

**Screenshots** (1280×800 or 640×400): the popup on a news site, Fix this site, and Settings → Filter lists. `python tests/screenshots.py store` takes them in Chromium, on a made-up news page, and puts them in `dist/store/`.

## Privacy practices (Chrome Web Store)

**Single purpose:** Block ads, trackers and known malware sites while browsing, with per-site controls.

**Permission justifications:**

| Permission | Why |
| --- | --- |
| declarativeNetRequest | Blocks ads, trackers and malware sites with the browser's own blocking rules, and replaces some blocked scripts with local stand-ins. |
| storage | Saves settings, site profiles, exceptions and personal filters on the computer. |
| unlimitedStorage | Downloaded filter lists together are larger than the default storage limit. |
| alarms | Runs the daily filter list check and ends Fix this site trials on time. |
| webNavigation | Knows when a page starts in a tab, to apply that site's profile and element hiding, and to close pop-ups that open blocked sites. |
| webRequest | Observes which requests the rules blocked, for the blocked count and the Fix this site list, and where a pop-up that opened blank or on a page of the same site goes, to close it if that is a blocked site. It doesn't block or change requests. |
| scripting | Inserts the stylesheet that hides ad containers and elements the user hid, looks which class names and IDs a frame has, to hide the ad containers among them, and starts small functions from the package on pages that a filter names, for example to answer a cookie notice or stop a script that looks for ad blockers. |
| Host permission (all sites) | Blocking, element hiding and Fix this site work on every site, and filter lists download from their publishers and from links the user adds. |

**Remote code:** No. Fari Guard runs only code in its package. Filter lists are data, read by its own parser. A filter can pick one of the fixed functions in `page-fixes.js` by name and give it a few values of a strict form (`scriptlets.js`). All logic is in the package. See [REVIEW.md](REVIEW.md#scriptlets).

**Data usage:** Collects none of the listed data types. Report a problem opens a filled-in GitHub issue in a new tab after a click. The user sees the whole text first, and the site is named only if they tick a box. Confirm all three certifications: no selling, no use unrelated to the single purpose, no use for credit decisions.

## Edge Add-ons

Edge asks for the same description, category, privacy policy URL and screenshots. Under **Notes for certification**, add: "Filtering is done with declarativeNetRequest rules in the package. List downloads, once a day and when someone presses Done on the setup page, come from easylist.to, raw.githubusercontent.com, secure.fanboy.co.nz, malware-filter.gitlab.io and links the user adds. No data is collected. Source: https://github.com/Father-Web3/FariGuard/tree/main/chromium"
