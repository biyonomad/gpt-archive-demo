import functools
import io
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

from assets import serve
from demo import build


class Socket:
    def __init__(self, path, host):
        self.source = io.BytesIO(f"GET {path} HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n".encode())
        self.out = bytearray()

    def makefile(self, *_):
        return self.source

    def sendall(self, data):
        self.out.extend(data)


class ArchiveTests(unittest.TestCase):
    def test_recovered_processors_on_fictional_conversation_trees(self):
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp)
            build(target)
            data = target / "data"
            rows = json.loads((data / "conversations-index.json").read_text())
            self.assertEqual(len(rows), 3)
            self.assertTrue(all(row["url"] is None for row in rows))
            self.assertEqual(sum(row["message_count"] for row in rows), 6)
            discovery = json.loads((data / "discovery.json").read_text())
            self.assertNotIn("source_archive", discovery)
            search = json.loads((data / "search-index.json").read_text())
            self.assertEqual(len(search["terms"]["weather"]), 1)

    def test_local_server_does_not_serve_raw_fixtures(self):
        handle = functools.partial(serve.Handler, directory=str(serve.ROOT))
        server = SimpleNamespace(server_port=8799)
        for path, host, code in [
            ("/api/health", "127.0.0.1:8799", 200),
            ("/fixtures/conversations-demo.json", "127.0.0.1:8799", 404),
            ("/api/health", "external.example.invalid:8799", 403),
        ]:
            with self.subTest(path=path, host=host):
                socket = Socket(path, host)
                handle(socket, ("", 0), server)
                self.assertEqual(int(socket.out.split()[1]), code)
