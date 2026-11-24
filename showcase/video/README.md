# Showcase video

A ~41 s, 1920×1080 product video made with [Remotion](https://www.remotion.dev) from real
screenshots of the running stack. Design spec and storyboard: [SPEC.md](SPEC.md).

## Render

1. Capture: `scripts/showcase/video-capture.mjs` (Playwright, see `scripts/showcase/README.md`) writes
   `public/textures/*.png`, `public/fonts/*` and `public/layout.json`. `ONLY=widget,idk` asks the
   widget two live questions; `ONLY=composer,dashboard,sources,fonts` needs no model calls.
2. Render (Docker, node_modules in the `rsc-video-nm` volume):

   ```bash
   scripts/showcase/remotion.sh render src/index.ts Showcase out/support-copilot-showcase.mp4
   scripts/showcase/remotion.sh render src/index.ts Showcase out/support-copilot-showcase-nobgm.mp4 --props=props-nobgm.json
   ```

   `npm install` first if the volume is empty. Stills: `remotion.sh still src/index.ts Showcase out/qa/f300.png --frame=300`.

## Structure

- `src/Main.tsx`: shot table (`SHOTS`, single source of truth), focus hand-off transitions, captions, BGM and the SFX cue list (each cue relative to its shot).
- `src/scenes/*`: one file per shot type; each header names the video-shotcraft card it follows and the parameters kept.
- `public/audio/ATTRIBUTION.md`: sources of the music and sound effects (Mixkit).

Remotion is free for individuals and companies of up to three people; larger companies need a company license.
