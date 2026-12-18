# Stage 3.5 · Batch 2 video playback

**Open.** [Firefox run](https://github.com/Father-Web3/FariGuard/actions/runs/50312242951) · Fari Guard 0.3.4

The controlled test passed on Firefox 161 and [Firefox 162](https://github.com/Father-Web3/FariGuard/actions/runs/50311486318). The server received the pre-roll only in the control. Fari Guard hid the ad overlay. The main clip, pause, seek, resume, caption element and streaming fixture worked in both profiles.

## Public results

Firefox 162 reported probable H.264 and VP8 support. Three of six paired checks demonstrated playback. The remaining three lacked playable controls.

| Player | Clean Firefox | Fari Guard | Result |
| --- | --- | --- | --- |
| YouTube watch page | No media source | No media source | Inconclusive |
| YouTube embed | No media source | No media source | Inconclusive |
| Vimeo | Not ready | Not ready | Inconclusive |
| HLS.js demo | Playing | Playing | Pass |
| MDN WebM | Playing | Playing | Pass |
| HTML video | Playing | Playing | Pass |

Neither YouTube test established whether in-stream ads were served or blocked. Retest YouTube and Vimeo with a working clean player before making a compatibility claim. Prefer a second network and a visible browser for follow-up. Keep the pre-roll fixture separate from real-site results.

## Method

The controlled player runs on loopback in fresh Firefox profiles, first without an extension and then with the packaged default build. FFmpeg generates a six-second VP8 test clip. The control must receive and play the simulated pre-roll. The protected profile must prevent that server hit and hide the ad overlay. Both must play the program, pause, seek to three seconds, resume and retain a visible caption element. A second playback uses four sequential portions of a WebM file through Media Source Extensions. Playback must start before the final two chunks arrive.

The public test compares fresh clean and protected profiles at the same viewport and alternates visit order across players. It tries a visible play button on YouTube or Vimeo and muted playback on a visible video when needed. A positive observation requires at least two seconds of media progress and ten additional non-dropped frames. Each visit has a short observation window. Consent screens, account prompts, unsupported formats, unavailable media and automation restrictions can prevent playback. No login, consent acceptance, ad clicking or public video seeking is performed.

A failed clean observation is inconclusive. A protected failure following a successful clean visit requires review. The public workflow requires at least one playable clean control and records differences. Its completion alone cannot establish compatibility. A YouTube ad indicator records an observed player state. Absence of that indicator cannot establish ad prevention. The local pre-roll has a separate URL and does not simulate ads stitched into a program stream. These checks do not cover DRM, audio quality, long playback or all video qualities.

## Reproduction

Select **video** in [Firefox checks](https://github.com/Father-Web3/FariGuard/actions/workflows/check.yml), or include `[video]` in the latest main commit. The batch and full suites also run the local and public jobs in parallel.

For local testing install Firefox, geckodriver, Selenium 4.35.0 and FFmpeg with libvpx. Run `python3 build.py`, then `python3 tests/video.py` for the controlled fixture or `python3 tests/video.py --live` for public pages. All test code remains outside the extension package.
