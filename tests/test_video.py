"""No browser or external network required."""
import unittest
from urllib.request import build_opener, ProxyHandler

from video_public import ad_outcome, playback_outcome, player_host


class PlayerChecks(unittest.TestCase):
    def test_playback_requires_two_playing_profiles(self):
        self.assertEqual(playback_outcome('playing','playing'), 'pass')
        self.assertEqual(playback_outcome('playing','paused'), 'review')
        for control in ['no media source', 'verification prompt', 'ad indicator', 'timeout']:
            for protected in ['playing','paused']:
                self.assertEqual(playback_outcome(control,protected), 'inconclusive')

    def test_ad_requires_positive_control_and_observed_cancellation(self):
        blocked = {'ad':1,'adBlocked':1}
        self.assertEqual(ad_outcome('sample playing','request failed',blocked), 'blocked')
        self.assertEqual(ad_outcome('sample playing','sample playing',blocked), 'review')
        self.assertEqual(ad_outcome('request failed','request failed',blocked), 'inconclusive')
        self.assertEqual(ad_outcome('sample playing','timeout',blocked), 'inconclusive')
        for counts in [None, {'ad':1,'adBlocked':0}, {'ad':2,'adBlocked':1}]:
            self.assertEqual(ad_outcome('sample playing','request failed',counts), 'inconclusive')

    def test_local_frame_hosts_send_a_referrer_without_forwarding_paths(self):
        client = build_opener(ProxyHandler({}))
        with player_host() as (_, wrappers):
            self.assertEqual(set(wrappers), {'YouTube embed','Vimeo','Vimeo click','Vimeo DNT','Vimeo offset','Vimeo reference','Vimeo second clip'})
            for name, url in wrappers.items():
                with client.open(url, timeout=3) as page:
                    self.assertEqual(page.headers['Referrer-Policy'],'strict-origin-when-cross-origin')
                    body = page.read()
                    self.assertIn(b'<iframe', body)
                    self.assertEqual(b'autoplay=1&amp;' in body, name != 'Vimeo click')
                    self.assertIn(b'allow="autoplay; fullscreen"', body)


if __name__ == '__main__':
    unittest.main()
