"""A local video player with two ad breaks, with and without Fari Guard. Needs ffmpeg."""
import os
import shutil
import subprocess
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from effectiveness import browser


class VideoHandler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        self.server.paths.add(self.path)
        if self.path not in self.server.assets:
            self.send_error(404)
            return
        data = self.server.assets[self.path]
        kind = 'text/html' if self.path == '/' else 'video/webm'
        self.send_response(200)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(data)


def local(folder, xpi):
    clip = folder / 'test.webm'
    subprocess.run(['ffmpeg','-loglevel','error','-f','lavfi','-i','testsrc2=size=320x180:rate=24',
                    '-t','6','-c:v','libvpx','-g','24','-cluster_time_limit','500',str(clip)], check=True)
    data = clip.read_bytes()
    assets = {'/': Path(__file__).with_name('video_fixture.html').read_bytes(),
              '/pagead/preroll.webm': data, '/pagead/midroll.webm': data, '/program.webm': data}
    for i in range(4):
        assets[f'/part/{i}'] = data[len(data)*i//4:len(data)*(i+1)//4]
    with ThreadingHTTPServer(('127.0.0.1',0), VideoHandler) as server:
        server.assets = assets
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            for addon in (None, xpi):
                server.paths = set()
                with browser(addon, allow_muted=True) as driver:
                    driver.set_script_timeout(35)
                    driver.get(f'http://127.0.0.1:{server.server_port}/')
                    driver.find_element('id', 'start').click()
                    result = driver.execute_async_script("""
                      const done=arguments[0];
                      window.fixtureResult.then(done);
                    """)
                    print('VIDEO', driver.capabilities['browserVersion'], bool(addon), result,
                          sorted(server.paths), flush=True)
                    assert result == dict(ad=not addon, midroll=not addon, overlay=not addon, caption=True), result
                    ads = {'/pagead/preroll.webm', '/pagead/midroll.webm'}
                    assert server.paths & ads == (set() if addon else ads)
                    assert set(assets) - ads <= server.paths
        finally:
            server.shutdown()
    return ('## Local Firefox video checks\n\n'
            'The control played both ad breaks. Fari Guard stopped both before the server and hid '
            'the overlay. Both profiles passed playback, pause, seek, resume, caption visibility '
            'and four-chunk Media Source Extensions playback.')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as temp:
        folder = Path(temp)
        xpi = folder/'fari.xpi'
        shutil.copyfile('dist/FariGuard-firefox.zip', xpi)
        summary = local(folder, xpi)
    print(summary)
    if os.getenv('GITHUB_STEP_SUMMARY'):
        with open(os.environ['GITHUB_STEP_SUMMARY'],'a') as out:
            print(summary, file=out)
