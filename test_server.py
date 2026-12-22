"""Offline regression tests. Run python3 -B -m unittest test_server in this folder."""
import unittest
from threading import Thread
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import server


class CatalogTest(unittest.TestCase):
    def setUp(self):
        server.CACHE.clear()

    @patch("server.fetch")
    def test_search_merge_and_cache(self, fetch):
        def fixture(url):
            self.assertIn("%E6%AD%8C", url)
            if "apple.com" in url:
                return {"results": [{"trackName": "歌", "artistName": "A", "trackViewUrl": "https://example.org"}]}
            return {"data": [{"title": "歌", "artist": {"name": "a"}, "album": {"title": "专辑"},
                              "link": "https://example.net", "preview": "https://example.net/song.mp3"}]}
        fetch.side_effect = fixture
        reply = server.catalog("歌")
        self.assertEqual(reply["errors"], [])
        self.assertEqual(len(reply["tracks"]), 1)
        self.assertEqual(reply["tracks"][0]["source"], "Deezer")
        self.assertEqual(server.catalog("歌"), reply)
        self.assertEqual(fetch.call_count, 2)

    @patch("server.deezer", side_effect=TimeoutError)
    @patch("server.apple", return_value=[dict(title="A", artist="B", url="javascript:bad", cover="", preview="")])
    def test_partial_failure(self, *_):
        with self.assertLogs(level="WARNING"):
            reply = server.catalog("")
        self.assertEqual(reply["errors"], ["Deezer 暂时不可用"])
        self.assertEqual(reply["tracks"][0]["url"], "")

    @patch("server.fetch", side_effect=OSError)
    def test_offline_retry(self, fetch):
        with self.assertLogs(level="WARNING"):
            self.assertEqual(len(server.catalog("")["errors"]), 2)
            self.assertEqual(server.catalog("")["tracks"], [])
        self.assertEqual(fetch.call_count, 4)


class AudioTest(unittest.TestCase):
    def test_seek(self):
        with server.ThreadingHTTPServer(("127.0.0.1", 0), server.PlayerHandler) as http:
            worker = Thread(target=http.serve_forever, daemon=True)
            worker.start()
            try:
                url = f"http://127.0.0.1:{http.server_port}/audio/1.mp3"
                expected = (server.ROOT / "audio/1.mp3").read_bytes()
                for span, wanted in [("10-19", expected[10:20]), ("-8", expected[-8:]),
                                     (f"{len(expected)-6}-", expected[-6:])]:
                    with urlopen(Request(url, headers={"Range": "bytes=" + span})) as res:
                        self.assertEqual(res.status, 206)
                        self.assertEqual(res.read(), wanted)
                with self.assertRaises(HTTPError) as error:
                    urlopen(Request(url, headers={"Range": f"bytes={len(expected)}-"}))
                self.assertEqual(error.exception.code, 416)
                error.exception.close()
            finally:
                http.shutdown()
                worker.join()
