# Video Generator

Generate MP4 videos from a JSON spec — text slides with background colors or
images, fade transitions, and optional background audio. Ships with a bundled
ffmpeg (`@ffmpeg-installer/ffmpeg`), so there is nothing to install besides
Node.

## Quick start

```bash
npm install
npm run demo          # renders examples/demo.json → demo.mp4
```

Or start from a template:

```bash
npx videogen init my-video.json
# edit my-video.json, then:
npx videogen my-video.json -o my-video.mp4
```

## Spec format

```jsonc
{
  "width": 1280,          // must be even (default 1280)
  "height": 720,          // must be even (default 720)
  "fps": 30,              // default 30
  "audio": "music.mp3",   // optional; looped and trimmed to video length
  "fontFile": "path.ttf", // optional; a system font is auto-detected
  "defaults": {           // per-slide defaults, all optional
    "duration": 4,        // seconds per slide
    "fade": 0.5,          // fade in/out seconds (0 disables)
    "background": "#111827",
    "textColor": "white",
    "subtitleColor": "#d1d5db",
    "fontSize": 64,
    "subtitleFontSize": 36
  },
  "slides": [
    {
      "text": "Main heading",        // supports \n for line breaks
      "subtitle": "Smaller line under it",
      "background": "#1d4ed8",       // color name, #hex, or an image path
      "duration": 3                  // any default can be overridden per slide
    },
    { "text": "Photo slide", "background": "photos/cover.jpg" }
  ]
}
```

- **Backgrounds** — a CSS-style color (`#1d4ed8`, `red`) fills the frame; a
  path ending in `.png/.jpg/.jpeg/.webp/.bmp/.gif` is scaled and cropped to
  fill it. Relative paths resolve against the spec file's directory.
- **Audio** — if shorter than the video it loops; the output always ends with
  the last slide.
- **Fonts** — common DejaVu/Liberation/Arial locations are tried
  automatically; set `fontFile` to use your own.

## CLI

```
videogen <spec.json> [-o output.mp4] [--verbose] [--keep-temp]
videogen init [spec.json]
```

## Programmatic use

```js
import { normalizeSpec } from "video-generator/src/spec.js";
import { generateVideo } from "video-generator/src/generate.js";

const spec = normalizeSpec({
  slides: [{ text: "Hello", duration: 2 }],
});
await generateVideo(spec, "hello.mp4");
```

## Tests

```bash
npm test
```

The tests render real videos at low resolution and verify they decode
cleanly, so a run takes a few seconds.
