"""Serve the repository, with one test route that drops the network connection."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class TestHandler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path == '/?ej-test-network-failure=1':
            self.close_connection = True
            return
        super().do_GET()


root = Path(__file__).resolve().parents[1]
with ThreadingHTTPServer(('127.0.0.1', 8765), partial(TestHandler, directory=root)) as server:
    server.serve_forever()
