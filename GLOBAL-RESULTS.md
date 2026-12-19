# Stage 3.5 · Global homepage baseline

**Stage 3.5 remains open.** The baseline covers [550 sites](tests/global-baseline.csv) with Firefox and Fari Guard 0.3.4 at default settings. See the [method and remaining work](GLOBAL.md). Review flags are differences in page signals, not confirmed extension failures.

The [initial run](https://github.com/Father-Web3/FariGuard/actions/runs/50209286612) returned 510 complete pairs before two jobs stopped during navigation. After guarding against empty observations, the [recovery run](https://github.com/Father-Web3/FariGuard/actions/runs/50210191118) supplied the missing 40 pairs plus seven repeat visits. Its original report rejected mixed runner versions. The revised report checks that both profiles in each job used the same Firefox version and separates timing samples by version. Each host contributes its first complete pair exactly once.

550 homepages attempted. 448 had usable controls. 440 passed the smoke checks and 8 need review. 102 were inconclusive.

| Group | Attempted | Passed | Review | Inconclusive |
| --- | ---: | ---: | ---: | ---: |
| social | 50 | 34 | 1 | 15 |
| media | 50 | 43 | 0 | 7 |
| news | 50 | 39 | 2 | 9 |
| shopping | 50 | 27 | 0 | 23 |
| tech | 50 | 47 | 0 | 3 |
| search | 50 | 39 | 2 | 9 |
| europe | 50 | 44 | 1 | 5 |
| asia | 50 | 44 | 0 | 6 |
| americas | 50 | 41 | 0 | 9 |
| africa-westasia | 50 | 38 | 1 | 11 |
| ad-supported | 50 | 44 | 1 | 5 |

## Inconclusive controls

- browser-error (1)
- challenge-or-http (58)
- missing-content (20)
- redirect (20)
- timeout (3)

## Firefox versions and DOMContentLoaded timing

Each pair used the same Firefox version. Medians use passing pairs with positive timings for both profiles. Network conditions and changing content affect timing. One visit per profile cannot establish a speed advantage.

- Firefox 161.0 · 175 pairs · 139 timed · control 713 ms, fari 774 ms
- Firefox 162.0 · 375 pairs · 296 timed · control 705.5 ms, fari 722 ms

## Follow-up observations

The [47-site follow-up](https://github.com/Father-Web3/FariGuard/actions/runs/50210450284) repeated the saved panel after the reporting fix. Repeat visits never replace baseline scores. A dash means the first completed observation came from the recovery run and only one repeat was available.

| Site | First pair | Next pair | Third pair |
| --- | --- | --- | --- |
| reuters.com | challenge-or-http | challenge-or-http | Pass |
| nhl.com | Content difference | Pass | Content difference |
| axios.com | challenge-or-http | Pass | Inconclusive |
| newvision.co.ug | Content difference | Pass | Pass |
| stackoverflow.com | challenge-or-http | missing-content | Inconclusive |
| ox.ac.uk | Content difference | Pass | Pass |
| telegraaf.nl | challenge-or-http | Pass | Pass |
| merriam-webster.com | challenge-or-http | Pass | — |

NHL.com showed 119 visible links in the control and one with Fari Guard on two visits. The middle visit reversed the counts. Stack Overflow lacked a usable final control. The follow-up also flagged a timeout on correiobraziliense.com.br after an earlier pass. A [paired follow-up](https://github.com/Father-Web3/FariGuard/actions/runs/50410722915/job/155536215471) compared early and settled page structure.

| Site | 1.5 s clean / protected | 6.5 s clean / protected |
| --- | --- | --- |
| NHL | 119 / 1 | 1 / 1 |
| Stack Overflow | 119 / 119 | 119 / 119 |
| Correio Braziliense | 148 / 148 | 148 / 148 |

These are counts of visible links among the first 150 anchors. All three settled samples passed the homepage comparison. NHL changed during loading, so an early count alone cannot establish breakage. Equal counts do not prove that every link works. The separate GitHub login control timed out in this run. On the [strict rerun](https://github.com/Father-Web3/FariGuard/actions/runs/50411170377/job/155537688771) all five public interactions passed. NHL and Correio repeated their counts. Stack Overflow returned a challenge or HTTP error in the protected profile and the clean page became visible only at the late sample. This repeat remains inconclusive.

Challenge pages, HTTP errors and changing content need manual diagnosis before attributing a cause. No site-specific exceptions were added. Keep the control failures visible, especially for shopping, where 23 of 50 sites lacked a reliable control. These tests do not rank blockers or measure the percentage of ads removed.

## December 19 follow-up

The [latest public interaction run](https://github.com/Father-Web3/FariGuard/actions/runs/50417257574/job/155558346134) passed all five tasks. Stack Overflow passed at 6.5 seconds in both profiles and again in two [20-second comparisons](EFFECTIVENESS.md) on Linux and macOS. The early HTTP errors on the Mac resolved equally in both profiles. ESPN passed the separate macOS comparison. The original baseline remains unchanged.
