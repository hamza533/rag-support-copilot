# Showcase assets

Portfolio screenshots and the showcase video are made from the running local stack.

## Screenshots

1. Start the stack (`docker compose up -d`), seed the docs (`make seed`) and create an admin
   (`make create-admin EMAIL=admin@example.com`). For realistic dashboards, ask the widget a few
   questions first (answers need `LLM_PROVIDER=gemini` and a key).
2. Raw 2x screenshots (admin pages + widget on `/widget-test`) into `showcase/screenshots/raw/`:

   ```bash
   ADMIN_EMAIL=... ADMIN_PASSWORD=... \
   docker run --rm --network host --ipc=host -e ADMIN_EMAIL -e ADMIN_PASSWORD -e OUT=/out \
     -v "$PWD/scripts/showcase:/s:ro" -v "$PWD/showcase/screenshots/raw:/out" \
     mcr.microsoft.com/playwright:v1.49.1-noble sh -c "cd /tmp && npm i playwright@1.49.1 && cp /s/capture.mjs . && node capture.mjs"
   ```

   `ONLY=overview,widget` limits the run to some shots. The widget shots ask live questions.
3. Framed portfolio images (4:3, plus a 16:9 cover) into `showcase/screenshots/portfolio/`:
   same command with `portfolio.mjs`, `-e RAW=/raw -e OUT=/out` and the raw folder mounted at
   `/raw`. Fonts are the admin's own Geist/Inter, read from the running admin on :3000.

Numbers on `07-measured-accuracy` come from `eval/results.json` (hybrid setup); update the slide
if you re-run `make eval`.
