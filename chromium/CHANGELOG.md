# Changelog: Fari Guard for Chrome and Edge

The Firefox changelog is in [CHANGELOG.md](../CHANGELOG.md) at the top of the repository. Since 0.5.0 both builds share a version and a release.

## 0.8.0 · December 25, 2026

- **A setup page after a new install.** One page, once: your language, cookie notices, social buttons and other annoyances, and the countries whose websites you visit. It starts in your browser's language. Protection works before you touch it, and closing it changes nothing. **Done** saves your choices and downloads the newest lists. If one can't be downloaded, the page says so and you can try again. An update never opens it. It replaces the question about your language in the popup and Settings.
- **Newer lists built in.** Fari List 2026.12.24.6, and EasyList, EasyPrivacy and the malware list from December 25, come with Fari Guard. So a new install has the latest filters, also for Georgian websites, before its first update.
- **An ad or tracker company's own website loads its own files**, as in Firefox. A tracker that is part of another website, such as metrics.example.com on example.com, stays blocked there too.
- **Lists follow their publisher to a new address**, over HTTPS only. A list from the internet can't redirect to an address on your computer or your own network. You can still add a list from your own network yourself.
- **No moment of English first** when the popup or Settings opens and your language isn't known to the page yet.
- **Going back and forward keeps pages fast.** A page that Chrome kept in memory gets only the styles it doesn't have yet. Before, it got all of them again each time, and became a little slower.
- **Links open on sites that put the tracking part back.** Some sites add it to their own address again. With link cleaning on, such a page never opened. Now its address stays as the site wants it.
- **Block and Allow take more.** Paste a link, write `*.example.com`, or use a Georgian or other non-Latin address. If a line can't be used, Fari Guard says which one.

## 0.7.0 · December 23, 2026

- **Scriptlets, the small page fixes in filter lists.** 21 fixed functions that are part of Fari Guard. A line in a built-in list, a list from Settings or My filters can pick one by name for one site and give it a few checked values. A list still can't run code of its own. They get past many walls against ad blockers. `#@#+js(...)` turns one off for a site.
- **Cookie notices are answered on many sites.** AdGuard Cookie Notices and Fanboy's Annoyances do that by saving a cookie or a note on the site. About a third of these answers refuse or allow only what is needed, about half say that you saw the notice, and some accept. Settings says so next to the lists. Answers whose name speaks of age or terms are skipped.
- **Ads inside frames are hidden too**, by the filters for the frame's own site. To save memory, Fari Guard looks what is in a frame, up to 10 seconds after it opened, and hides only what the filters name.
- **More pop-ups close.** Also those that first open a page of the same site and then go to an ad site. A tab you clicked, typed in or pinned stays open.
- **Full backup.** Export settings saves everything you set: switches, domain lists, saved sites with their exceptions and hidden items, My filters, the lists that are on and the language. Loading a file shows every change before it is saved, what takes away protection first, and what isn't taken from the file.
- **Bring back hidden items one by one**, in Settings under Saved sites.
- **Go back to the last copy of a list**, with a button at each list after its next update.
- **Your language.** A new install asks once whether to use the browser's language. Nothing switches by itself.
- **Report a problem** writes a GitHub report with the version, the browser, the lists in use and what was blocked. You see all of it first, and the site isn't named unless you tick the box.
- **Scriptlets start a few milliseconds after the page.** A script written into the top of the page can run before them. Firefox can hold the page back, Chrome and Edge can't.
- **The popup and Settings open faster.** Each by about 2 ms. Another language no longer waits for its file each time. They no longer show a moment of English first.

Corrected since 0.6.0:

