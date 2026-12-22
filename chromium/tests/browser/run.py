"""Runs the Chrome tests in this folder, a few side by side, each in its own browser.

    python python chromium/tests/browser/run.py                       every test
    python python chromium/tests/browser/run.py popups lists          only these
    python python chromium/tests/browser/run.py --package old/unpacked   against another build

Each test is a script that prints PASS and FAIL lines and ends with finish().
Run node chromium/build.js first.
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import argparse
import os
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
options = argparse.ArgumentParser()
options.add_argument('names', nargs='*')
options.add_argument('--package')
options.add_argument('--jobs', type=int, default=4)
options = options.parse_args()
if options.package:
    os.environ['FARI_PACKAGE'] = str(Path(options.package).resolve())
files = [f for f in sorted(HERE.glob('*.py')) if f.stem not in ('kit', 'run') and (not options.names or f.stem in options.names)]


def run(file):
    start = time.time()
    try:
        done = subprocess.run([sys.executable, '-u', str(file)], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=300)
        text, code = done.stdout, done.returncode
    except subprocess.TimeoutExpired as e:
        text, code = (e.stdout or b'').decode() + '\nFAIL took longer than 300 seconds', 1
    return file, text, code, time.time() - start


bad = 0
with ThreadPoolExecutor(options.jobs) as pool:
    for file, text, code, seconds in pool.map(run, files):
        wrong = code or any(line.startswith('FAIL ') for line in text.splitlines())
        bad += bool(wrong)
        print(f"== {file.stem}: {'FAILED' if wrong else 'passed'} in {seconds:.0f} s\n{text.rstrip()}", flush=True)
print(f'{len(files) - bad} of {len(files)} test files passed')
sys.exit(1 if bad or not files else 0)
