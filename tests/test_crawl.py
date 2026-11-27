"""Crawler against a mocked site: one domain, robots.txt, page limit, de-duplicated URLs."""

import httpx
import pytest

from app.crawl import FETCH_BUDGET_FACTOR, CrawlBlockedError, CrawlError, crawl


def page(title: str, body: str, links: list[str]) -> str:
    anchors = "".join(f'<a href="{href}">link</a> ' for href in links)
    return (
        f"<html><head><title>{title}</title></head><body><nav>Menu</nav>"
        f"<main><h1>{title}</h1><p>{body} " + "Useful detail. " * 30 + f"</p>{anchors}</main>"
        "<footer>Footer</footer></body></html>"
    )


SITE = {
    "/robots.txt": "User-agent: *\nDisallow: /private\n",
    "/": page(
        "Home",
        "Welcome to Acme docs.",
        [
            "/guide?utm_source=newsletter",
            "/guide#install",
            "/guide/",
            "https://other.test/x",
            "/private/secret",
            "/faq?gclid=abc",
            "/logo.png",
        ],
    ),
    "/guide": page("Guide", "Install Acme with pip.", ["/", "/faq"]),
    "/faq": page("FAQ", "Refunds take five days.", ["/guide?fbclid=1"]),
    "/private/secret": page("Secret", "Should never be crawled.", []),
    "/sitemap.xml": (
        '<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
        "<url><loc>https://acme.test/faq</loc></url>"
        "<url><loc>https://acme.test/guide?utm_campaign=x</loc></url>"
        "<url><loc>https://elsewhere.test/page</loc></url></urlset>"
    ),
}


def make_client(requested: list[str]) -> httpx.AsyncClient:
    def handler(request: httpx.Request) -> httpx.Response:
        requested.append(str(request.url))
        if request.url.host != "acme.test":
            return httpx.Response(404)
        path = request.url.path.rstrip("/") or "/"
        body = SITE.get(path if path != "/robots.txt" else "/robots.txt")
        if body is None:
            return httpx.Response(404, text="missing")
        ctype = (
            "text/plain"
            if path.endswith(".txt")
            else ("application/xml" if path.endswith(".xml") else "text/html")
        )
        return httpx.Response(200, text=body, headers={"content-type": ctype})

    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


async def test_crawl_dedupes_respects_robots_and_stays_on_domain() -> None:
    requested: list[str] = []
    async with make_client(requested) as client:
        pages = await crawl("https://acme.test/?utm_medium=email", client=client)
    urls = sorted(p.url for p in pages)
    assert urls == ["https://acme.test/", "https://acme.test/faq", "https://acme.test/guide"]
    assert not any("private" in u or "other.test" in u or "logo.png" in u for u in requested)
    guide = next(p for p in pages if p.url.endswith("/guide"))
    text = " ".join(s.text for s in guide.doc.sections)
    assert "Install Acme" in text and "Footer" not in text  # main content only


async def test_page_limit() -> None:
    async with make_client([]) as client:
        pages = await crawl("https://acme.test/", max_pages=2, client=client)
    assert len(pages) == 2


async def test_sitemap_start() -> None:
    async with make_client([]) as client:
        pages = await crawl("https://acme.test/sitemap.xml", client=client)
    assert sorted(p.url for p in pages) == ["https://acme.test/faq", "https://acme.test/guide"]


async def test_unreachable_start_url_raises() -> None:
    async with make_client([]) as client:
        with pytest.raises(CrawlError):
            await crawl("https://acme.test/nope", client=client)


@pytest.mark.parametrize(
    "url",
    [
        "http://127.0.0.1/",
        "http://169.254.169.254/latest/",
        "http://10.1.2.3/admin",
        "http://[::1]/",
    ],
)
async def test_non_public_start_url_is_blocked(url: str) -> None:
    requested: list[str] = []
    async with make_client(requested) as client:
        with pytest.raises(CrawlBlockedError):
            await crawl(url, client=client)
    assert requested == []  # refused before any request


async def test_redirect_to_private_address_is_not_followed() -> None:
    requested: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requested.append(str(request.url))
        if request.url.host == "acme.test" and request.url.path == "/":
            return httpx.Response(
                302, headers={"location": "http://169.254.169.254/latest/meta-data"}
            )
        return httpx.Response(404)

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        with pytest.raises(CrawlError):
            await crawl("https://acme.test/", client=client)
    assert not any("169.254" in u for u in requested)


async def test_requests_are_bounded_when_pages_yield_nothing() -> None:
    requested: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requested.append(str(request.url))
        if request.url.path == "/robots.txt":
            return httpx.Response(404)
        n = int(request.url.path.strip("/") or 0)
        # every page is noindex (never stored) and links to two new pages
        html = (
            '<html><head><meta name="robots" content="noindex"></head><body>'
            f'<a href="/{2 * n + 1}">a</a><a href="/{2 * n + 2}">b</a></body></html>'
        )
        return httpx.Response(200, text=html, headers={"content-type": "text/html"})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        with pytest.raises(CrawlError):
            await crawl("https://acme.test/", max_pages=4, client=client)
    pages_requested = [u for u in requested if not u.endswith("/robots.txt")]
    assert len(pages_requested) == 4 * FETCH_BUDGET_FACTOR


async def test_oversized_response_is_skipped() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/":
            return httpx.Response(
                200, text=page("Home", "Hi.", ["/big"]), headers={"content-type": "text/html"}
            )
        if request.url.path == "/big":
            return httpx.Response(200, content=b"x" * 2048, headers={"content-type": "text/html"})
        return httpx.Response(404)

    from app.config import get_settings

    s = get_settings()
    old = s.crawl_max_bytes
    s.crawl_max_bytes = 2000
    try:
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            pages = await crawl("https://acme.test/", client=client)
    finally:
        s.crawl_max_bytes = old
    assert [p.url for p in pages] == ["https://acme.test/"]
