"""Local player and read-only music catalog. Run with python3 server.py."""
import argparse
import json
import logging
import re
import time
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from itertools import zip_longest
from pathlib import Path
from threading import Lock
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent
POOL = ThreadPoolExecutor(max_workers=8)
CACHE = OrderedDict()
LOCK = Lock()
TTL = 180  # Deezer preview URLs are short-lived.


def fetch(url):
    with urlopen(url, timeout=6) as response:
        return json.loads(response.read(2_000_000))


def apple(query):
    if query:
        args = urlencode(dict(term=query, country="tw", entity="song", limit=20))
        rows = fetch("https://itunes.apple.com/search?" + args)["results"]
        return [dict(title=t["trackName"], artist=t["artistName"],
                     album=t.get("collectionName", ""), cover=t.get("artworkUrl100", ""),
                     url=t["trackViewUrl"], preview=t.get("previewUrl", ""),
                     duration=round(t.get("trackTimeMillis", 0) / 1000)) for t in rows]

    rows = fetch("https://itunes.apple.com/tw/rss/topsongs/limit=25/json")["feed"]["entry"]
    songs = []
    for row in rows:
        links = row.get("link", [])
        if isinstance(links, dict):
            links = [links]
        preview = next((link["attributes"]["href"] for link in links
                        if link["attributes"].get("im:assetType") == "preview"), "")
        # RSS im:duration is preview length, not the track length.
        songs.append(dict(title=row["im:name"]["label"], artist=row["im:artist"]["label"],
                          album=row.get("im:collection", {}).get("im:name", {}).get("label", ""),
                          cover=row["im:image"][-1]["label"], url=row["id"]["label"],
                          preview=preview, duration=0))
    return songs


def deezer(query):
    path = "search?" + urlencode(dict(q=query, limit=20)) if query else "chart/0/tracks"
    rows = fetch("https://api.deezer.com/" + path)["data"]
    return [dict(title=t["title"], artist=t["artist"]["name"], album=t["album"]["title"],
                 cover=t["album"].get("cover_medium", ""), url=t["link"],
                 duration=t.get("duration", 0), preview=t.get("preview", "")) for t in rows]


def catalog(query):
    with LOCK:
        cached = CACHE.get(query)
        if cached and time.monotonic() < cached[0]:
            return cached[1]

    jobs = {name: POOL.submit(source, query)
            for name, source in [("Apple Music", apple), ("Deezer", deezer)]}
    groups, errors = [], []
    for name, job in jobs.items():
        try:
            rows = job.result(timeout=8)
            for row in rows:
                row["source"] = name
                for field in ("cover", "url", "preview"):
                    if not (row[field] or "").startswith("https://"):
                        row[field] = ""
            groups.append(rows)
        except Exception as exc:
            logging.warning("%s: %s", name, exc)
            errors.append(name + " 暂时不可用")

    tracks = {}
    for pair in zip_longest(*groups):
        for song in pair:
            if song:
                key = tuple(song[field].strip().casefold() for field in ("title", "artist"))
                if key not in tracks or (song["preview"] and not tracks[key]["preview"]):
                    tracks[key] = song
    result = dict(tracks=list(tracks.values()), errors=errors)
    if groups:
        with LOCK:
            CACHE[query] = (time.monotonic() + (15 if errors else TTL), result)
            if len(CACHE) > 100:
                CACHE.popitem(last=False)
    return result


class PlayerHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_request(self, code="-", size="-"):
        # Do not persist user search terms in access logs.
        pass

    def send_head(self):
        parts = urlsplit(self.path)
        if parts.path == "/api/music":
            query = parse_qs(parts.query).get("q", [""])[0].strip()
            if len(query) > 180:
                return self.send_error(400)
            body = json.dumps(catalog(query), ensure_ascii=False).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            if self.command == "GET":
                self.wfile.write(body)
            return None
        path = Path(self.translate_path(self.path)).resolve()
        if ROOT not in path.parents and path != ROOT:
            return self.send_error(404)
        if path.suffix in (".py", ".pyc") or any(
                p.startswith(".") for p in path.relative_to(ROOT).parts):
            return self.send_error(404)
        if path.is_file() and self.guess_type(str(path)).startswith("audio/"):
            return self.audio(path)
        return super().send_head()

    def audio(self, path):
        """Serve single byte ranges for seeking in the bundled tracks."""
        size = path.stat().st_size
        start, end = 0, size - 1
        match = re.fullmatch(r"bytes=(\d{0,16})-(\d{0,16})", self.headers.get("Range", ""))
        if match:
            first, last = match.groups()
            if first:
                start = int(first)
                if last:
                    end = min(end, int(last))
            else:
                start = max(0, size - int(last or 0))
            if start > end:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{size}")
                self.end_headers()
                return
            self.send_response(206)
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        else:
            self.send_response(200)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Type", self.guess_type(str(path)))
        self.send_header("Content-Length", str(end - start + 1))
        self.end_headers()
        if self.command == "GET":
            with path.open("rb") as stream:
                stream.seek(start)
                while start <= end:
                    chunk = stream.read(min(end - start + 1, 65536))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    start += len(chunk)

    def list_directory(self, path):
        return self.send_error(404)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", default=8765, type=int)
    args = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", args.port), PlayerHandler) as server:
        print(f"http://127.0.0.1:{server.server_port}/", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
