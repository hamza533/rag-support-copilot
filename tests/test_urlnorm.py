import pytest

from app.urlnorm import InvalidURLError, normalize_url, same_site


@pytest.mark.parametrize(
    "raw",
    [
        "https://Example.com/docs/page",
        "https://example.com/docs/page/",
        "https://example.com/docs/page?utm_source=x&utm_medium=y",
        "https://example.com/docs/page#section-2",
        "https://example.com:443/docs/page?gclid=abc",
        "HTTPS://EXAMPLE.COM/docs//page?fbclid=123#top",
        "https://example.com/docs/./other/../page",
    ],
)
def test_tracking_fragments_slashes_and_case_collapse(raw: str) -> None:
    assert normalize_url(raw) == "https://example.com/docs/page"


def test_keeps_meaningful_query_sorted() -> None:
    assert normalize_url("https://x.io/s?b=2&a=1&utm_campaign=z") == "https://x.io/s?a=1&b=2"


def test_root_keeps_slash_and_relative_urls_resolve() -> None:
    assert normalize_url("https://x.io") == "https://x.io/"
    assert normalize_url("../b/", base="https://x.io/a/c/") == "https://x.io/a/b"


def test_path_case_is_preserved() -> None:
    assert normalize_url("https://x.io/Docs/API") == "https://x.io/Docs/API"


@pytest.mark.parametrize("raw", ["javascript:alert(1)", "mailto:a@b.c", "ftp://x.io/f", "/rel"])
def test_rejects_non_http(raw: str) -> None:
    with pytest.raises(InvalidURLError):
        normalize_url(raw)


def test_same_site() -> None:
    assert same_site("https://x.io/a", "https://x.io/")
    assert not same_site("https://sub.x.io/a", "https://x.io/")
    assert not same_site("http://x.io/a", "https://x.io/")


def test_ipv6_host_keeps_brackets() -> None:
    assert normalize_url("http://[::1]:8080/a/") == "http://[::1]:8080/a"
    assert normalize_url("http://[2001:db8::1]/") == "http://[2001:db8::1]/"
