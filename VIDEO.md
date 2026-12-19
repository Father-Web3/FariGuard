# Stage 3.5 · Batch 2 video playback

**All six player types have a passing pair. The original Vimeo case remains open.** The public Linux and macOS [baseline](https://github.com/Father-Web3/FariGuard/actions/runs/50314041183) used Firefox 162. A separate interactive Firefox 162.0.1 run on macOS used the same 0.3.4 ZIP and confirmed both YouTube checks. No YouTube ad indicator appeared in either profile. The original Vimeo clip remained inconclusive. The interactive session lost a window after collecting those three rows and did not complete the strict suite.

The [updated harness](https://github.com/Father-Web3/FariGuard/actions/runs/50316525392) isolates each playback profile and retries a discarded window once. It preserves failed controls as inconclusive. The [first secondary Vimeo attempt](https://github.com/Father-Web3/FariGuard/actions/runs/50317468505) had no usable clean player. On the [paired rerun](https://github.com/Father-Web3/FariGuard/actions/runs/50317916644), Firefox 162 played Vimeo clip 19231868 in both profiles. The clean profile advanced 58 frames and the protected profile advanced 61 frames in 2.01 seconds each. In the same run, clip 76979871 buffered data in both profiles without presenting frames. The original case remained a failed control in that run. The two clips have separate results.

## December 19 regression

- [Clip 19231868](https://github.com/Father-Web3/FariGuard/actions/runs/50417257574/job/155558345984) played again in both profiles with 59 and 60 frames over 2.01 seconds. The earlier intermittent failures remain in the history below.
- [Standalone player 76979871](https://github.com/Father-Web3/FariGuard/actions/runs/50417257574/job/155558346174) returned HTTP 200 but buffered 18 seconds without advancing in either profile. The [Vimeo watch page](https://github.com/Father-Web3/FariGuard/actions/runs/50417460007/job/155559031069) buffered six seconds in both without presenting frames. [Clip 1084537](https://github.com/Father-Web3/FariGuard/actions/runs/50417460007/job/155559030757) had no visible player in either profile. These comparisons are inconclusive.
- [Controlled pre-roll and mid-roll](https://github.com/Father-Web3/FariGuard/actions/runs/50417460007/job/155559031255) both played in clean Firefox. Neither ad URL reached the server with Fari Guard. The program resumed at the saved position in both profiles and continued to display frames.
- [YouTube long watch](https://github.com/Father-Web3/FariGuard/actions/runs/50417257574/job/155558346045) encountered verification in both profiles. Neither produced program frames or observed ads. Real pre-roll and mid-roll blocking remain unverified.

The [public regression](https://github.com/Father-Web3/FariGuard/actions/runs/50417257574/job/155558345960) passed HLS.js, MDN WebM and HTML video. The clean Google sample ad played and the protected profile recorded one explicit cancellation. The YouTube watch URL redirected in both profiles, the embed required verification and the original Vimeo embed stalled in both.

### Local long watch and repeatability

On December 19, Firefox 162.0.1 on macOS recorded 43.5 seconds of advancing program video in the control and 25.9 seconds with Fari Guard. The protected player required a manual start and displayed a playback error around 0:32. Neither profile finished the 10:34 video. Both measured zero ad intervals, zero matching VAST requests and zero VAST cancellations. Pre-roll and mid-roll remain inconclusive. The shorter protected observation warrants investigation. The control also stalled, and the counters cannot identify the cause.

The follow-up harness now tries the visible native Play button before fallback playback, distinguishes a visible YouTube error from a stalled clock and allows a local retry after partial progress. The engine test checks representative player and video-segment URLs against the default rules while retaining a positive ad-blocking control. These examples cannot diagnose the precise requests involved in the live error.

The [visit-order repeat](https://github.com/Father-Web3/FariGuard/actions/runs/50417968086/job/155560784951) had no visible player in either profile on the first pair. On the reversed pair only the protected profile played. The [original clip with Vimeo DNT](https://github.com/Father-Web3/FariGuard/actions/runs/50417968086/job/155560785152) also stalled in both profiles. Repeatable cross-profile playback remains open.

### How to interpret the long watch

The long watch uses temporary builds with a test observer that records timing and cancellation flags for a narrow set of VAST requests. It never saves request URLs or video identifiers. It checks for advancing frames during an ad in the control, a nearby VAST request, cancellation at a similar program position in the protected profile and continuing program playback. Separate ad auctions can differ. Even a timing match is supporting evidence only. Ads delivered with the program or through other endpoints may be missed.

Use `bash tests/video-mac.command followup` for the 20-second homepage check and a paired interactive YouTube watch. The browser uses disposable profiles. Leave playback uninterrupted. Do not log in, seek or skip ads. The two final classifications, rather than the interactive process exit code, report the evidence.

## Results

| Check | Clean Firefox | Fari Guard | Outcome |
| --- | --- | --- | --- |
| YouTube watch page · local | Playing | Playing | Pass |
| YouTube iframe · local | Playing | Playing after manual retry | Pass |
| Vimeo iframe · 19231868 | Playing | Playing | Pass |
| Vimeo iframe · 76979871, automatic quality | Not ready | Not ready | Inconclusive |
| HLS.js demo | Playing | Playing | Pass |
| MDN WebM | Playing | Playing | Pass |
| HTML video | Playing | Playing | Pass |
| Google sample video ad | Playing | One confirmed cancellation | Blocked |

The controlled pre-roll, overlay and playback checks also passed. Both profiles streamed all four chunks. The server received the separate pre-roll only from the clean profile. The live comparisons used the packaged extension. A separate temporary instrumented copy counted requests only for the ad test.

The [Google IMA single inline linear test tag](https://developers.google.com/interactive-media-ads/docs/sdks/html5/client-side/tags) returned a playable sample ad in both clean runs. In each protected run the request failed and the local observer recorded one matching ad request and one explicit cancellation. No ad impressions, click beacons or tracking pixels were fired by our test code. These are two runs of the same test creative. They do not establish YouTube or server-side ad blocking.

## Vimeo repeatability

| Observation | Clean | Protected | Interpretation |
| --- | --- | --- | --- |
| [Clip 19231868, matched startup](https://github.com/Father-Web3/FariGuard/actions/runs/50317916644) | Playing | Playing | Pass |
| [Same clip, repeat](https://github.com/Father-Web3/FariGuard/actions/runs/50318464108) | Playing | No visible player | Review |
| [Same clip, protected first](https://github.com/Father-Web3/FariGuard/actions/runs/50319139374) | No visible player | No visible player | Inconclusive |
| [Clip 76979871, 360p requested](https://github.com/Father-Web3/FariGuard/actions/runs/50318464108) | Not ready | Not ready | Inconclusive |
| [Original clip at zero and at one second](https://github.com/Father-Web3/FariGuard/actions/runs/50319139374) | No advancing frames | No advancing frames | Inconclusive |

The original clip buffered from zero but the player did not present frames. The one-second diagnostic uses a separate embed start time. Its result cannot replace the original test. The second clip failed to show a player in both clean and protected visits across runs. Two asymmetric failures still merit review. There is insufficient evidence to attribute it to filtering. No domain exemptions were added.

### Additional comparisons on version 0.3.4

- [Linux Firefox 162](https://github.com/Father-Web3/FariGuard/actions/runs/50410308922) left startup to Vimeo’s own controls. The original clip buffered 18 seconds without displaying frames in either profile. The secondary clip played in clean Firefox and had no visible player in the protected profile.
- [Windows Firefox 162](https://github.com/Father-Web3/FariGuard/actions/runs/50410722915/job/155536215615) reproduced the original stall in both profiles. The [secondary player](https://github.com/Father-Web3/FariGuard/actions/runs/50410722915/job/155536215554) was absent in both. This Windows build had a different ZIP checksum. The repository now requests LF line endings for extension files.
- [Linux Firefox ESR 153.9.0](https://github.com/Father-Web3/FariGuard/actions/runs/50410857233/job/155536640227) reproduced the same stall in both profiles with the original ZIP checksum.
- [macOS Firefox](https://github.com/Father-Web3/FariGuard/actions/runs/50410722915/job/155536215385) also buffered 18 seconds without showing a frame in either profile. The [secondary clip](https://github.com/Father-Web3/FariGuard/actions/runs/50410722915/job/155536215397) had no visible player in either profile.
- The [final startup comparison](https://github.com/Father-Web3/FariGuard/actions/runs/50411605099) confirmed that Firefox clicked Play in both profiles without autoplay. Neither profile produced frames. The compact embed stalled with 18 seconds buffered and disabling Media Source Extensions produced no visible player. In the [secondary comparison](https://github.com/Father-Web3/FariGuard/actions/runs/50411605099/job/155539164526) Fari Guard played 60 frames in 2.05 seconds while clean Firefox had no visible player. This reverses the previous difference and leaves the comparison inconclusive.

## Outstanding evidence

Do not close Batch 2 based on the green workflow alone. Verify the original Vimeo player against a usable control and record any YouTube in-stream ad evidence separately. A missing indicator cannot establish successful YouTube ad blocking.

From a trusted Fari Guard checkout on macOS, run `bash tests/video-mac.command` with Python 3 and Firefox installed. The launcher builds the local ZIP, downloads Selenium 4.35.0 into a temporary environment and allows Selenium Manager to obtain geckodriver. It opens temporary profiles and offers a manual retry on the same player for unsuccessful YouTube or Vimeo observations. Do not sign in. Use `bash tests/video-mac.command vimeo` for the original clip or `bash tests/video-mac.command second` for the diagnostic clip. A single-player test does not count as a full strict run.

## Method

The controlled player runs on loopback in fresh Firefox profiles, first without an extension and then with the packaged default build. FFmpeg generates a six-second VP8 test clip. The control must receive and play the simulated pre-roll and mid-roll. The protected profile must prevent both server hits and hide the ad overlay. Both must play the program, pause, seek to three seconds, resume and retain a visible caption element. A second playback uses four sequential portions of a WebM file through Media Source Extensions. Playback must start before the final two chunks arrive.

The public test compares fresh clean and protected profiles at the same viewport and alternates visit order across players. It tries a visible play button on YouTube or Vimeo and muted playback on a visible video when needed. A positive observation requires at least two seconds of media progress and ten additional non-dropped frames. Vimeo has a 30-second startup window and a visible Play control or a keyboard play request if paused. Other players have 12 seconds. Consent screens, account prompts, unsupported formats, unavailable media and automation restrictions can prevent playback. No login, consent acceptance, ad clicking or public video seeking is performed.

A failed clean observation is inconclusive. A protected failure following a successful clean visit requires review. The standard workflow requires a passing pair and fails on a playback regression or a sample ad that still plays. The strict local check requires all public pairs to pass and a confirmed sample ad cancellation. Its completion alone cannot establish compatibility. A YouTube ad indicator records an observed player state. Absence of that indicator cannot establish ad prevention. The local pre-roll has a separate URL and does not simulate ads stitched into a program stream. These checks do not cover DRM, audio quality, long playback or all video qualities.

## Reproduction

Select **vimeo** to test both clips, the separate one-second start diagnostic, desktop platforms and Firefox ESR. The `[vimeo-start]` push marker compares a visible Play click without autoplay, the original URL in a 480 × 270 frame, the original URL with Media Source Extensions disabled in both profiles, and a repeat of the secondary clip. These diagnostics leave the default playback test unchanged. Select **video** in [Firefox checks](https://github.com/Father-Web3/FariGuard/actions/workflows/check.yml), or include `[video]` in the latest main commit. The batch and full suites also run the local and public jobs in parallel. Combine `[video]` and `[video-mac]` to include the additional macOS runner.

For local testing install Firefox, geckodriver and Selenium 4.35.0. The controlled fixture also requires FFmpeg with libvpx. Run `python3 build.py`, then `python3 tests/video.py` for the controlled fixture or `python3 tests/video.py --live` for public pages. All test code remains outside the extension package.
