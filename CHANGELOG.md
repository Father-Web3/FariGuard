# Changelog

## 0.8.0 · December 25, 2026

- **A setup page after a new install.** One page, once: your language, cookie notices, social buttons and other annoyances, and the countries whose websites you visit. It starts in your browser's language. Protection works before you touch it, and closing it changes nothing. **Done** saves your choices and downloads the newest lists. If one can't be downloaded, the page says so and you can try again. An update never opens it. It replaces the question about your language in the popup and Settings.
- **Newer lists built in.** Fari List 2026.12.24.6, and EasyList, EasyPrivacy and the malware list from December 25, come with Fari Guard. So a new install has the latest filters, also for Georgian websites, before its first update.
- **On Android, a tab keeps its count and what was blocked** when Firefox stops Fari Guard in the background. That is kept in memory only, and private tabs are left out.
- **Continue anyway** works only for sites Fari Guard warns about, and other websites can't show Fari Guard's pages inside their own.
- **Lists follow their publisher to a new address**, over HTTPS only. A list from the internet can't redirect to an address on your computer or your own network. You can still add a list from your own network yourself.
- **No moment of English first** when the popup or Settings opens and your language isn't known to the page yet.
- **Pictures in several sizes count as images.** Filters, the Custom profile and exceptions for images now cover pictures from `srcset` and `<picture>` too, and Fix this site shows them as Images. Exceptions you saved for them stay.
- **Links open on sites that put the tracking part back.** Some sites add it to their own address again. With link cleaning on, such a page never opened. Now its address stays as the site wants it.
- **Block and Allow take more.** Paste a link, write `*.example.com`, or use a Georgian or other non-Latin address. If a line can't be used, Fari Guard says which one.
- **Pages load on while lists change.** Saving My filters or updating lists held up every page for about 150 ms. Now it is under 20 ms at a time for My filters and about 30 ms when all lists update.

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
- **Frames that stay as they are.** Firefox lets no extension into frames from `data:` and `blob:` addresses, or into sandboxed ones without an address.
- **Tested in Firefox 140 too**, the oldest version Fari Guard supports, with every change and release.
- **The popup and Settings open faster.** Settings by about 5 ms and the popup by about 2 ms. Another language no longer waits for its file each time.

Corrected since 0.6.0:

- **Lists follow their publisher again.** A copy with a date in the future, or one that was far too long, no longer keeps the right copies after it out. If a publisher goes back to an earlier version, Fari Guard follows about a day later.
- **A failed daily check is tried again the same day**, after 1, 2 and 4 hours, and only for the lists that failed. Before, the next try came a day later.
- **Your exceptions open sites with a warning.** `@@||example.com^$document` in My filters opens a site that Fari List or the malware list names, and `@@||example.com^` lets its files load on other pages. The warning page is for single sites, never for a whole ending such as com.ge or a very well-known site, with its www. and sign-in addresses.
- **Filters with a `*` in the site name** work as written: `||site.com*/file` in every folder, and `||name.*/path` with any ending and port. 20 built-in filters that did nothing now work.
- **Addresses that end in a lone `?`** are read as they are, so filters that end in `?` or `|` decide the same in both builds.
- **A broken hiding rule stops only itself.** One with a bracket or quote that never closes could stop every rule after it, also those of other lists.
- **Long lists stay fast.** Filters without a clear part to look for are matched much faster, and there is now a limit on how many slow ones a list can have, far above what real lists use. Each list is counted on its own.
- **Pop-ups.** The ad site is no longer asked first when a page opens it in a new tab, and a pop-up that opens blank leaves no empty tab behind.
- **One permission less.** Fari Guard no longer asks to access browser tabs.
- **Damaged saved data.** If a part can't be read, everything else keeps working and protecting.
- **Continue anyway** on the warning page works after half a second, so a double click doesn't press it by accident.
- **Double clicks** on Undo hide, Block, Keep on site and Check for updates do the job once, and a double click with the hide tool no longer opens what it hides.
- **Messages.** Fari Guard says when a language can't be saved, an item can't be hidden or the malware list can't be downloaded. Connection errors and messages about filter conditions are now in all 12 languages.
- **Languages.** Corrected texts, most of them in Georgian, Russian, Ukrainian, French and Spanish. When you change the language quickly or in two tabs, the last choice stays, and so does text you haven't saved.
- **Popup and phones.** The profiles stand in three columns on computers again, so the popup rarely scrolls. On phones, the list search hint is no longer cut off.
- **Text filters and the hide tool** go on working when a page makes its own events.
- **A list that couldn't be saved** no longer brings back an older saved copy after a restart.
- **A list or filter saved right after the start** stays in use when Firefox is closed within the next seconds.
- **The same lists in both builds.** Both now come with the same copies of EasyList and EasyPrivacy.

