# Sample data sources

> **Synthetic test page:** `injection/request-timeouts.md` is **not** FastAPI documentation. It is a made-up page ("Configuring request timeouts" for a fictional "Acme Gateway") that contains a deliberate prompt-injection paragraph. It is used only by the prompt-injection test (`eval/injection.jsonl`), is seeded only with the injection option, and is stored under the URL `https://example.com/request-timeouts/`. Do not treat its content as real.

## Demo knowledge base: FastAPI documentation

`corpus/` holds a subset of the English documentation of [FastAPI](https://fastapi.tiangolo.com/).

| | |
|---|---|
| Upstream repository | <https://github.com/fastapi/fastapi>, folder `docs/en/docs/` |
| Pinned commit | `05e6df7e906c3decba377c37548019973f40bf15` (head of `master`, committed 2026-11-18) |
| Downloaded | 2026-11-19 |
| License | MIT, Copyright (c) 2018 Sebastián Ramírez. The full text is in [`LICENSE-fastapi-docs.txt`](LICENSE-fastapi-docs.txt), taken from the repository's `LICENSE` at the same commit. |
| Files | 85 Markdown files |
| Total size | 612,149 bytes (about 598 KiB) |

The files are byte-identical to the upstream files at that commit (each one was checked against its git blob SHA-1). Nothing was edited.

### What is included

| Folder | Files | Contents |
|---|---|---|
| (top level) | 5 | `index.md`, `features.md`, `async.md`, `python-types.md`, `fastapi-cli.md` |
| `tutorial/` | 40 | The whole tutorial except the sub-folders below |
| `tutorial/dependencies/` | 6 | All dependency pages |
| `tutorial/security/` | 5 | All security pages |
| `advanced/` | 20 | Custom responses, cookies, headers, status codes, advanced dependencies, middleware, sub-applications, behind a proxy, templates, WebSockets, lifespan events, testing dependencies, async tests, settings, WSGI, request body limits, and more |
| `advanced/security/` | 2 | HTTP Basic auth, OAuth2 scopes |
| `deployment/` | 7 | Versions, FastAPI Cloud, HTTPS, running a server manually, deployment concepts, Docker, server workers |

The exact list is `PAGES` in [`tools/fetch_corpus.py`](tools/fetch_corpus.py).

Left out on purpose: translations, `release-notes.md` (about 740 KB), the reference (API) pages, the how-to recipes, contributing/management/people/sponsor/newsletter pages, external links, benchmarks, alternatives and history pages, and anything over 60 KB.

### Code examples are mostly missing

The upstream pages pull most of their code in with include lines such as `{* ../../docs_src/first_steps/tutorial001.py *}`. Our parser drops those lines, so the indexed text is the prose plus the few code blocks written inline in the Markdown. The evaluation questions in `eval/testset.jsonl` are written so they can be answered from the prose alone.

### File path to public URL

The seeder (`app/cli.py`, `canonical_url()`) stores each file under its public docs URL:

| File in `corpus/` | URL |
|---|---|
| `index.md` | `https://fastapi.tiangolo.com/` |
| `<dir>/index.md` | `https://fastapi.tiangolo.com/<dir>/` (e.g. `tutorial/index.md` → `https://fastapi.tiangolo.com/tutorial/`) |
| `<path>.md` | `https://fastapi.tiangolo.com/<path>/` (e.g. `tutorial/first-steps.md` → `https://fastapi.tiangolo.com/tutorial/first-steps/`) |

Files in `injection/` are stored as `https://example.com/<file name without .md>/`.

### Re-fetching

The script uses only the Python standard library:

```bash
# The same files at the pinned commit (overwrites corpus/ and LICENSE-fastapi-docs.txt)
python -I sample_data/tools/fetch_corpus.py

# The same page list at the current head of master
python -I sample_data/tools/fetch_corpus.py --sha latest
```

It lists the files with the GitHub git trees API, downloads each one from `https://raw.githubusercontent.com/fastapi/fastapi/<sha>/docs/en/docs/<path>`, checks it against its git blob hash, and writes it to `corpus/<path>`. It stops with an error if a page is missing upstream or is over 60 KB. With `--sha latest`, pages may have changed, so check `eval/testset.jsonl` again afterwards.
