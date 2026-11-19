"""Crawler against a mocked site: one domain, robots.txt, page limit, de-duplicated URLs."""

import httpx
import pytest

from app.crawl import CrawlError, crawl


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