## 0.6.0 · December 22, 2026

- **Fari List for Georgian websites.** [Fari List](https://github.com/Father-Web3/fari-list) replaces the small Georgian list Fari Guard came with. It is built in, on by default and updates once a day like EasyList. It blocks more ads, video ads, pop-ups and trackers on .ge websites and Georgian movie sites, and it no longer stops the players on films that mykadri, kinolab and others embed. If you had turned the Georgian filters off, they stay off.
- **Georgian is a list like the others.** In Settings → Filter lists it has its own Update button, version and link.
- **In 12 languages.** Besides English, Fari Guard now speaks German, Spanish, French, Georgian, Polish, Portuguese (Brazil), Turkish, Russian, Ukrainian and Chinese (Simplified and Traditional). English stays the default. Choose another in Settings, in the menu under the sections: the popup, Settings, the warning page and the tool that hides elements change with it.
- **Warnings for scam sites.** Fake bank, post, casino and wallet sites named by Fari List now open the warning page first, with Go back and Continue anyway, as known malware sites do. The switch in Settings → Malware covers both.
- **Clearer file names.** The files in a release are now `FariGuard-firefox.zip` and `FariGuard-chromium.zip`.

## 0.5.0 · December 22, 2026

- **Fix this site starts with the most likely cause.** When a page breaks, the request that most likely broke it now comes first, with one sentence on why. A script that only your Strict profile blocks comes before an ad server that is on every list, and your own filters, filters that match many addresses, and requests to the site itself count for more. If nothing stands out, Fari Guard says so.
- **See which filter blocked something.** Each row names the list and the filter, or the profile or setting, and says what allowing it lets through: one type of request, from one host, on this site.
- **On to the next one.** If a trial didn't help and you click Undo, that service moves to the end and the next likely cause comes first.
- **One release for both browsers.** The Firefox build and the Chrome and Edge build now share a version and come in the same GitHub release.

What gets blocked and hidden doesn't change.

## 0.4.3 · December 22, 2026

- **Faster start.** Firefox holds the first pages until Fari Guard is ready, and compiling every filter list took most of that time. The compiled lists are now prepared in the background and saved after each change, so the next start reads them back. The first start after an install or update still compiles them.
- **Add a filter list by link.** Settings → Filter lists takes an HTTPS link to an Adblock-style list, a hosts file or a domain list, up to 10 of them, as the Chrome and Edge build already did. Added lists update with the daily check. If a link redirects, every step stays on HTTPS.
- **Long pages.** On sites where filters look at text, such as cards marked Sponsored, each check now searches only the parts of the page that were added or changed.

What gets blocked and hidden doesn't change.

## 0.4.2 · December 22, 2026

Corrections from an outside review of 0.4.1.

- **Settings: an older tab can't undo a newer choice.** Save settings sent every switch on the page, so a Settings tab left open could turn daily updates or malware warnings back on, and Apply filters could switch the Georgian filters back on. Each save now sends only what was changed there. Edits to Block and allow from two tabs are combined. If My filters changed in another tab, Fari Guard saves nothing and asks which text to keep. Open Settings tabs follow each other's changes.
- **Age notices stay visible.** The Georgian filters no longer hide the age notice on mykino.cc.
- **Settings that can't be read are left alone.** Built-in lists already kept protecting, but Fari Guard then treated the profile as a fresh install: it scheduled updates that were turned off, and the next change could replace saved settings. It now changes and downloads nothing until the settings can be read, says so in Settings and keeps trying.
- A settings file changes only the switches it names.
- The popup acts only on the page in its own window, and says when it isn't available. Firefox for Android still finds the page behind the popup.
- Settings and the privacy policy say what turning daily updates off does: every list stays at the copy it has.

## 0.4.1 · December 21, 2026

Hardening from a security review. The Chromium build already works this way.

- Continue anyway on the malware warning is accepted only from the warning page itself, as the page in a tab. Before, any Fari Guard page could ask for it. It still skips only the warning, so nothing else was exposed.
- The warning page removes its buttons when another site shows it in a frame.
- Element hiding: a selector Firefox rejects skips only its own rule. Before, it stopped every later text, attribute and removal rule on that page.

## 0.4.0 · December 20, 2026

- Firefox for Android. Fari Guard runs on Firefox for Android 142 or later, from the same Mozilla listing.
  - The popup fills the screen on a phone.
  - Settings shows its sections as a row you can scroll.
  - Hide an element works by touch: tap what you want gone, then Hide, Larger or Cancel.
- On Android, Firefox doesn't say whether a request is third party or from a private tab. Fari Guard works out third party from the site and request domains, and gets privacy from the tab. Until it knows a tab isn't private, it treats the tab as private.
- A test installs Fari Guard in the current Firefox for Android on an emulator and checks that it blocks.

## 0.3.9 · December 20, 2026

A stability release, from an outside review of 0.3.8.

- Settings: a switch saves only itself. Before, flipping one while Settings was still loading could save empty block and allow lists and turn other switches off. Switches now wait until Settings has loaded, and unsaved edits in the domain lists stay put.
- Startup: if Firefox can't read or write the extension's storage, the built-in lists still protect. Before, a failed save during the 0.3.8 upgrade could leave filtering off while Settings showed full list counts.
- Update all and the daily check: one list that can't be read no longer stops the others from updating. Nothing is rebuilt when no list changed, and the malware list downloads once per check, also when the domain list fails.
- A downloaded list older than the copy in use is never applied, using EasyList's version or AdGuard's update time.
- Off on a site that follows a domain-wide profile starts with that site only, like everywhere else.
- Fix this site: a trial keeps working through a step on another site, such as a login or payment page, and an ended trial can still be kept for 10 minutes.
- The marker on hidden sponsored items is different in every tab, so pages in a private and a normal window can't compare it.
- Settings: Save settings and Load settings file wait until Settings has loaded. If it can't load, Settings says so and offers Try again instead of saving defaults. A loaded settings file is a preview until you choose Save settings or Discard. A slow reply never flips back a switch you changed again.
- Update all says which lists couldn't be updated, also on their rows, and no longer calls that up to date. A running daily check stops before its next download once you turn daily checks off. Updating a list, or the domain list, that hasn't changed saves and rebuilds nothing.
- EasyList and EasyPrivacy downloads must carry their exact title.
- Use built-in list restores the domain list only. A newer malware list stays.
- Continue anyway on the malware warning skips only the warning. Link cleaning and filters still run on that site.
- Private windows: every control on the Protection tab is read-only, Custom's checkboxes included.
- Filter lists: a group you close stays closed, and the "No list matches" message follows each search.
- Releases happen only from main, and stop if the version's tag points at another commit. The list refresher refuses redirects, checks the malware list as the extension does, never writes an older copy, and writes nothing unless every list passes.
- Fix this site: the note under the time picker has room to breathe.

## 0.3.8 · December 20, 2026

- A new look for the popup and Settings. Site profiles are buttons, each with a shield that fills with its strength. Settings has a sidebar with one section at a time and a colour for each section, and switches save right away.
- 23 optional filter lists instead of 3, grouped like other blockers: ads, privacy, cookie notices, social widgets, annoyances, and regions and languages. Search finds a list by name. Each list shows how many of its rules are in use.
- **Update all lists** downloads every list that is on and rebuilds the filters once. Daily checks do the same.
- Georgian filters have their own switch under Regions and languages.
- Daily list updates are on by default, including for people updating from an earlier version, once. Fari Guard then refreshes HaGeZi, the malware list and every list that is on about once a day. Turn **Check daily for list updates** off in Settings to keep the built-in copies, and that choice stays.

## 0.3.7 · December 20, 2026

- A real Georgian list. The Georgian filters moved into their own file, `extension/georgian.txt`, and now cover the Georgian movie sites mykadri (every domain), kinolab, mykino and mondostudio: pre-roll players, ad images, casino banners, the mykino age-warning overlay, and ad, casino and tracking domains such as asvla, statline and 7kprtners. They are on by default, including for people updating from an earlier version, once. Turn them off in Settings → Personal rules and Georgian filters, and that choice stays.
- uBlock Origin's `site##selector:style(…)` syntax works, with the same limits as `#$#`. `visibility: visible` is allowed in those rules. One EasyPrivacy page fix that Fari Guard used to skip now applies.
- Faster start. Building the filters from the built-in lists takes about 20% less time, and loading HaGeZi's domain list about 40% less, so requests at Firefox start wait roughly 15% less. The same rules match the same requests as before: a comparison of 221,712 requests and 8,729 sites gave identical results.
- The EasyList Cookie List is available in Settings → Additional filters, off by default. It hides cookie consent banners and overlays without answering them. Enabling it downloads the list from secure.fanboy.co.nz, the EasyList author's site.
- Malware protection. A built-in list of known malware sites from abuse.ch URLhaus, published by malware-filter, shows a warning page before one opens, with Go back and Continue anyway. Continue anyway applies to that site in that tab only and is not saved. Scripts, frames, popups and downloads from listed sites are blocked on every page. Domains also cover their subdomains, and IP addresses match exactly. Personal allow rules, site exceptions and Off still win, and Settings has a switch. The list changes every few hours, so checking for updates and daily checks refresh it from malware-filter.gitlab.io. The packaged copy is recorded in NOTICE.md.
- Private windows are protected. Firefox asks each person to allow this: open about:addons, choose Fari Guard and set Run in Private Windows to Allow. Settings shows whether it is allowed. In private windows Fari Guard blocks, hides elements, closes popups and lets you test a blocked service as usual, but writes nothing to disk: the request list, counters and tests stay in memory and go when the tab closes. Site profiles, kept exceptions and hidden elements can only be saved from a normal window, and DNS alias checks don't run there.

## 0.3.6 · December 19, 2026

- Faster page loads with the built-in lists. Element hiding now uses two stylesheets: one generic sheet, built once per filter update with the same text on every site, and a small sheet for the current site. Fari Guard's own work per page load dropped from about 2.4 ms to 0.2 ms, and pages no longer receive the full selector list (about 170 KB) through extension messaging. Firefox can reuse the parsed generic sheet when pages share a process.
- Hidden-element selectors containing CSS comment markers or backslashes are rejected.
- The built-in list refresh workflow no longer keeps a write token in git config while the download and tests run. Only the final push receives it.
- The Stage 4 comparison runs only when asked: once for a commit whose message starts with `[compare]`, or from the Actions tab. A `[compare]` pull request title used to repeat it on every push. Standard checks no longer run twice for each pull request push.
- The Stage 4 comparison no longer runs a separate "lists updated" profile. It duplicated the default once the lists were built in, and dropping it shortens each run by about a quarter.
- EasyList and EasyPrivacy are built in and on by default, as uBlock Origin does. The copies ship inside the extension, so nothing is downloaded until you press **Update** or turn on daily checks. A downloaded copy replaces the built-in one only when it is newer, and an extension update with newer copies replaces an older download. Settings shows each list's version, with **Turn off** and an offline **Turn on**. Updating from an earlier version turns both lists on. Turn them off in Settings to keep the previous behaviour.
- Text-based hiding rules (`:has-text`, `:contains` and the Georgian label rules) now use one marker per browser session. Before, a page that asked for its rules before Firefox reported the navigation could mark elements that were never hidden.
- New original stand-in for gtag.js, the script Google Analytics 4 uses. Outbound links and forms that wait for `event_callback` keep working when it is blocked.
- Broader Google Publisher Tag stand-in: size mappings, lazy loading, privacy settings, slot targeting that reads back, `slotRenderEnded` events reporting empty slots, the publisher's collapse-empty-div choice and the older googletagservices.com address. Unfamiliar slot and service methods no longer throw.
- analytics.js stand-in supports custom global names (such as `__gaTracker`), named trackers, ready callbacks that receive a tracker, and `hitCallback` set with `ga('set', …)`.
- Tag Manager and gtag stand-ins follow a custom data layer name given in the `l` parameter.
- Choosing **Off** in the popup now starts with the current hostname only and warns before turning protection off for a whole domain. Other profiles still default to the whole domain.
- Page visits blocked by document filters appear in **Fix this site** on the page you were leaving, where they can be tested and kept like other services.
- `layout.js` is no longer injected into every page. It is only needed in the background.
- A Support section at the end of Settings links to fatherlab.dev/donate (Ko-fi or crypto). It opens only when clicked, sends nothing and unlocks nothing. The GitHub repository shows a Sponsor button with the same options.

## 0.3.5 · submitted to Mozilla Add-ons

- Request handling follows the committed page. Unloading pages and downloads no longer borrow the next site's profile.
- Element hiding uses user-origin CSS inserted by Firefox, which pages cannot remove or override.
- Matching list exceptions can override the bundled domain lists. First local stand-ins for analytics.js, gtm.js and gpt.js.
- Shared profiles for a registrable domain and its subdomains, with exact-host overrides.
- Saved exceptions can be switched to explicit blocks. Daily list updates keep their schedule across restarts.

## 0.3.4

- First GitHub release with a checksum-verified ZIP.
