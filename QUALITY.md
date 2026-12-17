# Firefox quality report

Feature work is on hold while we check filter behavior, site compatibility and runtime cost. Fari Guard uses its own parser. The numbers below compare two versions of that parser.

## Filter compatibility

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
- Significant gaps remain in the Turkish and Russian lists. Raw regular expressions, extended CSS, scriptlets, conditional blocks and redirects to replacement resources remain unsupported. Partial domain cancellation and wildcard top-level domains need separate compatibility work. Unknown options cause the entire line to be skipped.
- Prioritize unsupported exceptions and false positives. Add a minimal failing example and a negative control before changing how the engine interprets any unfamiliar syntax. Never execute list-supplied code.

## Public pages

Firefox visited five public pages in fresh profiles with no extension, the unmodified default ZIP, and a disposable test copy with four lists enabled. All 15 checks found their expected visible element and at least ten links.

| Site | Visible element |
| --- | --- |
| Wikipedia | Search field |
| Python.org | Main navigation link |
| MDN | Main heading |
| Hacker News | Story link |
| The Guardian | Dated article link |

These are smoke tests. They do not establish ad removal rates, accessibility, playback, consent behavior or successful account and checkout flows. A missing control is inconclusive. The live job fails if fewer than three controls work or a working control loses its marker with protection enabled. Recheck timeouts and site changes before attributing them to blocking.

## Performance

The [same-run Node comparison](https://github.com/Father-Web3/FariGuard/actions/runs/50140137947) used Node 24 on an x64 Linux runner. Both engines saw the same four lists and bundled domain data. The synthetic workload mixes ordinary traffic, sampled filter domains, near misses, tracker requests and different resource types. Both engines blocked the same 300 of 1,000 requests, verified by a hash of all decisions.

| Metric | Baseline | Updated |
| --- | ---: | ---: |
| Median batch time per request | 29.81 µs | 11.54 µs |
| 95th percentile batch time per request | 30.90 µs | 12.29 µs |
| Optional index heap estimate | 88.53 MiB | 66.75 MiB |
| One list compilation | 572.25 ms | 542.35 ms |

The benchmark records 41 warmed batches and divides each duration by 1,000. Percentiles describe batch averages. Heap estimates use the difference after garbage collection and exclude the loaded text and bundled pack. Compilation is a single observation. Shared runners vary. Recheck representative samples before treating small changes as meaningful.

### In-browser request replay

In a [separate Firefox 161 run](https://github.com/Father-Web3/FariGuard/actions/runs/50140451434), the disposable four-list profile observed 197 subresource requests across all five public pages. Both engines blocked the same 11 requests. All 197 decisions agreed.

| Firefox replay | Baseline | Updated |
| --- | ---: | ---: |
| Median batch time per request | 31.38 µs | 16.61 µs |
| 95th percentile batch time per request | 34.61 µs | 20.30 µs |
| One list compilation | 549 ms | 364 ms |

The test holds requests in memory and replays only the Balanced decision function against the same stored lists. It alternates engine order, discards four warmup batches and measures 21 batches of at least 2,000 decisions each. It issues no repeat network requests for the sample. The test scripts stay outside the shipping ZIP. The 47% lower median applies to this sample and excludes network latency, rendering and browser callback overhead.

## Reproduction and review

1. Run `node --test tests/*.test.js` and `python3 build.py`. Run `python tests/firefox.py` with Selenium 4.35.0, Firefox and geckodriver in a disposable environment.
2. Run `node --expose-gc tests/benchmark.cjs --live` for all four publishers. Replace `--live` with local text file paths to test saved inputs offline. No arguments tests the bundled pack alone. To compare engines, point `BASELINE_DIR` at a trusted checkout's extension directory containing `engine.js` and `rules.js`.
3. Run [Firefox quality](https://github.com/Father-Web3/FariGuard/actions/workflows/quality.yml) manually, or include `[quality]` in a push to main. Search the log for `QUALITY`. This job contacts public websites and filter publishers. It uses a pinned baseline and publishes aggregate results. The public feeds and websites can change between runs.
4. Before resuming feature work, investigate changes in allow/block decisions, reproduce any lost page markers, compare timing and memory against the same inputs, and document remaining limitations. Keep browsing data out of issue reports and test fixtures.
