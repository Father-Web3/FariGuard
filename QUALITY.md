# Firefox quality report

## 0.3.5 development check · December 19

The [Firefox 162 run](https://github.com/Father-Web3/FariGuard/actions/runs/50419268122) tested [8c41505](https://github.com/Father-Web3/FariGuard/commit/8c415057cbad43685c5492710bf22bf92794932c) against the existing benchmark baseline. The four lists supplied 161,980 active rules out of 163,514 applicable to Firefox (99.062%). Including 2,178 known inactive entries gives 97.76%. These figures measure parser coverage. They cannot establish blocking effectiveness.

| Measurement | Benchmark baseline | Development |
| --- | ---: | ---: |
| Node compile time | 475.74 ms | 490.82 ms |
| Node heap | 36.05 MiB | 36.92 MiB |
| Synthetic median / request | 4.57 µs | 4.97 µs |
| Synthetic p95 / request | 5.57 µs | 5.94 µs |
| Firefox replay median / request | 14.47 µs | 14.47 µs |
| Firefox replay p95 / request | 14.97 µs | 17.47 µs |

The Firefox replay saw zero decision changes among 334 requests from eight sites. The p95 increased in this sample. Timing figures are batch averages per request from a single run. Repeat before drawing conclusions about browsing speed. The Firefox fixture included an inline important display declaration on the ad element.

### Follow-up after limiting script URL parsing

The [final Firefox run](https://github.com/Father-Web3/FariGuard/actions/runs/50419725957) passed the quality and verification jobs for [d0aa880](https://github.com/Father-Web3/FariGuard/commit/d0aa880eb1477736ca942c78d7132f6289c8b5b0). Firefox-applicable coverage remained 99.062%. All 82 JavaScript and 16 Python tests passed, along with the browser fixtures. The Firefox replay matched all 336 decisions across eight sites. The median moved from 18.85 to 19.35 µs and p95 from 19.35 to 19.84 µs. The replay samples differ between runs.

Five separate local Node comparisons used the released 0.3.4 engine and cached EasyList, Turkish and Russian lists. All 1,000 decisions matched on each run. The median of the five p95 batch figures was 3.28 µs for 0.3.4 and 3.09 µs for the development build. This smaller offline workload and the live Firefox comparison have different baselines and cannot establish a universal speedup.

## Stage 3 complete · 0.3.4

[Firefox quality run](https://github.com/Father-Web3/FariGuard/actions/runs/50208362626) · [Installation and behavior tests](https://github.com/Father-Web3/FariGuard/actions/runs/50208362568) · [Tested source](https://github.com/Father-Web3/FariGuard/commit/150c3181a905095d07a70ae67ac117ccf502719f)

**99.062% of Firefox-applicable rules compiled.** Stage 3 requires at least 99% on this measure plus passing behavior tests. Version 0.3.4 compiled 883 additional rules on the same four subscriptions. It adds bounded layout changes, text label traversal, class and attribute cleanup, DNS masks and fixed local responses. No new permissions are required.

| Scope | Compiled | Denominator | Acceptance |
| --- | ---: | ---: | ---: |
| Firefox-applicable rules | 161,654 | 163,184 | 99.062% |
| Historical measure including inactive branches | 161,654 | 165,360 | 97.759% |
| Estimated Firefox network subset | 121,935 | 122,400 | 99.62% |

The quality job checks the unrounded Firefox score. It excludes only 2,176 known inactive lines from the historical denominator. Unknown conditions remain in scope. Both measures count exceptions and opt-in rules. Duplicate, cancelled and cancellation lines are tracked separately. The remaining 1,530 applicable skips include unsupported scriptlets, procedural selectors and network modifiers. These scores measure parser acceptance. Actual ad removal varies by site and settings.

| Subscription | 0.3.3 compiled | 0.3.4 compiled | Skipped | Known inactive |
| --- | ---: | ---: | ---: | ---: |
| EasyList | 82,333 | 82,393 | 206 | 0 |
| EasyPrivacy | 56,943 | 57,000 | 80 | 0 |
| Turkish | 5,503 | 5,717 | 882 | 450 |
| Russian | 15,992 | 16,544 | 2,538 | 1,726 |

### Behavior and performance

All 72 automated tests passed. A temporary Firefox installation checked local script substitution without a server hit, site-specific layout changes, element removal, class cleanup, label traversal, navigation exceptions, dynamic Georgian text and icon decoding.

Civil Georgia, Publika, Wikipedia, Python, MDN, Hacker News and The Guardian showed the expected content in clean, default and four-list Firefox 162 profiles. 1TV Georgia was inconclusive in all three profiles, including the clean control. No live request in this sample used a local substitute. The controlled script fixture exercised that path.

Firefox replayed 340 requests from 8 sites with zero decision changes. Both builds blocked 25 requests. The updated replay also distinguishes local responses from blocks and allows. The separate Node.js workload returned identical hashes for 1,000 decisions.

| Same-input comparison | 0.3.3 | 0.3.4 |
| --- | ---: | ---: |
| Firefox list compilation | 476 ms | 426 ms |
| Firefox median batch time per request | 20.1 µs | 20.1 µs |
| Firefox 95th percentile batch time per request | 20.59 µs | 21.08 µs |
| Node.js estimated retained heap | 36.03 MiB | 36.91 MiB |
| Node.js median batch time per request | 6.19 µs | 6.45 µs |

Timing varies with runner and traffic. Firefox replay measures the decision function and excludes page rendering, network latency and initial suffix table loading. The separate Node.js heap estimate includes suffix data.

## Previous Stage 3 progress · 0.3.3

The original overall target was still open in 0.3.3. The [live Firefox comparison](https://github.com/Father-Web3/FariGuard/actions/runs/50205447447) measured 97.225% acceptance across the four optional lists. Version 0.3.3 compiled 1,850 more rules than 0.3.2 on the same inputs. It adds internationalized domain names, entity matching with a local Public Suffix List, more scoped layout fixes and nested label checks. Explicit document blocking requires a separate opt-in. The extension ID and permissions are unchanged.

| Scope | Compiled | Denominator | Acceptance |
| --- | ---: | ---: | ---: |
| All four lists, historical measure | 160,767 | 165,356 | 97.225% |
| Firefox-applicable lines | 160,767 | 163,180 | 98.521% |
| Firefox network rules only | 121,681 | 122,396 | 99.416% |

The historical denominator includes 2,176 lines in known inactive branches. Activating all other skipped rules would yield at most 98.68% on this snapshot. Enabling rules intended for another platform would violate their conditions. The Firefox-specific measure excludes only known inactive lines and keeps unknown conditions in scope. It would take 782 more accepted lines to reach 99% even on that narrower measure at a fixed denominator.

Network coverage estimates the subset that controls requests. It excludes recognized cosmetic, scriptlet and HTML operators from skipped lines. It does not replace the overall target. Counts include exceptions and 614 opt-in document rules. Duplicate, cancelled and cancellation lines are reported separately. None of these measurements establish what fraction of ads disappeared.

| List | 0.3.2 compiled | 0.3.3 compiled | Skipped | Known inactive |
| --- | ---: | ---: | ---: | ---: |
| EasyList | 81,358 | 82,329 | 266 | 0 |
| EasyPrivacy | 56,889 | 56,943 | 137 | 0 |
| Turkish | 5,222 | 5,503 | 1,096 | 450 |
| Russian | 15,448 | 15,992 | 3,090 | 1,726 |

### Regression checks

The [installation run](https://github.com/Father-Web3/FariGuard/actions/runs/50205447504) covered 67 automated tests and a temporary Firefox installation. The browser decoded both icons, checked that a promoted card reappeared after a label change, and reported the cancellation of an explicitly blocked navigation. The allowed navigation before and after the block reached the test server.

| Same-input comparison | 0.3.2 | 0.3.3 |
| --- | ---: | ---: |
| Firefox four-list compilation | 588 ms | 578 ms |
| Firefox median batch time per request | 19.9 µs | 20.9 µs |
| Firefox 95th percentile batch time per request | 22.39 µs | 22.89 µs |
| Node.js estimated retained heap | 33.56 MiB | 35.52 MiB |
| Node.js median batch time per request | 6.4 µs | 7.2 µs |

Firefox replayed 335 requests with 0 changed decisions. The two builds blocked 26 and 26 requests respectively. The Node.js test returned identical hashes across 1,000 synthetic decisions. Firefox times omit page rendering, network delays and initial loading of the bundled suffix table. The Node.js measurement includes suffix initialization. Measurements vary with runner and traffic. An [earlier run](https://github.com/Father-Web3/FariGuard/actions/runs/50150118867) measured 18.84 µs against 19.81 µs in Firefox before the lookup optimization.

The latest Firefox 162 replay was about 5% slower at the median and used about 2 MiB more retained heap in the separate Node.js test. Keep that overhead visible when evaluating further syntax support.

Civil Georgia, Wikipedia, Python, MDN, Hacker News and The Guardian passed all three profiles. 1TV Georgia returned HTTP 403 in every profile. The [preceding run](https://github.com/Father-Web3/FariGuard/actions/runs/50205127479) lost the Publika marker in the full-list profile. On the diagnostic rerun of the identical ZIP, the control instead reached an HTTP 403 on a different host and both extension profiles passed. Keep both sites marked inconclusive. The test still fails when an extension profile loses a marker present in its control.

Remaining work includes unsupported cosmetic declarations, procedural selectors, scriptlets and network modifiers. Keep untrusted JavaScript disabled. Require behavioral tests for each new operation.

## Previous Stage 3 preview · 0.3.2

[Preview 0.3.2](https://github.com/Father-Web3/FariGuard/commit/d6510c33bb489878f70fc7dfd0d7f0f518a6972d) reached **96.10% filter acceptance**, up from 95.90% for 0.3.1 on the same inputs. Stage 3 remains open against the 99% target. The preview is unsigned. The Firefox ID and permissions are unchanged.

The [live comparison](https://github.com/Father-Web3/FariGuard/actions/runs/50147002583) compiled four lists in Firefox 162.0 using both engines. The new parser accepts escaped punctuation in utility classes, quoted attribute values containing @, and five additional site-scoped styling operations. An exception cancels only the corresponding operation. The content script generates the declarations from local constants.

| List | 0.3.1 active | 0.3.2 active | 0.3.1 skipped | 0.3.2 skipped |
| --- | ---: | ---: | ---: | ---: |
| EasyList | 81,140 | 81,258 | 1,355 | 1,237 |
| EasyPrivacy | 56,889 | 56,889 | 191 | 191 |
| Turkish | 5,177 | 5,222 | 1,422 | 1,377 |
| Russian | 15,283 | 15,448 | 3,803 | 3,637 |
| Combined | 158,489 | 158,817 | 6,771 | 6,442 |

Acceptance counts active rules, including exceptions, divided by active plus skipped lines. Duplicates, disabled filters and cancellation directives are tracked separately. The 6,442 skips include 2,176 lines in inactive or unknown conditional branches. Even perfect handling of the other skipped rules would fall short of 99% on these inputs if all these branches stayed inactive. Keep the historical measure and report platform-specific gaps separately. This measure cannot tell us what percentage of ads disappeared.

### Performance and site checks

Simple host rules share immutable decisions within each list. Only collisions need arrays. The URL matcher uses numeric keys for three-character ASCII sequences and keeps string keys for Unicode.

| Measurement | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Firefox four-list compilation | 670 ms | 632 ms |
| Firefox median batch time per request | 35.06 µs | 26.42 µs |
| Firefox 95th percentile batch time per request | 41.31 µs | 29.78 µs |
| Node.js 24 estimated retained index heap | 69.08 MiB | 33.13 MiB |
| Node.js 24 median batch time per request | 11.20 µs | 7.45 µs |

Firefox replayed 347 requests from eight public sites. Both engines blocked the same 25, with zero changed decisions. The separate synthetic Node.js workload produced identical decision hashes for 1,000 requests. Heap estimates measure the index in Node.js only. Timings are from one run and exclude page loading, network waits and DOM work.

Civil Georgia, Publika, Wikipedia, Python, MDN, Hacker News and The Guardian showed the expected content and links in all three profiles. The 1TV Georgia control and both extension profiles showed two links and no matching navigation element. That check remains inconclusive. The site checks cover basic visibility only.

The [installation checks](https://github.com/Father-Web3/FariGuard/actions/runs/50147002694) passed 58 automated tests and a temporary installation in Firefox 161.0. The browser decoded both shield icons and verified spacing exceptions, escaped selectors, changing Georgian labels and network filtering. The opt-in Georgian pack compiled all 14 rules separately from the four-list comparison.

Next, investigate unsupported site exceptions, expand Georgian page interactions and repeat measurements on stable inputs. Keep third-party code and arbitrary style declarations disabled.

## Previous Stage 3 preview · 0.3.1

Stage 3 is open. Stage 4 remains on hold. The [Firefox comparison](https://github.com/Father-Web3/FariGuard/actions/runs/50145063568) measured 95.90% acceptance against the 99% target. That is active rules divided by active plus skipped lines across the four optional lists. Duplicates, cancelled rules and cancellation directives are counted separately. Acceptance does not measure ad removal.

Both engines compiled the same inputs in Firefox 161.0. The last column is a subset of skipped lines. It includes branches for other platforms and unrecognized conditions. Treating those lines consistently avoids rewarding the engine for simply relabeling skipped rules.

| Optional list | 0.3.0 active | 0.3.1 active | 0.3.0 skipped | 0.3.1 skipped | Inactive conditions |
| --- | ---: | ---: | ---: | ---: | ---: |
| EasyList | 80,998 | 81,138 | 1,495 | 1,355 | 0 |
| EasyPrivacy | 56,889 | 56,889 | 191 | 191 | 0 |
| Turkish | 5,167 | 5,177 | 1,432 | 1,422 | 450 |
| Russian | 15,238 | 15,283 | 3,848 | 3,803 | 1,726 |
| Combined | 158,292 | 158,487 | 6,966 | 6,771 | 2,176 |

The [automated checks](https://github.com/Father-Web3/FariGuard/actions/runs/50145063744) cover 52 tests and a temporary Firefox installation. Eight fixed reference patterns were compared with the bounded matcher on 4,928 generated inputs. Separate checks cover unknown conditions, upgrade recovery, link auditing attributes and changing Georgian labels. The opt-in Georgian pack compiled 3 network and 11 cosmetic rules. It is separate from the four-list totals.

The public-page smoke test used fresh profiles with no extension, default protection, and four optional lists plus Georgian protection. Seven of eight sites showed the required element and navigation links in every profile. Civil Georgia and Publika passed. The 1TV control and both extension profiles returned only two links and no matching navigation element, so the 1TV result is inconclusive.

The four-list matcher replay covered 342 requests from these visits. Both engines made the same decisions and blocked 25 requests. The median batch time per request went from 30.7 to 31.68 µs. The 95th percentile went from 33.14 to 33.63 µs. This comparison excludes network time and DOM scanning. A [prior run](https://github.com/Father-Web3/FariGuard/actions/runs/50144588559) measured 29.73 to 39.47 µs at the 95th percentile. Keep monitoring tail latency on stable inputs before making any speed claim.

### Open work

Investigate unsupported exceptions and region-specific rules. Keep arbitrary list code disabled. Broader pattern support, procedural selectors and fixed local operations need their own failure cases. Expand controlled Georgian fixtures and verify site functionality beyond page markers before competitive testing.

## Previous Stage 3 preview · 0.3.0

Stage 2 finished with a [navigation and download safety pass](https://github.com/Father-Web3/FariGuard/actions/runs/50141799205). Ordinary resource rules no longer close tabs or block top-level redirects. Base-list updates enforce the transfer size limit as the response is read, including when the server omits a length header.

The [first Stage 3 build](https://github.com/Father-Web3/FariGuard/commit/eb270662912f7c8330ea1f6a0b760feb3af41aeb) adds site-scoped destination exclusions, selective domain cancellation, and additional Firefox-native hiding rules and exceptions. The permission set and add-on ID are unchanged. This is an unsigned development build.

The [controlled Firefox comparison](https://github.com/Father-Web3/FariGuard/actions/runs/50142861904) ran Stage 2 (`7634c19`) and Stage 3 against the same four lists in Firefox 161.0. Both versions applied Firefox's native selector checks. Active counts include exceptions and describe parser acceptance. They cannot establish the percentage of ads blocked.

| List | Stage 2 active | Stage 3 active | Stage 2 skipped | Stage 3 skipped |
| --- | ---: | ---: | ---: | ---: |
| EasyList | 80,764 | 80,996 | 1,727 | 1,495 |
| EasyPrivacy | 56,889 | 56,889 | 191 | 191 |
| Turkish | 4,777 | 5,167 | 1,822 | 1,432 |
| Russian | 14,102 | 15,238 | 4,985 | 3,848 |
| Combined | 156,532 | 158,290 | 8,725 | 6,966 |

All 15 public-page checks passed. Both versions made the same decisions on all 201 subresource requests observed across five sites and blocked 11 of them. Median processing time was 27.36 µs per request for both engines. The 95th percentile of batch averages fell from 29.85 to 29.35 µs. Run-to-run timings vary. The page checks and timing method are described below.

The [first comparison](https://github.com/Father-Web3/FariGuard/actions/runs/50142470757) found higher Node heap use for the optional index (66.86 to 68.63 MiB) and a slower single Node compilation (688 to 754 ms). Firefox compilation took 776 and 756 ms respectively. The second comparison measured the same heap increase, with Node compilation rising from 607 to 627 ms and Firefox compilation falling from 607 to 575 ms. Track these costs as rule coverage grows.

The [41 automated tests](https://github.com/Father-Web3/FariGuard/actions/runs/50142861810) cover a matrix of 7,200 decisions across four-site scopes, resource types, rule orders, blocks and exceptions. The disposable Firefox test checks native selectors, exceptions, allowed content, and rejection of extra CSS declarations. Neither the test scripts nor downloaded subscriptions are bundled.

### Issues identified in 0.3.0

- Audit unsupported exceptions and site breakage before adding broader matching. The benchmark groups skipped lines by approximate syntax family. Conditional sections, scriptlets and arbitrary styling remain substantial gaps.
- Keep unsupported filters inactive. Design bounded pattern matching and explicitly reviewed local operations before expanding regular expression or procedural support. Never execute downloaded code.
- Extend regional fixtures and measure on a larger set of sites. Playback, sign-in, checkout and head-to-head comparisons with other blockers are still outstanding.

## Historical Stage 2 measurements

### Filter compatibility

Firefox 161 on Linux compiled all four optional lists together in each run. The [baseline](https://github.com/Father-Web3/FariGuard/actions/runs/50139406044) used the engine from `32a0bba`. The [updated engine](https://github.com/Father-Web3/FariGuard/actions/runs/50140137947) is in `81fed44`. Both runs reported the same input hashes in their Node steps. Firefox fetched the lists independently and applied its own selector validation.

| List | Active before | Active after | Skipped before | Skipped after |
| --- | ---: | ---: | ---: | ---: |
| EasyList | 80,605 | 80,762 | 1,885 | 1,727 |
| EasyPrivacy | 56,872 | 56,889 | 210 | 191 |
| AdGuard Turkish | 4,599 | 4,777 | 2,001 | 1,822 |
| AdGuard Russian | 14,014 | 14,102 | 5,075 | 4,985 |
| **Combined** | **156,090** | **156,530** | **9,171** | **8,725** |

Active counts include network, cosmetic and exception rules. The updated engine also classified 174 duplicates, three cancellation directives and two disabled rules. The counts measure what the parser accepts. They cannot tell us how many ads were blocked or whether a page works.

- Covered by regression tests are request types, origin and destination restrictions, literal hostname boundaries, single-label wildcards, separators, case, priority, exact cancellation, generic hiding exceptions, token collisions, malformed rules and list replacement failures.
- Significant gaps remain in the Turkish and Russian lists. Raw regular expressions, extended CSS, scriptlets, conditional blocks and redirects to replacement resources remain unsupported. This Stage 2 snapshot predates the positive domain cancellation support described above. Wildcard top-level domains remain unsupported. Unknown options cause the entire line to be skipped.
- Prioritize unsupported exceptions and false positives. Add a minimal failing example and a negative control before changing how the engine interprets any unfamiliar syntax. Never execute list-supplied code.

### Public pages

Firefox visited five public pages in fresh profiles with no extension, the unmodified default ZIP, and a disposable test copy with four lists enabled. All 15 checks found their expected visible element and at least ten links.

| Site | Visible element |
| --- | --- |
| Wikipedia | Search field |
| Python.org | Main navigation link |
| MDN | Main heading |
| Hacker News | Story link |
| The Guardian | Dated article link |

These are smoke tests. They do not establish ad removal rates, accessibility, playback, consent behavior or successful account and checkout flows. A missing control is inconclusive. This historical run required three working controls. The current live job requires at least five working controls including one Georgian site, and fails if a working control loses its marker with protection enabled. Recheck timeouts and site changes before attributing them to blocking.

### Performance

The [same-run Node comparison](https://github.com/Father-Web3/FariGuard/actions/runs/50140137947) used Node 24 on an x64 Linux runner. Both engines saw the same four lists and bundled domain data. The synthetic workload mixes ordinary traffic, sampled filter domains, near misses, tracker requests and different resource types. Both engines blocked the same 300 of 1,000 requests, verified by a hash of all decisions.

| Metric | Baseline | Updated |
| --- | ---: | ---: |
| Median batch time per request | 29.81 µs | 11.54 µs |
| 95th percentile batch time per request | 30.90 µs | 12.29 µs |
| Optional index heap estimate | 88.53 MiB | 66.75 MiB |
| One list compilation | 572.25 ms | 542.35 ms |

The benchmark records 41 warmed batches and divides each duration by 1,000. Percentiles describe batch averages. Heap estimates use the difference after garbage collection and exclude the loaded text and bundled pack. Compilation is a single observation. Shared runners vary. Recheck representative samples before treating small changes as meaningful.

### Historical in-browser request replay

In a [separate Firefox 161 run](https://github.com/Father-Web3/FariGuard/actions/runs/50140451434), the disposable four-list profile observed 197 subresource requests across all five public pages. Both engines blocked the same 11 requests. All 197 decisions agreed.

| Firefox replay | Baseline | Updated |
| --- | ---: | ---: |
| Median batch time per request | 31.38 µs | 16.61 µs |
| 95th percentile batch time per request | 34.61 µs | 20.30 µs |
| One list compilation | 549 ms | 364 ms |

The test holds requests in memory and replays only the Balanced decision function against the same stored lists. It alternates engine order, discards four warmup batches and measures 21 batches of at least 2,000 decisions each. It issues no repeat network requests for the sample. The test scripts stay outside the shipping ZIP. The 47% lower median applies to this sample and excludes network latency, rendering and browser callback overhead.

## Reproduction and review

1. Run `node --test tests/*.test.js` and `python3 build.py`. Run `python tests/firefox.py` with Selenium 4.35.0, Firefox and geckodriver in a disposable environment.
2. Run `node --expose-gc tests/benchmark.cjs --live` for all four publishers. Replace `--live` with local text file paths to test saved inputs offline. No arguments tests the bundled pack alone. To compare engines, point `BASELINE_DIR` at a trusted checkout's extension directory containing `engine.js`, `syntax.js` and `rules.js`. Versions starting at 0.3.3 also need `public_suffix_list.dat`.
3. Run [Firefox quality](https://github.com/Father-Web3/FariGuard/actions/workflows/quality.yml) manually, or include `[quality]` in a push to main. Search the log for `QUALITY`. This job contacts public websites and filter publishers. It uses a pinned baseline and publishes aggregate results. The public feeds and websites can change between runs.
4. Before resuming feature work, investigate changes in allow/block decisions, reproduce any lost page markers, compare timing and memory against the same inputs, and document remaining limitations. Keep browsing data out of issue reports and test fixtures.
