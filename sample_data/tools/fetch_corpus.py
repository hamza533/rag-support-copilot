"""Re-fetch the demo corpus (FastAPI English docs, MIT) into sample_data/corpus/.

Usage (stdlib only, run isolated):
    python -I sample_data/tools/fetch_corpus.py                 # pinned SHA below
    python -I sample_data/tools/fetch_corpus.py --sha latest    # current master

Files are downloaded byte-for-byte from raw.githubusercontent.com at one commit,
checked against the git blob SHA-1 from the trees API, and written under the same
relative path they have below docs/en/docs/. The upstream LICENSE at the same
commit is saved as sample_data/LICENSE-fastapi-docs.txt.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
import time
import urllib.request
from pathlib import Path

REPO = "fastapi/fastapi"
PINNED_SHA = "05e6df7e906c3decba377c37548019973f40bf15"
DOCS_PREFIX = "docs/en/docs/"
MAX_BYTES = 60_000

PAGES = [
    "index.md",
    "features.md",
    "async.md",
    "python-types.md",
    "fastapi-cli.md",
    # tutorial
    "tutorial/index.md",
    "tutorial/first-steps.md",
    "tutorial/path-params.md",
    "tutorial/query-params.md",
    "tutorial/body.md",
    "tutorial/query-params-str-validations.md",
    "tutorial/path-params-numeric-validations.md",
    "tutorial/query-param-models.md",
    "tutorial/body-multiple-params.md",
    "tutorial/body-fields.md",
    "tutorial/body-nested-models.md",
    "tutorial/schema-extra-example.md",
    "tutorial/extra-data-types.md",
    "tutorial/cookie-params.md",
    "tutorial/header-params.md",
    "tutorial/cookie-param-models.md",
    "tutorial/header-param-models.md",
    "tutorial/response-model.md",
    "tutorial/extra-models.md",
    "tutorial/response-status-code.md",
    "tutorial/request-forms.md",
    "tutorial/request-form-models.md",
    "tutorial/request-files.md",
    "tutorial/request-forms-and-files.md",
    "tutorial/handling-errors.md",
    "tutorial/path-operation-configuration.md",
    "tutorial/encoder.md",
    "tutorial/body-updates.md",
    "tutorial/dependencies/index.md",
    "tutorial/dependencies/classes-as-dependencies.md",
    "tutorial/dependencies/sub-dependencies.md",
    "tutorial/dependencies/dependencies-in-path-operation-decorators.md",
    "tutorial/dependencies/global-dependencies.md",
    "tutorial/dependencies/dependencies-with-yield.md",
    "tutorial/security/index.md",
    "tutorial/security/first-steps.md",
    "tutorial/security/get-current-user.md",
    "tutorial/security/simple-oauth2.md",
    "tutorial/security/oauth2-jwt.md",
    "tutorial/middleware.md",
    "tutorial/cors.md",
    "tutorial/sql-databases.md",
    "tutorial/bigger-applications.md",
    "tutorial/background-tasks.md",
    "tutorial/metadata.md",
    "tutorial/static-files.md",
    "tutorial/testing.md",
    "tutorial/debugging.md",
    "tutorial/server-sent-events.md",
    "tutorial/stream-json-lines.md",
    "tutorial/frontend.md",
    # advanced
    "advanced/path-operation-advanced-configuration.md",
    "advanced/additional-status-codes.md",
    "advanced/response-directly.md",
    "advanced/custom-response.md",
    "advanced/response-cookies.md",
    "advanced/response-headers.md",
    "advanced/response-change-status-code.md",
    "advanced/advanced-dependencies.md",
    "advanced/security/http-basic-auth.md",
    "advanced/security/oauth2-scopes.md",
    "advanced/using-request-directly.md",
    "advanced/middleware.md",
    "advanced/sub-applications.md",
    "advanced/behind-a-proxy.md",
    "advanced/templates.md",
    "advanced/websockets.md",
    "advanced/events.md",
    "advanced/testing-dependencies.md",
    "advanced/async-tests.md",
    "advanced/settings.md",
    "advanced/wsgi.md",
    "advanced/request-body-limits.md",
    # deployment
    "deployment/versions.md",
    "deployment/fastapicloud.md",
    "deployment/https.md",
    "deployment/manually.md",
    "deployment/concepts.md",
    "deployment/docker.md",
    "deployment/server-workers.md",
]


def _get(url: str, accept: str = "application/vnd.github+json") -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "corpus-fetch", "Accept": accept})
    for attempt in range(5):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read()
        except Exception:
            if attempt == 4:
                raise
            time.sleep(2**attempt)
    raise AssertionError


def _blob_sha(data: bytes) -> str:
    return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--sha", default=PINNED_SHA, help="commit SHA, or 'latest' for master")
    ap.add_argument("--out", type=Path, default=Path(__file__).resolve().parents[1])
    args = ap.parse_args()

    sha = args.sha
    if sha == "latest":
        sha = json.loads(_get(f"https://api.github.com/repos/{REPO}/commits/master"))["sha"]
    tree = json.loads(_get(f"https://api.github.com/repos/{REPO}/git/trees/{sha}?recursive=1"))
    blobs = {e["path"]: e for e in tree["tree"] if e["type"] == "blob"}

    corpus = args.out / "corpus"
    total = 0
    for rel in PAGES:
        entry = blobs.get(DOCS_PREFIX + rel)
        if entry is None:
            sys.exit(f"missing upstream: {rel}")
        if entry["size"] > MAX_BYTES:
            sys.exit(f"too large: {rel} ({entry['size']} bytes)")
        data = _get(f"https://raw.githubusercontent.com/{REPO}/{sha}/{DOCS_PREFIX}{rel}", "*/*")
        if _blob_sha(data) != entry["sha"]:
            sys.exit(f"blob hash mismatch: {rel}")
        dest = corpus / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
        total += len(data)

    lic = _get(f"https://raw.githubusercontent.com/{REPO}/{sha}/LICENSE", "*/*")
    (args.out / "LICENSE-fastapi-docs.txt").write_bytes(lic)
    print(f"commit {sha}: {len(PAGES)} files, {total} bytes -> {corpus}")


if __name__ == "__main__":
    main()
