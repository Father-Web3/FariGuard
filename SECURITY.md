# Security policy

## Supported versions

Security fixes go into the latest release and the `main` branch. Older versions are not patched, so update to the latest version from [Releases](https://github.com/Father-Web3/FariGuard/releases/latest) or your browser's add-on store. This covers both builds, for Firefox and for Chrome and Edge.

## Reporting a vulnerability

Please report security problems privately, not in a public issue:

- **Preferred:** [report a vulnerability](https://github.com/Father-Web3/FariGuard/security/advisories/new) through GitHub's private reporting.
- **Or email** owner@fatherlab.dev with "Fari Guard security" in the subject.

Include the versions of Fari Guard and of your browser, what an attacker can do, and the steps or a small test page that shows it. Don't include real account details, tokens or browsing data.

You should get a reply within a week. Once a fix is released, the report can be published as a GitHub security advisory, with credit if you want it.

## In scope

- Code in `extension/` (Firefox) and `chromium/src/` (Chrome and Edge): a web page reaching privileged extension actions, script or style injection, settings or saved data that can be changed from a page, or blocking that a page can switch off.
- List handling: a filter list that makes the extension run code, read data it shouldn't, or stop working.
- Downloads: list updates that can be redirected, tampered with or made to send browsing data.
- The release and list-refresh workflows in `.github/workflows/`.

## Not security issues

An ad or tracker that isn't blocked, or a site that breaks, is a normal [issue](https://github.com/Father-Web3/FariGuard/issues). Problems inside EasyList, EasyPrivacy, HaGeZi or AdGuard lists belong with those list maintainers. Problems inside Fari List go to [its repository](https://github.com/Father-Web3/fari-list/issues).
