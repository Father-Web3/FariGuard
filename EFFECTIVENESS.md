# Stage 3.5 · Blocking effectiveness

[Paired Firefox run](https://github.com/Father-Web3/FariGuard/actions/runs/50212420252) · Fari Guard 0.3.4 · December 18, 2026

## Batch 1 result

**All 12 sites have a usable paired comparison across runs.** Eleven passed in the December 19 cloud panel. ESPN passed in the separate macOS follow-up. The cloud panel alone remains 11 of 12.

### December 19 macOS follow-up

The local operator ran `bash tests/video-mac.command followup` with the same 0.3.4 build (SHA-256 `502966a624c36981db9a7f98ecddea06c1c8abec9d1c678667b79dd3ae5951a9`). The table reports 20-second observations using disposable instrumented profiles.

| Homepage | Visible links clean / protected | Ad requests cancelled / seen | Tracker requests cancelled / seen | Visible slot candidates clean → protected |
| --- | --- | --- | --- | --- |
| ESPN | 42 / 42 | 0/0 | 6/6 | 1 → 0 |
| Stack Overflow | 119 / 119 | 1/1 | 1/1 | 4 → 0 |

ESPN returned HTTP 200 in both profiles. The protected visit made no identified advertising requests, so its ad cancellation rate is undefined. Stack Overflow initially returned HTTP 403 in both profiles. Both reached HTTP 200 without intervention by the second observation. These checks establish page visibility and request counts for those visits only.

## December 19 regression

The [12-site repeat](https://github.com/Father-Web3/FariGuard/actions/runs/50417257574/job/155558346017) produced 11 usable comparisons. Fari Guard cancelled all 40 identified advertising requests and all 16 identified tracker requests among those protected visits. Visible slot candidates fell from 45 to zero. The controls saw 190 advertising requests and 40 tracker requests. Independent visits generate different traffic. These counts cannot measure all advertising or tracking.

ESPN returned HTTP 202 without visible content in both profiles at 1.5 seconds. The separate **settled** suite waits until 20 seconds after navigation in both profiles and requires matching visible pages on ESPN and Stack Overflow. Its results stay separate from the 12-site totals.

In the [20-second run](https://github.com/Father-Web3/FariGuard/actions/runs/50417591914/job/155559479807), ESPN still returned HTTP 202 without content in either cloud profile. Stack Overflow returned HTTP 200 and 119 visible links in each profile. The protected visit cancelled one of one identified ad request and one of one identified tracker request. Visible slot candidates fell from five to zero. The earlier challenge did not persist in this run. The follow-up job failed because ESPN lacked a usable control.

## December 18 public homepages

Eleven of twelve homepages had usable pairs. ESPN's control was inconclusive. Fari Guard cancelled 30 of 30 ad requests and 16 of 16 tracker requests identified in the protected visits. Visible slot candidates fell from 46 to zero. Zero observations in a category provide no evidence about its blocking rate.

| Site | Outcome | Ad requests cancelled / seen | Tracker requests cancelled / seen | Visible slot candidates, control → Fari |
| --- | --- | ---: | ---: | ---: |
| theguardian.com | pass | 0/0 | 0/0 | 13 → 0 |
| cnn.com | pass | 0/0 | 0/0 | 11 → 0 |
| cnbc.com | pass | 1/1 | 3/3 | 0 → 0 |
| espn.com | inconclusive | — | — | — |
| theverge.com | pass | 7/7 | 2/2 | 15 → 0 |
| techradar.com | pass | 2/2 | 2/2 | 0 → 0 |
| tomshardware.com | pass | 3/3 | 0/0 | 0 → 0 |
| gsmarena.com | pass | 1/1 | 0/0 | 0 → 0 |
| gamespot.com | pass | 5/5 | 3/3 | 0 → 0 |
| allrecipes.com | pass | 7/7 | 3/3 | 0 → 0 |
| timesofindia.indiatimes.com | pass | 0/0 | 2/2 | 0 → 0 |
| infobae.com | pass | 4/4 | 1/1 | 7 → 0 |

A disposable observer counts subresource attempts and cancellations using [selected advertising and analytics hostnames](tests/effectiveness.js). The clean profile included only the observer. The other used the instrumented extension with default settings. Visit order alternated across sites. Only pairs passing the [homepage checks](GLOBAL.md) contributed to totals.

The control observed 210 ad and 45 tracker requests. Those totals cannot be subtracted to count blocked requests. Blocking a parent script can prevent additional requests from being attempted. Site content, timing, Firefox privacy settings and consent screens can also change the sample. Requests to other hosts may go undetected. Domain labels estimate purpose.

Visible candidates are boxes matching common ad selectors at a single point after navigation. Empty boxes and nested elements can count, and custom or delayed ads can be missed. Zero visible candidates does not establish an ad-free page.

## Controlled Firefox checks

| Test | Clean | Protected |
| --- | ---: | ---: |
| Ad scripts received and executed | 4 | 0 |
| Simulated tracking scripts received and executed | 2 | 0 |
| Visible test ad elements | 4 | 0 |
| Unwanted popup destination reached | 1 | 0 |
| Unwanted HTTP redirect destination reached | 1 | 0 |
| Legitimate scripts, editorial elements and destinations retained | 9 | 9 |

The local fixture uses built-in ad paths and cosmetic hiding. A custom loopback block simulates a blocked tracking and navigation destination. Redirect protection is enabled for this test and off by default. The popup test checks whether a blank window reached its destination. Zero false positives applies only to these nine controls.

## Reproduce

Use Firefox, geckodriver and Selenium 4.35.0. Run `python3 build.py` followed by `python3 tests/effectiveness.py` for the local fixture. Add `--live` for the public sample. The [Firefox checks workflow](https://github.com/Father-Web3/FariGuard/actions/workflows/check.yml) includes the fixture by default. Select effectiveness, batch or full for live measurements.

The local job fails if any expected block or legitimate control fails. The live job requires at least three passing pairs and some protected traffic in both measured categories. A successful live run indicates sufficient data to report. Review the measured counts separately. The counter and test profiles stay outside the shipping ZIP.