- **Lists follow their publisher again.** A copy with a date in the future, or one that was far too long, no longer keeps the right copies after it out. If a publisher goes back to an earlier version, Fari Guard follows about a day later.
- **A failed daily check is tried again the same day**, after 1, 2 and 4 hours, and only for the lists that failed. Before, the next try came a day later.
- **Your exceptions open sites with a warning.** `@@||example.com^$document` in My filters opens a site that Fari List or the malware list names, and `@@||example.com^` lets its files load on other pages. The warning page is for single sites, never for a whole ending such as com.ge or a very well-known site, with its www. and sign-in addresses.
- **Filters with a `*` in the site name** work as written: `||site.com*/file` in every folder, and `||name.*/path` with any ending and port. 68 built-in filters that did nothing now work.
- **Pop-ups to addresses that end in a lone `?`** are matched as they are, so filters that end in `?` or `|` decide the same in both builds.
- **Long lists stay fast.** Filters without a clear part to look for are matched much faster, and there is now a limit on how many slow ones a list can have, far above what real lists use. Each list is counted on its own.
- **Pop-ups that open blank and then go to an ad site** now close.
- **After replacing the files of an unpacked copy**, Settings says when the browser still runs the version from before, with a button to restart Fari Guard.
- **Damaged saved data.** If a part can't be read, everything else keeps working and protecting.
- **Continue anyway** on the warning page works after half a second, so a double click doesn't press it by accident.
- **Double clicks** on Undo hide, Block, Keep on site and Check for updates do the job once, and a double click with the hide tool no longer opens what it hides.
- **Messages.** Fari Guard says when a language can't be saved, an item can't be hidden or the malware list can't be downloaded. Connection errors and messages about filter conditions are now in all 12 languages.
- **Languages.** Corrected texts, most of them in Georgian, Russian, Ukrainian, French and Spanish. When you change the language quickly or in two tabs, the last choice stays, and so does text you haven't saved.
- **Popup and phones.** The profiles stand in three columns on computers again, so the popup rarely scrolls. On phones, the list search hint is no longer cut off.
- **Text filters and the hide tool** go on working when a page makes its own events.
- **Empty frames.** A frame that a filter answers with an empty page now shows one, not an error page.
- **The popup's state** is no longer cut off when protection was turned off for the site above.
- **A list that couldn't be saved** no longer brings back an older saved copy after a restart.
- **Rule counts in Settings** are right when it opens together with the browser, and after an update of Fari Guard.
- **Empty answers.** A data request that a filter answers with an empty copy now gets it as a `data:` address. On a site whose own policy doesn't allow those, the request ends with an error.
- **Fix this site** no longer misses the first files of a page in Chrome 145. There, for the same short moment, the browser itself can still go by the page before: if a file is blocked right after you turn a site Off, reload once.
- **The same lists in both builds.** Both now come with the same copies of EasyList and EasyPrivacy.

## 0.6.0 · December 22, 2026

