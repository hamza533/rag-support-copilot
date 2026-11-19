"""Single-domain crawler: start URL or sitemap, robots.txt, page limit, URL de-duplication.

Static or server-rendered HTML only (no headless browser, by design).
"""

from __future__ import annotations

import asyncio
import logging
from collections import deque
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from html.parser import HTMLParser
from urllib.parse import urlsplit
from urllib.robotparser import RobotFileParser

import httpx
from defusedxml import ElementTree

from app.config import get_settings
from app.parse import ParsedDoc, parse_html
from app.retry import with_retry
from app.urlnorm import InvalidURLError, normalize_url, same_site

log = logging.getLogger(__name__)

SKIP_EXTENSIONS = (
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".svg",
    ".webp",
    ".ico",
    ".css",
    ".js",
    ".json",
    ".zip",
    ".gz",
    ".mp4",
    ".mp3",
    ".woff",
    ".woff2",
    ".ttf",
    ".pdf",
    ".xml",
    ".txt",
)


class CrawlError(RuntimeError):
    pass


@dataclass
class Page:
    url: str
    doc: ParsedDoc


class _LinkParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.links: list[str] = []
        self.canonical: str | None = None
        self.noindex = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        a = dict(attrs)
        if tag == "a" and a.get("href"):
            rel = (a.get("rel") or "").lower()
            if "nofollow" not in rel:
                self.links.append(a["href"] or "")
        elif tag == "link" and (a.get("rel") or "").lower() == "canonical" and a.get("href"):
            self.canonical = a["href"]
        elif tag == "meta" and (a.get("name") or "").lower() == "robots":
            if "noindex" in (a.get("content") or "").lower():
                self.noindex = True


def _is_sitemap(url: str) -> bool:
    return urlsplit(url).path.lower().endswith((".xml", "sitemap", "sitemap.xml"))


async def _fetch(client: httpx.AsyncClient, url: str) -> httpx.Response:
    async def call() -> httpx.Response:
        r = await client.get(url, follow_redirects=True)
        if r.status_code >= 500 or r.status_code == 429:
            r.raise_for_status()
        return r

    return await with_retry(call, attempts=3, base=1.0, what="crawl_fetch")


async def _robots(client: httpx.AsyncClient, root: str) -> RobotFileParser:
    rp = RobotFileParser()
    parts = urlsplit(root)
    try:
        r = await _fetch(client, f"{parts.scheme}://{parts.netloc}/robots.txt")
        rp.parse(r.text.splitlines() if r.status_code == 200 else [])
    except httpx.HTTPError:
        rp.parse([])  # unreachable robots.txt: treat as allow-all, like major crawlers
    return rp


async def _sitemap_urls(client: httpx.AsyncClient, url: str, depth: int = 0) -> list[str]:
    r = await _fetch(client, url)
    r.raise_for_status()
    root = ElementTree.fromstring(r.content)
    locs = [el.text.strip() for el in root.iter() if el.tag.endswith("loc") and el.text]
    if root.tag.endswith("sitemapindex") and depth < 1:
        nested: list[str] = []
        for loc in locs:
            nested.extend(await _sitemap_urls(client, loc, depth + 1))
        return nested
    return locs


async def crawl(
    start_url: str,
    *,
    max_pages: int | None = None,
    client: httpx.AsyncClient | None = None,
    on_progress: Callable[[int, int, str], Awaitable[None]] | None = None,
) -> list[Page]:
    """Crawl from `start_url` (a page or a sitemap). Returns pages with extracted content.

    Raises CrawlError if the start URL itself can't be fetched, or no page had content.
    """
    s = get_settings()
    limit = max(1, min(max_pages or s.crawl_max_pages, s.crawl_max_pages))
    own_client = client is None
    client = client or httpx.AsyncClient(
        timeout=s.crawl_timeout_s, headers={"User-Agent": s.crawl_user_agent}
    )
    try:
        root = normalize_url(start_url)
        robots = await _robots(client, root)
        ua = s.crawl_user_agent

        queue: deque[str] = deque()
        # A sitemap is the site's own page list: crawl exactly those pages, don't follow links.
        follow_links = not _is_sitemap(root)
        if not follow_links:
            try:
                seeds = await _sitemap_urls(client, root)
            except (httpx.HTTPError, ElementTree.ParseError) as exc:
                raise CrawlError(f"could not read sitemap: {exc}") from exc
            for u in seeds:
                try:
                    nu = normalize_url(u)
                except InvalidURLError:
                    continue
                if same_site(nu, root):
                    queue.append(nu)
        else:
            queue.append(root)

        seen: set[str] = set(queue)
        pages: list[Page] = []
        stored: set[str] = set()
        fetched = 0
        while queue and len(pages) < limit:
            url = queue.popleft()
            if not robots.can_fetch(ua, url):
                log.info("robots_disallow", extra={"url": url})
                continue
            try:
                resp = await _fetch(client, url)
            except httpx.HTTPError as exc:
                if fetched == 0 and not pages and url == root:
                    raise CrawlError(f"could not fetch start URL: {exc}") from exc
                continue
            fetched += 1
            if resp.status_code != 200:
                if url == root and not pages:
                    raise CrawlError(f"start URL returned HTTP {resp.status_code}")
                continue
            ctype = resp.headers.get("content-type", "")
            if "html" not in ctype:
                continue
            final = normalize_url(str(resp.url))
            if not same_site(final, root):
                continue
            html = resp.text
            lp = _LinkParser()
            try:
                lp.feed(html)
            except Exception:  # noqa: S112 - malformed HTML: keep what was parsed
                continue
            canonical = final
            if lp.canonical:
                try:
                    c = normalize_url(lp.canonical, base=final)
                    if same_site(c, root):
                        canonical = c
                except InvalidURLError:
                    pass
            for href in lp.links if follow_links else []:
                try:
                    link = normalize_url(href, base=final)
                except InvalidURLError:
                    continue
                if (
                    link not in seen
                    and same_site(link, root)
                    and not urlsplit(link).path.lower().endswith(SKIP_EXTENSIONS)
                ):
                    seen.add(link)
                    queue.append(link)
            if lp.noindex or canonical in stored:
                continue
            doc = await asyncio.to_thread(parse_html, html, canonical)
            if doc.sections:
                stored.add(canonical)
                pages.append(Page(canonical, doc))
            if on_progress:
                await on_progress(len(pages), limit, canonical)
        if not pages:
            raise CrawlError("no pages with readable content were found")
        return pages
    finally:
        if own_client:
            await client.aclose()
