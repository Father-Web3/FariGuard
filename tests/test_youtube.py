"""Synthetic time traces test the classifier only."""
import unittest
from youtube_watch import compare


class EvidenceTests(unittest.TestCase):
    def setUp(self):
        self.clean = ('ended',50,[[1000,4000,0,3],[35000,39000,30,4]],[],[[500,0],[34000,0]])
        self.fari = ('ended',50,[],[(4000,3),(31000,30),(34000,33)],[[500,1],[31100,1]])

    def test_distinct_positions(self):
        for phase in ('pre','mid'):
            self.assertTrue(compare(self.clean,self.fari,phase).startswith('matched'))
        self.fari[4].pop()
        self.assertEqual(compare(self.clean,self.fari,'mid'),'inconclusive')

    def test_missing_control_or_cancellation(self):
        self.assertEqual(compare(self.fari,self.fari,'pre'),'inconclusive')
        self.fari[4].clear()
        self.assertEqual(compare(self.clean,self.fari,'pre'),'inconclusive')

    def test_ad_playback_or_stall_cannot_pass(self):
        self.assertEqual(compare(self.clean,self.clean,'pre'),'ad also played')
        self.fari[3].clear()
        self.assertEqual(compare(self.clean,self.fari,'pre'),'inconclusive')


if __name__ == '__main__':
    unittest.main()
