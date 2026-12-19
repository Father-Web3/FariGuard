# Stage 3.5 · Global real-world Firefox testing

[Baseline results and follow-up observations](GLOBAL-RESULTS.md) · [Per-site data](tests/global-baseline.csv)

Stage 3 measured filter compatibility. This phase checks what happens when Firefox opens public sites. The first pass compares a clean browser with the packaged Fari Guard defaults. The [panel](tests/sites.txt) contains 550 distinct hostnames in 11 equally sized groups. It is a curated sample. Sites serve audiences around the world, but GitHub runners do not reproduce browsing from each country.

[Batch 1 blocking effectiveness results](EFFECTIVENESS.md) · [Batch 2 video playback](VIDEO.md)

## December 19 regression

The [combined run](https://github.com/Father-Web3/FariGuard/actions/runs/50417257574) covered blocking effectiveness, video playback, local fixtures and public interactions on 0.3.4. The [interaction job](https://github.com/Father-Web3/FariGuard/actions/runs/50417257574/job/155558346134) passed all five tasks. Stack Overflow showed a challenge or HTTP error in the protected profile at 1.5 seconds. At 6.5 seconds both profiles displayed 119 links and passed the page comparison. The test waited for normal page updates without interacting with the challenge. NHL and Correio Braziliense passed the late comparison too.

The [expanded verification job](https://github.com/Father-Web3/FariGuard/actions/runs/50417460007/job/155559031206) passed 75 JavaScript and 16 Python tests, plus Firefox installation and local functionality checks. The public video jobs report unresolved controls separately. The combined workflow did not pass overall.

## Batch 3 · Interactive compatibility

**Batch 3 complete.** Five of five paired public tasks passed on [Firefox 162](https://github.com/Father-Web3/FariGuard/actions/runs/50410308922/job/155534789907). The [local checks](https://github.com/Father-Web3/FariGuard/actions/runs/50410308922/job/155534789494) passed with and without Fari Guard 0.3.4. The [strict rerun](https://github.com/Father-Web3/FariGuard/actions/runs/50411170377/job/155537688771) passed all five again after increasing the navigation timeout from 12 to 30 seconds in both profiles. The [same build passed local verification](https://github.com/Father-Web3/FariGuard/actions/runs/50411170377/job/155537688363). An earlier Wikipedia timeout in both profiles exposed a test selector that missed relative links. The check now resolves the link, clicks it and requires article text and a heading on the destination page.

[Firefox checks](https://github.com/Father-Web3/FariGuard/actions/workflows/check.yml) runs a local interaction fixture in the standard verification job. Select **interactions** or push to main with `[interactions]` to run the public comparison alongside it. The batch and full suites include both. See [the original run](https://github.com/Father-Web3/FariGuard/actions/runs/50320433992).

- The local test uses synthetic credentials on loopback, declines an optional cookie and verifies persistence, registers a mock user, checks rejected and accepted logins, searches a catalog, updates a basket, validates a delivery field and stops at checkout review. It expands replies and checks that a bookmark survives reload. A legitimate script and an editorial element must survive while a similarly named ad is blocked.
- Two cross-origin test frames simulate verification and payment callbacks. These checks cover iframe loading, message handling and button state. They cannot establish compatibility with a specific CAPTCHA provider, bank or payment processor.
- Five public tasks cover a fixed Python search, OpenStreetMap zoom, displaying the GitHub login form without entering data, Wikipedia navigation and opening a Hacker News discussion. No public account creation, sign-in, comment, checkout or CAPTCHA solving is performed.
- Each public task runs once in clean Firefox and once with the default build. A failed control is inconclusive. If only the protected visit fails, the comparison flags it for review. GitHub Actions requires all five pairs to pass. A separate diagnostic compares visible link counts and content markers on NHL, Stack Overflow and Correio Braziliense at 1.5 and 6.5 seconds after navigation. It cannot turn a failed interaction into a pass.

Run `python3 build.py`, then `python3 tests/interaction.py` for loopback and `python3 tests/interaction.py --live --strict` for the public tasks. Use the same Firefox and Selenium setup as the homepage panel.

## How the homepage checks work

- Each group contributes 50 homepages. Groups include social, streaming and media, news, shopping, technology, search and reference, four regional groups and ad-supported sites. Georgia contributes five sites.
- Twenty jobs distribute the panel across isolated Firefox processes. Each batch uses separate clean profiles for each configuration, visits the same hosts in the same order, and rotates which configuration runs first. Profiles restart after at most seven sites. Cookies can persist within a batch. No accounts, searches, form submissions or ad clicks are used.
- Firefox runs headless at 1440 × 960 with notifications and autoplay restricted. The test samples the page 1.5 seconds after eager navigation with a 12-second navigation timeout. It records aggregate page signals. Page text, cookies, full request URLs and off-panel destinations stay out of the report.
- Controls need a successful HTTP response on the expected host or its www variant, no detected challenge and visible content or navigation. A missing or unreliable control is inconclusive. A lost marker, change of accepted hostname, failed page or loss of more than 75% of visible links on a link-rich control requires review. The link sample covers the first 150 anchors.
- The test compares generic homepage signals. A pass does not demonstrate successful video playback, checkout, login, ad removal, tracker blocking or anti-adblock handling. Dynamic pages and consent screens can change between visits. Treat differences as candidates for reproduction.

## Reproduce

Run [Global Firefox compatibility](https://github.com/Father-Web3/FariGuard/actions/workflows/global.yml) manually or include `[global]` in a push to main. Select the recheck option for the saved follow-up subset. A green workflow means the runner completed and the input was accounted for. Review the report separately.

For a local run, use Firefox, geckodriver, Python and Selenium 4.35.0. The full panel contacts every listed host twice. Add `--limit 5` for a quick smoke test. The report intentionally rejects incomplete panel logs, duplicate sites and mixed Firefox versions within a shard. Timing results are separated by browser version.

```sh
python3 build.py
python3 tests/global_firefox.py > global.log
python3 tests/global_report.py global.log --review-file review.txt
python3 tests/global_firefox.py --subset review.txt --reverse > followup.log
python3 tests/global_report.py --subset review.txt followup.log
```

Run the last two commands only for a nonempty review queue. For an exact order reversal use the same subset, shard count and shard index on both runs. Selecting a smaller subset changes batch composition.

## Before Stage 4

1. Account for every host, report usable controls separately, and reproduce flagged differences. Confirm suspected breakage using the exact affected feature, a clean profile and Fari Guard enabled and disabled. Add a regression fixture for confirmed bugs.
2. Exercise site-specific features such as search results, playback, navigation and product pages. Measure ads, trackers and page breakage separately. Include the optional full-list configuration.
3. Compare with uBlock Origin, AdGuard and Ghostery using the same sites and Firefox build. Supply trusted, version-pinned local XPIs using `--ubo`, `--adguard` and `--ghostery` on the same run. The runner logs SHA-256 fingerprints, installs each add-on separately and records one clean control. Use `--candidate ubo`, `--candidate adguard` or `--candidate ghostery` when generating each report. Verify initialization, first-run consent and list readiness before drawing conclusions. The default CI job installs only Fari Guard.
4. Repeat timing measurements and report their variability. Keep the Stage 3 parser and behavior gates in place. Publish unresolved results before deciding whether to close Stage 3.5.
