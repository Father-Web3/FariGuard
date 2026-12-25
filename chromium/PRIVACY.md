# Privacy: Fari Guard for Chrome and Edge

Fari Guard collects nothing. It has no account, no analytics, no advertising and no remote code. Filtering runs on your computer.

## What runs where

The browser blocks requests itself, from rules Fari Guard gives it. Built-in rules come inside the extension. Rules from your settings, your filters and lists you download or add are made on your computer and stay in the browser. Fari Guard asks for access to normal websites so it can hide page elements, close pop-ups that open blocked sites, and count and list what was blocked on the page you're on. To hide ads inside frames, Fari Guard looks at the class names and IDs in them, on your computer, and keeps none of them. Browsers keep extensions off some pages, such as their own web stores and settings.

## What stays on your computer

- **Per-tab activity**: the blocked count, up to 120 blocked host and type pairs per tab with the filter or setting behind each, and Fix this site trials. For a new tab that opens blank or on a page of the same site, also which tab opened it, without any address: for 2.5 seconds, or up to 5 seconds after it shows. A click or a key press in it ends that at once, and nothing about it is kept. They live in the browser's session storage, which is kept in memory, and go when the tab or the browser closes. A new page in the tab starts a new list. Full addresses, query strings and page text are never saved. To find the filter behind a block, Fari Guard holds up to three addresses for each pair in its working memory. They go once the filter is found, with the page, or when the browser puts Fari Guard to sleep, usually after half a minute without work.
- **Your settings**: site and domain profiles, exceptions, hidden-element selectors (which can include page element IDs), Block and allow lists, My filters, lists you turned on or added by link, downloaded list copies with one earlier copy of each, and the language you choose. On a new install Fari Guard looks up your browser's language, on your computer, and opens its setup page in it. They are kept in the extension's local storage. Reset a site in Settings, or remove the extension, to delete them.
- **Private windows**: Fari Guard works there once you allow it on the browser's extension page. Nothing from a private window is saved, and site changes can only be saved from a normal window. A known malware site is stopped there too, with the browser's own error page: Chromium browsers don't show an extension's warning page in a private window.
- **Continue anyway** on the malware warning page applies to that site in that tab until the tab closes, and is not saved.

## When Fari Guard contacts other sites

The domain list, EasyList, EasyPrivacy, Fari List and the malware list come inside the extension, so protection works without contacting anyone.

- **Daily list checks** are on by default. About once a day Fari Guard downloads the lists that are on from their publishers: easylist.to (EasyList, EasyPrivacy), raw.githubusercontent.com (HaGeZi, Fari List and AdGuard's lists, including AdGuard's copies of Peter Lowe's and Fanboy's lists), secure.fanboy.co.nz (EasyList Cookie List) and malware-filter.gitlab.io (the malware list, unless malware protection is off). Turn off **Check daily for list updates** in Settings to contact no one. Lists already downloaded stay in use at the copy they have, and the rest use the built-in one. **Check for updates** and **Update all lists** then run only when you press them.
- **The setup page** opens once, after a new install, and downloads nothing until you press **Done**. Then the lists that are on and the ones you chose are downloaded from the same hosts. If you close the page, that first happens with the daily check.
- **Lists added by link** download from the address you enter, when you add them, when you press Update and with the daily check. Only HTTPS addresses are accepted, also after a redirect. A list from the internet can't redirect to an address on your computer or your own network.
- These downloads carry no cookies, no referrer, no page addresses, no browsing history and no settings. The list host sees normal connection details, such as your IP address.
- Filter lists are data. Fari Guard reads them with its own parser and never installs or runs code from them. A list can only pick one of the small functions inside Fari Guard and give it checked values.

The Support link in Settings opens fatherlab.dev/donate in a new tab only when you click it. Fari Guard sends nothing there.

## What is saved on websites

**Page fixes.** Filter lists can ask for small functions inside Fari Guard on the sites they name. Some of them save an answer on the site: a cookie, which goes when the browser closes unless it is set to reopen your last tabs, or a note in the site's own storage, which stays until you clear the site's data. Each is a plain word such as `true` or `rejected`, a small number or an empty value, the same for everyone, and says nothing about you. The site can read it, as it could if you had answered its notice yourself. The lists that do this most are AdGuard Cookie Notices and Fanboy's Annoyances, for cookie notices. About a third of these answers refuse or allow only what is needed. The others save a word such as `true` or `1`, which on some sites means that you saw the notice and on others that you accept. Fari Guard skips answers whose name speaks of age or of terms of use. It can't tell when a name says nothing about that. EasyPrivacy, on by default, saves such a word on seven sites. No function reads what a site has saved for anyone, or sends anything. In a private window the answers go with the window. To stop them, turn the list off, or set the site to **Off**, and clear the site's data.

## Reports

**Report a problem**, in the popup under Fix this site and in Settings, writes a report for GitHub and shows you all of it. It has Fari Guard's version, the browser with its version, the system, the names of the lists that are on and how many you added by link. From the popup it also has the site's profile and what was blocked on the page: host, type, how often, and the list and filter behind it. The site isn't named. Where its name is in a blocked host or a filter, the report says only that. The hosts that were blocked are in it, and they can hint at a site. The address of the page goes in only if you tick the box, without anything after a `?` or `#`. Your own filters, blocked domains and the names and addresses of lists you added stay out. Nothing is saved or sent until you click **Open on GitHub**. That opens github.com in a new tab with the text in the address, so GitHub receives it then. It becomes public when you submit it there.

## Exports

**Export settings** saves a file on your computer with what you set in Fari Guard: the switches, both domain lists, your saved sites with their profiles, exceptions and hidden items, My filters, the names of the filter lists that are on, the addresses and titles of lists you added by link, and the language. So it names sites you visit. It holds no list texts, no blocked requests and nothing from private windows. Fari Guard sends it nowhere. Look through it before you share it. In public GitHub issues, share only cleaned-up examples.

Loading such a file shows what it changes first. When you save, Fari Guard downloads the lists it turns on and doesn't have yet, from their publishers and from the addresses in the file.
