from __future__ import annotations

import hashlib
import time
from pathlib import Path
from typing import Callable
from urllib.parse import urlparse
from urllib.robotparser import RobotFileParser

import requests

USER_AGENT = "PantheonCorpusBuilder/1.0 (https://github.com/pantheon-personal; pantheon@example.com) python-requests"
DEFAULT_INTERVALS: dict[str, float] = {
    "www.gutenberg.org": 2.0,
    "gutenberg.org": 2.0,
    "gutenberg.pglaf.org": 2.0,
    "aleph.gutenberg.org": 2.0,
    "*": 0.6,
}


class Http:
    """Polite, rate-limited, disk-caching HTTP client."""

    def __init__(
        self,
        cache_dir: Path,
        min_interval: dict[str, float] | None = None,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
        session: requests.Session | None = None,
    ) -> None:
        self.cache_dir = Path(cache_dir)
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.min_interval = (
            dict(DEFAULT_INTERVALS) if min_interval is None else dict(min_interval)
        )
        self._clock = clock
        self._sleep = sleep
        self._session = session or requests.Session()
        self._session.headers["User-Agent"] = USER_AGENT
        self._session.headers["Accept"] = "text/html,application/xhtml+xml,application/xml;q=0.9,application/json,*/*;q=0.8"
        self._last_request: dict[str, float] = {}
        self._robots: dict[str, RobotFileParser | None] = {}

    def _cache_path(self, url: str) -> Path:
        digest = hashlib.sha256(url.encode("utf-8")).hexdigest()
        return self.cache_dir / f"{digest}.bin"

    def _wait_for_host(self, url: str) -> None:
        host = urlparse(url).netloc.lower()
        interval = self.min_interval.get(host, self.min_interval.get("*", 0.0))
        if interval <= 0:
            return
        last = self._last_request.get(host)
        now = self._clock()
        if last is not None:
            elapsed = now - last
            if elapsed < interval:
                self._sleep(interval - elapsed)
        self._last_request[host] = self._clock()

    def _fetch_bytes(self, url: str) -> bytes:
        resp = self._session.get(url, timeout=45)
        if resp.status_code == 403 and "wikisource.org" not in url and "gutenberg.org" not in url:
            resp = self._session.get(
                url,
                timeout=45,
                headers={
                    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
                },
            )
        resp.raise_for_status()
        return resp.content

    def get(self, url: str, *, use_cache: bool = True) -> bytes:
        path = self._cache_path(url)
        if use_cache and path.exists():
            return path.read_bytes()
        self._wait_for_host(url)
        data = self._fetch_bytes(url)
        if use_cache:
            path.write_bytes(data)
        return data

    def get_text(self, url: str, encoding: str = "utf-8") -> str:
        raw = self.get(url)
        try:
            return raw.decode(encoding)
        except UnicodeDecodeError:
            return raw.decode("latin-1", errors="replace")

    def can_fetch(self, url: str) -> bool:
        parsed = urlparse(url)
        base = f"{parsed.scheme}://{parsed.netloc}"
        if base not in self._robots:
            rp = RobotFileParser()
            try:
                robots_bytes = self.get(f"{base}/robots.txt")
                rp.parse(robots_bytes.decode("utf-8", errors="ignore").splitlines())
                self._robots[base] = rp
            except Exception:
                self._robots[base] = None
        rp = self._robots[base]
        if rp is None:
            return True
        return rp.can_fetch(USER_AGENT, url)
