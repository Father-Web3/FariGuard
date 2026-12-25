"""Deterministic unsigned development package. Python 3.9+, no dependencies."""
from pathlib import Path
import hashlib
import json
import zipfile

root = Path(__file__).resolve().parent
src = root / 'extension'
manifest = json.loads((src / 'manifest.json').read_text())
assert manifest['version'] == json.loads((root / 'package.json').read_text())['version']
files = {*manifest['background']['scripts'], *manifest['content_scripts'][0]['js'],
         *manifest['icons'].values(), *manifest['browser_action']['default_icon'].values(),
         manifest['browser_action']['default_popup'],
         manifest['options_ui']['page'], 'manifest.json', 'light.txt', 'easylist.txt', 'easyprivacy.txt', 'malware.txt', 'georgian.txt', 'blocked.html', 'blocked.js', 'public_suffix_list.dat', 'LICENSE',
         'NOTICE.md', 'prepare.js', 'causes.js', 'lang.js', 'popup.js', 'settings.js', 'restore.js', 'report.js', 'setup.html', 'setup.js', 'setup.css', 'style.css',
         *(path.name for path in src.glob('language-*.json'))}
dest = root / 'dist'
dest.mkdir(exist_ok=True)
out = dest / 'FariGuard-firefox.zip'
with zipfile.ZipFile(out, 'w') as archive:
    for name in sorted(files):
        assert Path(name).name == name and not (src / name).is_symlink()
        archive.writestr(zipfile.ZipInfo(name), (src / name).read_bytes(),
                         compress_type=zipfile.ZIP_DEFLATED)
with zipfile.ZipFile(out) as archive:
    assert archive.testzip() is None
digest = hashlib.sha256(out.read_bytes()).hexdigest()
(dest / 'SHA256SUMS').write_text(digest + '  FariGuard-firefox.zip\n')
print('FariGuard-firefox.zip', manifest['version'], digest)
