# Fari Guard

**A Firefox content blocker with per-site profiles and reversible exceptions.** Fari means shield in Georgian (ფარი). Independent, original JavaScript engine. No other extension, account, or build framework required.

**0.1.0 · Development preview · Firefox desktop 140+**  
The development build is unsigned. This project has no Mozilla store listing yet.

## Try it

1. [Download the source ZIP](https://github.com/Father-Web3/FariGuard/archive/refs/heads/main.zip) and extract it.
2. In Firefox, open `about:debugging#/runtime/this-firefox` and click **Load Temporary Add-on**.
3. Choose `extension/manifest.json` inside the extracted project. Reload any pages already open.
4. Open the extensions menu and pin Fari Guard. Click the shield to change the current site's profile.

Firefox unloads a temporary extension on restart. Temporary data may be lost. Use a separate test profile. Avoid running multiple blockers together when testing results.

## Choose a profile

| Profile | Behavior |
| --- | --- |
| Balanced | Block listed ad and tracker resources, selected ad paths and Firefox tracker matches. |
| Streaming | Add restrictions on third-party pings, beacons and plug-ins while leaving ordinary video frames available. |
| Strict | Add third-party script, frame, ping, beacon, object and strict tracker restrictions. |
| Maximum | Deny third-party resources by default. Expect breakage. |
| Custom | Choose additional third-party resource types to block. |
| Off | Suspend protections for an exact site hostname. |

**Fix this site** shows blocked hosts, reasons, request types and counts. Pick a service to test for 30 seconds, 5 minutes, 1 hour or the current tab on this site. Each test reloads the page. Keep the exception only if it works and you trust that service. The exception covers one destination hostname and resource type on one site. Only one trial runs at a time per tab. Expiry affects future requests. Reload to remove code that already ran.

**Hide an element** lets you click an unwanted element. Escape cancels. Undo hide removes the most recent rule on that site. Saved positions can change when a website redesigns its layout.

**Settings** manages custom domain lists, optional tracker-parameter cleaning, external fonts, popup handling, list updates, rollback and global settings import/export. Use one ASCII domain per line. The engine checks site exceptions first, then global allow rules, global blocks, bundled rules and profile restrictions. Allowing a domain can weaken protection.

## Limits

Fari Guard is an early independent implementation. The bundled HaGeZi Multi Light list contains 91,545 entries in this version. It is domain data, not a complete rule engine. Direct navigation is allowed. The popup control closes newly opened tabs matching known blocked destinations and can miss redirects. It can also close a deliberate click. First-party ads, in-stream video ads, anti-blocker detection and cookie consent flows are not universally handled. There is no guaranteed fingerprinting prevention or claim of superiority over other blockers. Link cleaning is opt-in and can break unusual signed links.

## Build and update

Run from the repository root with Node 20+ and Python 3.9+.

```sh
node --test tests/*.test.js
python3 build.py
```

Load `dist/FariGuard.zip` as a temporary add-on or select the unpacked manifest. The build uses the Python standard library. The Firefox integration test additionally uses Selenium, Firefox and geckodriver. See [contributing](CONTRIBUTING.md) for the workflow.

To get a new development version, pull the latest commit and reload the extension in Firefox. **GitHub changes do not automatically install code in browsers.** A stable release needs Mozilla signing. Maintainers should keep the same ID, increment the version in both manifests and submit reviewed builds to Mozilla Add-ons for hosted updates.

[Privacy](PRIVACY.md) · [Report an issue](https://github.com/Father-Web3/FariGuard/issues) · [GPLv3](LICENSE) · [Data attribution](extension/NOTICE.md)