- **Fari List for Georgian websites.** [Fari List](https://github.com/Father-Web3/fari-list) replaces the small Georgian list Fari Guard came with. It is built in, on by default and updates once a day like EasyList. It blocks more ads, video ads, pop-ups and trackers on .ge websites and Georgian movie sites, and it no longer stops the players on films that mykadri, kinolab and others embed. If you had turned the Georgian filters off, they stay off.
- **Georgian is a list like the others.** In Settings → Filter lists it has its own Update button, version and link.
- **In 12 languages.** Besides English, Fari Guard now speaks German, Spanish, French, Georgian, Polish, Portuguese (Brazil), Turkish, Russian, Ukrainian and Chinese (Simplified and Traditional). English stays the default. Choose another in Settings, in the menu under the sections: the popup, Settings, the warning page and the tool that hides elements change with it.
- **Warnings for scam sites.** Fake bank, post, casino and wallet sites named by Fari List now open the warning page first, with Go back and Continue anyway, as known malware sites do. The switch in Settings → Malware covers both.
- **Clearer file names.** The files in a release are now `FariGuard-firefox.zip` and `FariGuard-chromium.zip`.

## 0.5.0 · December 22, 2026

Fari Guard now needs Chrome, Edge or another Chromium browser of version 145 or later. On older versions 0.4.3 stays and keeps updating its lists.

- **Fix this site starts with the most likely cause.** When a page breaks, the request that most likely broke it now comes first, with one sentence on why. A script that only your Strict profile blocks comes before an ad server that is on every list, and your own filters, filters that match many addresses, and requests to the site itself count for more. If nothing stands out, Fari Guard says so.
- **See which filter blocked something.** Each row names the list and the filter, or the profile or setting, and says what allowing it lets through: one type of request, from one host, on this site.
- **On to the next one.** If a trial didn't help and you click Undo, that service moves to the end and the next likely cause comes first.
- **One release for both browsers.** The Firefox build and the Chrome and Edge build now share a version and come in the same GitHub release.
- **Best match.** Chrome and Edge don't say which filter they used, so Fari Guard looks for the one that fits and marks it **Best match**. If nothing in Fari Guard fits, the row says that another extension may have blocked it.
- **Address bar only.** Profiles, exceptions and trials always follow the site in the address bar now. The workaround for browsers before 145, which followed the requesting frame instead, is gone.

What gets blocked and hidden doesn't change.

## 0.4.3 · December 22, 2026

- **Wakes up faster.** The browser stops Fari Guard after half a minute without work and starts it again when needed. Waking took about a quarter of a second, and longer once lists had been updated. It now takes about 40 ms, so ad spaces are hidden sooner on the first page after a pause.
- **My filters save at once.** Adding a filter compiled every list again: about 0.4 seconds, or 0.8 with updated lists. Now only your own filters are compiled, and a new one works in about 20 ms.
- **Long pages.** On sites where filters look at text, such as cards marked Sponsored, each check now searches only the parts of the page that were added or changed.
- **Lists by link: hiding rules no longer block the site.** In a list without an `[Adblock …]` first line, a rule such as `example.com##.ad` was read as the host `example.com` with a comment, so everything from that site was blocked. Lists you already added are corrected at their next update.

Apart from that, what gets blocked and hidden doesn't change.

## 0.4.2 · December 22, 2026

Corrections from an outside review of 0.4.1. Fari Guard now needs Chrome, Edge or another Chromium browser of version 130 or later.

- **Settings: an older tab can't undo a newer choice.** Save settings sent every switch on the page, so a Settings tab left open could turn daily updates or malware warnings back on, and Apply filters could switch the Georgian filters back on. Each save now sends only what was changed there. Edits to Block and allow from two tabs are combined. If My filters changed in another tab, Fari Guard saves nothing and asks which text to keep. Open Settings tabs follow each other's changes.
- **The toolbar shows what the browser really does.** The browser applies a site's profile to its subdomains too, but the toolbar said Protected on a subdomain of a site that was Off. It now says Off and names the site it's set on. A subdomain can still have its own profile. Off also works on localhost.
- **One service means one host.** Try and Keep on site let the service's subdomains through as well. Now only that exact host.
- **Page visits open while page blocking is off.** 122 list rules that only exclude some types, such as `-ad-manager/$~stylesheet`, could stop a visit to a page whose address they matched.
- **Age notices stay visible.** The Georgian filters no longer hide the age notice on mykino.cc.
- **A failed save leaves nothing behind.** If the browser can't store a change, its rules are taken back too, and the message is true. Before, a new filter could keep blocking until the browser stopped the worker.
- **Settings that can't be read are left alone.** Fari Guard treated them as a fresh install, so the next change could replace saved settings. It now keeps the browser's current rules, changes and downloads nothing, says so in Settings and keeps trying.
- Filters: a case-sensitive regular expression stays case-sensitive, a wildcard in a host name no longer matches that name in a path, and a filter that excludes a site the browser can't express (`~example.*`) is skipped instead of applied there.
- Lists by link: a plain list of host names blocks those hosts, also when it starts with `! Title:`. Before, such a list matched any address with the name in it. List links may redirect only once the browser upgrades Fari Guard's own requests to HTTPS.
- `/prebid.json` and similar files are no longer mistaken for `prebid.js`.
- The popup acts only on the page in its own window, and says when it isn't available.
- Settings: the browser-rule count follows every change, and counts of removed lists go away. Fix this site says "Filter list, or another extension" when the browser doesn't say which one blocked a request.
- Private windows: Settings and the privacy policy now say that a known malware site is stopped there with the browser's own error page, because Chromium doesn't show extension pages in private windows.

## 0.4.1 · December 21, 2026

- **Pages can't find Fari Guard by its files.** Any page could fetch the malware warning page by Fari Guard's fixed extension address and so tell that Fari Guard is installed, a common way to fingerprint visitors. The warning page now loads from a per-session address, like the stand-in scripts already did, so no file in the package can be probed at a fixed address. This needs Chrome 130 or later; in 121 to 129 the files can still be probed. It doesn't hide that ads are being blocked, which a page can notice in other ways. Right after the browser starts, before Fari Guard has updated its warning rule for the new session, a malware site is still stopped, with the browser's own error page instead of the warning.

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
