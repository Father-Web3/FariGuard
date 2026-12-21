# Changelog: Fari Guard for Chrome and Edge

The Firefox changelog is in [CHANGELOG.md](../CHANGELOG.md) at the top of the repository. The two builds are released separately.

## 0.4.1 · December 21, 2026

- **Websites can't detect Fari Guard.** Any page could fetch the malware warning page by Fari Guard's fixed extension address and so tell that Fari Guard is installed, a common way to fingerprint visitors. The warning page now loads from a per-session address, like the stand-in scripts already did, so no file in the package can be probed. Right after the browser starts, before Fari Guard has updated its warning rule for the new session, a malware site is still stopped, with the browser's own error page instead of the warning.

## 0.4.0 · December 21, 2026

The first build for Chromium browsers: Chrome, Edge, Brave, Opera and Vivaldi, version 121 or later. It has the features of Fari Guard 0.4.0 for Firefox, built on the blocking rules Chromium extensions use (Manifest V3).

- **Blocking by the browser.** EasyList, EasyPrivacy, the Georgian filters, HaGeZi's domain list and the malware list come as packaged rule sets, about 13,000 rules, on from the first page.
- **Daily list updates, like Firefox.** Fari Guard downloads newer copies from the publishers and turns them into the browser's rules on your computer. If downloaded lists would go over the browser's limit, EasyList and EasyPrivacy keep blocking with the built-in copy.
- **Add a list by link.** New in this build. Settings → Filter lists takes an HTTPS link to an Adblock-style list, a hosts file or a domain list, up to 10 lists. Each one updates with the daily check, and Settings shows how many of the browser's rules are in use. A link to a web page is refused, and downloads never use plain http, even when a link redirects.
- Site profiles (Balanced, Streaming, Strict, Maximum, Custom, Off), for one site or a whole domain.
- Fix this site: the blocked list and Try, Keep on site and Undo, as rules for one tab.
- Hide an element, Undo hide, element hiding from the filter lists, and closing pop-ups that open blocked sites.
- The malware warning page with Go back and Continue anyway.
- Link cleaning, Block and allow, My filters, blocking third-party fonts, and page-visit blocking from $document filters.
- Local stand-ins for blocked Google Analytics, Tag Manager and publisher tag scripts, so pages that call them keep working.

Not in this build, because Chromium has no way to do it for extensions:

- Checking first-party DNS aliases for hidden trackers.
- Firefox's own tracker classification.
- Stopping server redirects to blocked destinations.

Link cleaning removes a fixed set of tracking parameters, every common utm_ name included. Firefox removes any utm_ parameter. Under Strict, Maximum, Streaming and Custom, a blocked tag script isn't swapped for its local stand-in; an @@ exception always wins over a stand-in.
