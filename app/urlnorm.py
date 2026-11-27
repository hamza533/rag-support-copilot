"""URL normalization so the same page is never stored twice."""

import posixpath
from urllib.parse import parse_qsl, urlencode, urljoin, urlsplit, urlunsplit

TRACKING_PARAMS = {"gclid", "fbclid", "msclkid", "dclid", "yclid", "mc_cid", "mc_eid", "_ga"}
DEFAULT_PORTS = {"http": 80, "https": 443}


class InvalidURLError(ValueError):
    pass


def normalize_url(url: str, base: str | None = None) -> str:
    """Return the canonical form of an http(s) URL.

    - resolves relative URLs against `base`
    - lower-cases scheme and host, drops default ports and userinfo
    - removes the fragment and tracking parameters (utm_*, gclid, fbclid, ...)
    - sorts the remaining query parameters
    - resolves `.`/`..` segments, collapses `//`, and removes the trailing slash
      (except for the root path)

    Path case is kept: paths are case-sensitive on most servers (RFC 3986 §6.2.2.1), so
    lower-casing them would point at a different, often missing, page.
    """
    raw = urljoin(base, url.strip()) if base else url.strip()
    parts = urlsplit(raw)
    scheme = parts.scheme.lower()
    if scheme not in DEFAULT_PORTS:
        raise InvalidURLError(f"unsupported URL scheme: {parts.scheme or '(none)'}")
    host = (parts.hostname or "").lower().rstrip(".")
    if not host:
        raise InvalidURLError("URL has no host")
    netloc = f"[{host}]" if ":" in host else host  # IPv6 literals keep their brackets
    if parts.port and parts.port != DEFAULT_PORTS[scheme]:
        netloc = f"{netloc}:{parts.port}"

    path = parts.path or "/"
    while "//" in path:
        path = path.replace("//", "/")
    trailing = path.endswith("/")
    path = posixpath.normpath(path)
    if path in (".", ""):
        path = "/"
    if trailing and path != "/":
        path += "/"
    if path != "/":
        path = path.rstrip("/")

    query = [
        (k, v)
        for k, v in parse_qsl(parts.query, keep_blank_values=True)
        if not k.lower().startswith("utm_") and k.lower() not in TRACKING_PARAMS
    ]
    query.sort()
    return urlunsplit((scheme, netloc, path, urlencode(query), ""))


def same_site(url: str, root: str) -> bool:
    """True when `url` is on exactly the same scheme+host(+port) as `root`."""
    a, b = urlsplit(url), urlsplit(root)
    return (a.scheme, a.netloc) == (b.scheme, b.netloc)
