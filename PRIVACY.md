# Privacy

Fari Guard adds no analytics, remote code or advertising. Filtering runs on-device. The extension needs broad access to normal websites to inspect and cancel requests, see new navigation targets and hide elements. It does not run in private windows. Firefox restricts extensions on some privileged pages.

Current page counters, up to 120 blocked host/type combinations per tab and temporary exceptions stay in memory. A committed top-level navigation resets the page log. Closing the tab clears its in-memory data. The log does not retain query strings or page text. Saved hostname and shared domain profiles, exceptions, element selectors, global rules and downloaded domain data use local Firefox extension storage. Element selectors can include page element IDs. Reset individual sites in Settings or remove the extension to clear its local data.

The domain list, EasyList and EasyPrivacy are included in the extension, so protection works without contacting anyone. Optional updates for HaGeZi and optional AdGuard regional subscriptions contact raw.githubusercontent.com. Updating EasyList or EasyPrivacy, by pressing **Update** or turning on daily checks, contacts easylist.to. These HTTPS downloads omit cookies and the referrer. The selected hosts receive normal connection metadata such as the IP address. Enabled subscriptions and personal filters are stored locally. Remove subscriptions and clear the personal filter editor to delete them. No page URL, browsing history or extension settings are sent with that request. Daily checks are disabled by default. Updating filter data does not install executable code.

The DNS permission allows an optional alias check. When enabled, Firefox may send the hostname of a same-site resource to its configured DNS resolver. Results are cached in memory for up to five minutes. The check is disabled by default. Avoid enabling it if extra DNS requests could interfere with proxy privacy. The redirect check temporarily retains a destination hostname and request ID for matching the next navigation.

The Support link in Settings opens fatherlab.dev/donate in a new tab only when you click it. Fari Guard sends nothing to that site.

Export saves global settings and custom domain lists in a local file. Check it before sharing. Only share sanitized examples in public GitHub issues.
