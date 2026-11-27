"""Single-domain crawler: start URL or sitemap, robots.txt, page limit, URL de-duplication.

Static or server-rendered HTML only (no headless browser, by design).
"""

from __future__ import annotations

import asyncio
import ipaddress
import logging
import socket
from collections import deque
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit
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


FETCH_BUDGET_FACTOR = 5  # at most limit × 5 requests per crawl


class CrawlError(RuntimeError):
    pass


class CrawlBlockedError(CrawlError):
    """The start URL is not allowed (non-public address); retrying can't help."""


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


class BlockedURLError(httpx.HTTPError):
    """The URL points at a loopback, private, link-local or otherwise non-public address."""


class ResponseTooLargeError(httpx.HTTPError):
    """The response body is larger than CRAWL_MAX_BYTES."""


MAX_REDIRECTS = 5


async def assert_public_url(url: str) -> None:
    """Refuse non-public destinations (SSRF): internal services, cloud metadata, localhost.

    Checked before every request, including each redirect hop. Hosts that don't resolve are
    left to fail on connect. CRAWL_ALLOW_PRIVATE=true turns this off for intranet docs.
    """
    if get_settings().crawl_allow_private:
        return
    host = (urlsplit(url).hostname or "").split("%")[0]
    try:
        addrs = {ipaddress.ip_address(host)}
    except ValueError:
        try:
            infos = await asyncio.to_thread(socket.getaddrinfo, host, None)
        except (socket.gaierror, UnicodeError):
            return
        addrs = {ipaddress.ip_address(str(i[4][0]).split("%")[0]) for i in infos}
    if any(not a.is_global for a in addrs):
        raise BlockedURLError(f"refusing to fetch a non-public address: {host}")


async def _read_capped(r: httpx.Response, max_bytes: int) -> bytes:
    declared = r.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > max_bytes:
        raise ResponseTooLargeError(f"response is larger than {max_bytes} bytes")
    body = bytearray()
    async for chunk in r.aiter_bytes():
        body.extend(chunk)
        if len(body) > max_bytes:
            raise ResponseTooLargeError(f"response is larger than {max_bytes} bytes")
    return bytes(body)


async def _fetch(client: httpx.AsyncClient, url: str) -> httpx.Response:
    """GET with manual redirects (each hop is checked by assert_public_url) and a body cap."""
    max_bytes = get_settings().crawl_max_bytes

    async def call() -> httpx.Response:
        current = url
        for _ in range(MAX_REDIRECTS + 1):
            await assert_public_url(current)
            async with client.stream("GET", current, follow_redirects=False) as r:
                location = r.headers.get("location")
                if r.is_redirect and location:
                    current = urljoin(str(r.url), location)
                    continue
                if r.status_code >= 500 or r.status_code == 429:
                    r.raise_for_status()
                body = await _read_capped(r, max_bytes)
                return httpx.Response(
                    r.status_code, headers=r.headers, content=body, request=r.request
                )
        raise httpx.TooManyRedirects(f"more than {MAX_REDIRECTS} redirects")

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
        try:
            await assert_public_url(root)
        except BlockedURLError as exc:
            raise CrawlBlockedError(str(exc)) from exc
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
        requests = 0
        # Pages that yield nothing (noindex, duplicates, non-HTML, redirects off-site) don't
        # count toward `limit`, so bound the requests too.
        max_fetches = limit * FETCH_BUDGET_FACTOR
        while queue and len(pages) < limit and requests < max_fetches:
            url = queue.popleft()
            if not robots.can_fetch(ua, url):
                log.info("robots_disallow", extra={"url": url})
                continue
            requests += 1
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
