"""Read-only observations of the administrator-approved application URL.

The URL and paths are backend configuration only. This module never accepts a
URL from a request and never performs a write against the observed application.
"""

from datetime import datetime, timezone
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse
from uuid import uuid4
import re

import httpx
from fastapi import HTTPException

from .config import os


class _PageParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.title = ""
        self.headings = []
        self.controls = []
        self.links = []
        self._parts = []
        self._active = []
        self._skip = 0

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag in {"script", "style", "noscript", "template"}:
            self._skip += 1
        if tag in {"title", "h1", "h2", "h3", "h4", "button", "a", "label"}:
            self._active.append((tag, attrs))
        if tag == "input" and attrs.get("type", "text").casefold() not in {"hidden", "submit"}:
            label = attrs.get("aria-label") or attrs.get("placeholder") or attrs.get("name") or "input"
            self.controls.append(label[:160])

    def handle_endtag(self, tag):
        if tag in {"script", "style", "noscript", "template"} and self._skip:
            self._skip -= 1
        for index in range(len(self._active) - 1, -1, -1):
            if self._active[index][0] == tag:
                self._active.pop(index)
                break

    def handle_data(self, data):
        if self._skip:
            return
        value = " ".join(data.split())
        if not value:
            return
        self._parts.append(value)
        for tag, attrs in self._active:
            if tag == "title":
                self.title = f"{self.title} {value}".strip()
            elif tag in {"h1", "h2", "h3", "h4"}:
                self.headings.append(value[:240])
            elif tag == "button":
                self.controls.append(value[:160])
            elif tag == "a":
                href = attrs.get("href", "")
                self.links.append({"text": value[:160], "href": href[:500]})


def _paths():
    raw = os.getenv("OBSERVED_APP_PATHS", "")
    paths = []
    for value in raw.split(","):
        path = value.strip()
        if not path:
            continue
        if not path.startswith("/") or path.startswith("//") or urlparse(path).scheme or urlparse(path).netloc:
            raise HTTPException(500, "OBSERVED_APP_PATHS must contain relative paths only.")
        paths.append(path.split("?", 1)[0] or "/")
    return list(dict.fromkeys(paths))


def observation_config():
    raw_url = os.getenv("OBSERVED_APP_URL", "").strip()
    parsed = urlparse(raw_url)
    configured = bool(raw_url and parsed.scheme in {"http", "https"} and parsed.netloc and not parsed.username and not parsed.password)
    return {
        "enabled": os.getenv("OBSERVATION_ENABLED", "false").strip().casefold() == "true",
        "configured": configured,
        "paths": _paths() if configured else [],
        "screenshots_enabled": os.getenv("OBSERVATION_SCREENSHOTS_ENABLED", "false").strip().casefold() == "true",
    }


def _approved_url(path: str):
    raw_url = os.getenv("OBSERVED_APP_URL", "").strip()
    parsed = urlparse(raw_url)
    if not raw_url or parsed.scheme not in {"http", "https"} or not parsed.netloc or parsed.username or parsed.password:
        raise HTTPException(503, "No valid approved application URL is configured.")
    target = urljoin(raw_url.rstrip("/") + "/", path.lstrip("/"))
    target_parsed = urlparse(target)
    if target_parsed.scheme != parsed.scheme or target_parsed.netloc != parsed.netloc:
        raise HTTPException(500, "Observation path escaped the approved application origin.")
    return target


def parse_page(html: str, base_url: str):
    parser = _PageParser()
    parser.feed(html[:500_000])
    links = []
    for link in parser.links[:80]:
        href = link["href"]
        absolute = urljoin(base_url, href)
        parsed = urlparse(absolute)
        links.append({"text": link["text"], "path": parsed.path or "/"})
    text = re.sub(r"\s+", " ", " ".join(parser._parts)).strip()[:20_000]
    return {"title": parser.title[:240], "headings": parser.headings[:40], "controls": parser.controls[:80], "links": links, "text": text}


def collect_observations():
    from .store import save
    config = observation_config()
    if not config["enabled"]:
        raise HTTPException(409, "Application observation is disabled. Set OBSERVATION_ENABLED=true in the backend .env.")
    if not config["configured"]:
        raise HTTPException(503, "Configure OBSERVED_APP_URL in the backend .env before refreshing observations.")
    results = []
    observed_at = datetime.now(timezone.utc).isoformat()
    with httpx.Client(follow_redirects=False, timeout=15, headers={"User-Agent": "ProjectPilot-Observation/1.0"}) as client:
        for path in config["paths"]:
            target = _approved_url(path)
            try:
                response = client.get(target)
                if response.status_code >= 300 and response.status_code < 400:
                    raise RuntimeError("redirects are not followed")
                page = parse_page(response.text, target)
                record = {"id": uuid4().hex, "path": path, "observed_at": observed_at, "status_code": response.status_code,
                          "observation_source": "Approved application (read-only)", "screenshots": [], **page}
            except (httpx.HTTPError, RuntimeError) as exc:
                record = {"id": uuid4().hex, "path": path, "observed_at": observed_at, "status_code": None,
                          "observation_source": "Approved application (read-only)", "screenshots": [], "error": str(exc),
                          "title": "", "headings": [], "controls": [], "links": [], "text": ""}
            save("observations", record["id"], record)
            results.append(record)
    return results


def list_observations():
    from .store import read
    rows = list(read("observations").values())
    rows.sort(key=lambda row: row.get("observed_at", ""), reverse=True)
    return [{key: row.get(key) for key in ("id", "path", "observed_at", "status_code", "title", "headings", "controls", "error", "observation_source")} for row in rows]


def context(question: str):
    from .store import read
    wanted = {x for x in re.findall(r"[a-z0-9][a-z0-9_-]{2,}", question.casefold())}
    candidates = []
    for row in read("observations").values():
        body = " ".join(str(row.get(key, "")) for key in ("path", "title", "headings", "controls", "text"))
        score = len(wanted & set(re.findall(r"[a-z0-9][a-z0-9_-]{2,}", body.casefold())))
        if score or not wanted:
            source = f"Observed app {row.get('path', '/')} · {row.get('observed_at', '')}"
            candidates.append((score + 2, source, body[:6000]))
    candidates.sort(reverse=True)
    return [{"source": source, "text": text} for _, source, text in candidates[:8]]
