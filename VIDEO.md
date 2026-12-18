# Stage 3.5 · Batch 2 video playback

**Partially verified.** The [paired Linux and macOS run](https://github.com/Father-Web3/FariGuard/actions/runs/50314041183) used Firefox 162 and Fari Guard 0.3.4. Both platforms returned the same results. The Linux public run used a virtual display and macOS ran headless.

## Results

| Check | Clean Firefox | Fari Guard | Outcome |
| --- | --- | --- | --- |
| YouTube watch page | Verification prompt | Verification prompt | Inconclusive |
| YouTube iframe | No media source | No media source | Inconclusive |
| Vimeo iframe | Not ready | Not ready | Inconclusive |
| HLS.js demo | Playing | Playing | Pass |
| MDN WebM | Playing | Playing | Pass |
| HTML video | Playing | Playing | Pass |
| Google sample video ad | Playing | One confirmed cancellation | Blocked |

The controlled pre-roll, overlay and playback checks also passed. Both profiles streamed all four chunks. The server received the separate pre-roll only from the clean profile. The live comparisons used the packaged extension. A separate temporary instrumented copy counted requests only for the ad test.

The [Google IMA single inline linear test tag](https://developers.google.com/interactive-media-ads/docs/sdks/html5/client-side/tags) returned a playable sample ad in both clean runs. In each protected run the request failed and the local observer recorded one matching ad request and one explicit cancellation. No ad impressions, click beacons or tracking pixels were fired by our test code. These are two runs of the same test creative. They do not establish YouTube or server-side ad blocking.

## Outstanding evidence

Do not close Batch 2 based on the green workflow alone. Obtain clean playback on YouTube watch, YouTube embed and Vimeo, compare each with Fari Guard, and record any in-stream ad evidence separately. A missing indicator cannot establish successful YouTube ad blocking.

From a trusted Fari Guard checkout on macOS, run `bash tests/video-mac.command` with Python 3 and Firefox installed. The launcher builds the local ZIP, downloads Selenium 4.35.0 into a temporary environment and allows Selenium Manager to obtain geckodriver. It opens temporary profiles and offers a manual retry on the same player for unsuccessful YouTube or Vimeo observations. Do not sign in. The local interactive path requires a person at the browser and has not been verified end to end.

## Method

The controlled player runs on loopback in fresh Firefox profiles, first without an extension and then with the packaged default build. FFmpeg generates a six-second VP8 test clip. The control must receive and play the simulated pre-roll. The protected profile must prevent that server hit and hide the ad overlay. Both must play the program, pause, seek to three seconds, resume and retain a visible caption element. A second playback uses four sequential portions of a WebM file through Media Source Extensions. Playback must start before the final two chunks arrive.

The public test compares fresh clean and protected profiles at the same viewport and alternates visit order across players. It tries a visible play button on YouTube or Vimeo and muted playback on a visible video when needed. A positive observation requires at least two seconds of media progress and ten additional non-dropped frames. Each visit has a short observation window. Consent screens, account prompts, unsupported formats, unavailable media and automation restrictions can prevent playback. No login, consent acceptance, ad clicking or public video seeking is performed.

A failed clean observation is inconclusive. A protected failure following a successful clean visit requires review. The standard workflow requires a passing pair and fails on a playback regression or a sample ad that still plays. The strict local check requires all public pairs to pass and a confirmed sample ad cancellation. Its completion alone cannot establish compatibility. A YouTube ad indicator records an observed player state. Absence of that indicator cannot establish ad prevention. The local pre-roll has a separate URL and does not simulate ads stitched into a program stream. These checks do not cover DRM, audio quality, long playback or all video qualities.

## Reproduction

Select **video** in [Firefox checks](https://github.com/Father-Web3/FariGuard/actions/workflows/check.yml), or include `[video]` in the latest main commit. The batch and full suites also run the local and public jobs in parallel. Combine `[video]` and `[video-mac]` to include the additional macOS runner.

For local testing install Firefox, geckodriver and Selenium 4.35.0. The controlled fixture also requires FFmpeg with libvpx. Run `python3 build.py`, then `python3 tests/video.py` for the controlled fixture or `python3 tests/video.py --live` for public pages. All test code remains outside the extension package.
