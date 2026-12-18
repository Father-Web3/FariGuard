"""Exercise lost-window recovery without public network requests."""
import unittest
from unittest.mock import MagicMock, patch

import video


class RecoveryTests(unittest.TestCase):
    def setUp(self):
        # Keep simulated player results out of live evidence logs.
        quiet = patch.object(video, 'print', create=True)
        quiet.start()
        self.addCleanup(quiet.stop)
        warmup = patch.object(video.time, 'sleep')
        warmup.start()
        self.addCleanup(warmup.stop)

    def run_profile(self, events):
        driver = MagicMock()
        driver.__enter__.return_value = driver
        driver.capabilities = {'browserVersion':'162.0'}
        with patch.object(video, 'browser', return_value=driver) as start, \
                patch.object(video, 'sample', side_effect=events):
            result = video.profile_sample(None, False, False, 'Vimeo', 'url', 'wrapper')
            self.assertEqual(start.call_count, 2)
            return result

    def test_restarts_only_lost_profile(self):
        observed = self.run_profile([video.NoSuchWindowException(), ('playing',False)])
        self.assertEqual(observed, (('playing',False),'162.0'))

    def test_persistent_loss_cannot_pass(self):
        observed = self.run_profile([video.NoSuchWindowException(), video.InvalidSessionIdException()])
        self.assertEqual(observed, (('window lost',False),None))

    def test_single_player_cannot_count_as_full_ad_evidence(self):
        with patch.object(video, 'profile_sample', return_value=(('playing',False),'162.0')) as measure:
            _, usable, review, ad = video.live('fixture.xpi', False, only='Vimeo')
            self.assertEqual(measure.call_count, 2)
            self.assertEqual((usable,review,ad), (1,0,'not tested'))


if __name__ == '__main__':
    unittest.main()
