import fs from "node:fs";
import path from "node:path";

const DEFAULTS = {
  width: 1280,
  height: 720,
  fps: 30,
  background: "#111827",
  textColor: "white",
  subtitleColor: "#d1d5db",
  fontSize: 64,
  subtitleFontSize: 36,
  duration: 4,
  fade: 0.5,
};

const FONT_CANDIDATES = [
  // Linux
  "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
  "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
  "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf",
  "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
  // macOS
  "/System/Library/Fonts/Helvetica.ttc",
  "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
  // Windows
  "C:\\Windows\\Fonts\\arialbd.ttf",
  "C:\\Windows\\Fonts\\arial.ttf",
];

export function findDefaultFont() {
  for (const candidate of FONT_CANDIDATES) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function fail(message) {
  const err = new Error(message);
  err.isSpecError = true;
  throw err;
}

function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Load and validate a spec file, filling in defaults.
 * Relative paths inside the spec (images, audio) are resolved
 * against the spec file's directory.
 */
export function loadSpec(specPath) {
  let raw;
  try {
    raw = fs.readFileSync(specPath, "utf8");
  } catch {
    fail(`Cannot read spec file: ${specPath}`);
  }

  let spec;
  try {
    spec = JSON.parse(raw);
  } catch (e) {
    fail(`Spec is not valid JSON (${e.message}): ${specPath}`);
  }

  const baseDir = path.dirname(path.resolve(specPath));
  return normalizeSpec(spec, baseDir);
}

export function normalizeSpec(spec, baseDir = process.cwd()) {
  if (typeof spec !== "object" || spec === null || Array.isArray(spec)) {
    fail("Spec must be a JSON object.");
  }
  if (!Array.isArray(spec.slides) || spec.slides.length === 0) {
    fail('Spec must contain a non-empty "slides" array.');
  }

  const d = { ...DEFAULTS, ...(spec.defaults ?? {}) };

  const width = spec.width ?? d.width;
  const height = spec.height ?? d.height;
  const fps = spec.fps ?? d.fps;
  for (const [name, value] of [["width", width], ["height", height], ["fps", fps]]) {
    if (!isFiniteNumber(value) || value <= 0) {
      fail(`"${name}" must be a positive number (got ${JSON.stringify(value)}).`);
    }
  }
  // libx264 with yuv420p needs even dimensions.
  if (width % 2 !== 0 || height % 2 !== 0) {
    fail(`"width" and "height" must be even numbers (got ${width}x${height}).`);
  }

  const fontFile = spec.fontFile ? path.resolve(baseDir, spec.fontFile) : findDefaultFont();
  if (!fontFile) {
    fail(
      'No usable font found. Set "fontFile" in the spec to a .ttf/.otf path ' +
        "(e.g. a DejaVu, Liberation, or Arial font file)."
    );
  }
  if (!fs.existsSync(fontFile)) {
    fail(`Font file does not exist: ${fontFile}`);
  }

  let audio = null;
  if (spec.audio != null) {
    if (typeof spec.audio !== "string") fail('"audio" must be a file path string.');
    audio = path.resolve(baseDir, spec.audio);
    if (!fs.existsSync(audio)) fail(`Audio file does not exist: ${audio}`);
  }

  const slides = spec.slides.map((slide, i) => {
    const label = `slides[${i}]`;
    if (typeof slide !== "object" || slide === null) fail(`${label} must be an object.`);

    const duration = slide.duration ?? d.duration;
    if (!isFiniteNumber(duration) || duration <= 0) {
      fail(`${label}.duration must be a positive number.`);
    }

    const text = slide.text ?? "";
    if (typeof text !== "string") fail(`${label}.text must be a string.`);
    const subtitle = slide.subtitle ?? "";
    if (typeof subtitle !== "string") fail(`${label}.subtitle must be a string.`);

    const background = slide.background ?? d.background;
    if (typeof background !== "string" || background.length === 0) {
      fail(`${label}.background must be a color or an image path.`);
    }

    // Anything that exists on disk is treated as an image; otherwise a color.
    const asPath = path.resolve(baseDir, background);
    const isImage = /\.(png|jpe?g|webp|bmp|gif)$/i.test(background);
    if (isImage && !fs.existsSync(asPath)) {
      fail(`${label}.background looks like an image but does not exist: ${asPath}`);
    }

    const fade = slide.fade ?? d.fade;
    if (!isFiniteNumber(fade) || fade < 0) fail(`${label}.fade must be >= 0.`);

    return {
      text,
      subtitle,
      duration,
      background: isImage ? asPath : background,
      backgroundIsImage: isImage,
      textColor: slide.textColor ?? d.textColor,
      subtitleColor: slide.subtitleColor ?? d.subtitleColor,
      fontSize: slide.fontSize ?? d.fontSize,
      subtitleFontSize: slide.subtitleFontSize ?? d.subtitleFontSize,
      // Fades can't overlap: cap at half the slide duration.
      fade: Math.min(fade, duration / 2),
    };
  });

  return { width, height, fps, fontFile, audio, slides };
}

export { DEFAULTS };
