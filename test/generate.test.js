import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { normalizeSpec } from "../src/spec.js";
import { generateVideo, ffmpegPath } from "../src/generate.js";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "videogen-test-"));

function decodeCheck(file) {
  // Fully decode the file; any corruption shows up as a non-zero exit
  // or -v error output.
  const result = spawnSync(ffmpegPath, ["-v", "error", "-i", file, "-f", "null", "-"], {
    encoding: "utf8",
  });
  return { ok: result.status === 0 && result.stderr.trim() === "", stderr: result.stderr };
}

function probeDuration(file) {
  // ffmpeg-static has no ffprobe; parse "Duration: HH:MM:SS.cc" from
  // ffmpeg's banner instead.
  const result = spawnSync(ffmpegPath, ["-i", file], { encoding: "utf8" });
  const match = result.stderr.match(/Duration: (\d+):(\d+):(\d+\.\d+)/);
  assert.ok(match, `no duration found in ffmpeg output for ${file}`);
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

test("normalizeSpec fills defaults and validates", () => {
  const spec = normalizeSpec({ slides: [{ text: "hi" }] });
  assert.equal(spec.width, 1280);
  assert.equal(spec.height, 720);
  assert.equal(spec.slides.length, 1);
  assert.equal(spec.slides[0].duration, 4);
  assert.ok(spec.fontFile, "a default font should be found on this system");
});

test("normalizeSpec rejects bad specs", () => {
  assert.throws(() => normalizeSpec({}), /slides/);
  assert.throws(() => normalizeSpec({ slides: [] }), /slides/);
  assert.throws(() => normalizeSpec({ width: 333, slides: [{ text: "x" }] }), /even/);
  assert.throws(
    () => normalizeSpec({ slides: [{ text: "x", duration: -1 }] }),
    /duration/
  );
  assert.throws(
    () => normalizeSpec({ audio: "does-not-exist.mp3", slides: [{ text: "x" }] }),
    /Audio file/
  );
});

test("fade is capped at half the slide duration", () => {
  const spec = normalizeSpec({ slides: [{ text: "x", duration: 1, fade: 5 }] });
  assert.equal(spec.slides[0].fade, 0.5);
});

test("generates a playable multi-slide video", async () => {
  const spec = normalizeSpec({
    width: 320,
    height: 180,
    fps: 12,
    slides: [
      { text: "One", subtitle: "first", duration: 1, background: "#1d4ed8" },
      { text: "Two & 'quotes': 100%", duration: 1, background: "#047857" },
    ],
  });

  const out = path.join(tmpDir, "smoke.mp4");
  const result = await generateVideo(spec, out);

  assert.equal(result.slides, 2);
  assert.ok(fs.existsSync(out), "output file exists");
  assert.ok(fs.statSync(out).size > 1000, "output file is not empty");

  const decoded = decodeCheck(out);
  assert.ok(decoded.ok, `video should decode cleanly: ${decoded.stderr}`);

  const duration = probeDuration(out);
  assert.ok(Math.abs(duration - 2) < 0.3, `expected ~2s, got ${duration}s`);
});

test("generates a video from an image background", async () => {
  // Render a tiny PNG with ffmpeg itself, then use it as a slide background.
  const image = path.join(tmpDir, "bg.png");
  const made = spawnSync(ffmpegPath, [
    "-y", "-f", "lavfi", "-i", "color=c=orange:s=100x60", "-frames:v", "1", image,
  ]);
  assert.equal(made.status, 0, "failed to create test image");

  const spec = normalizeSpec(
    { width: 320, height: 180, fps: 12, slides: [{ text: "Img", duration: 1, background: "bg.png" }] },
    tmpDir
  );
  assert.ok(spec.slides[0].backgroundIsImage);

  const out = path.join(tmpDir, "image-bg.mp4");
  await generateVideo(spec, out);
  const decoded = decodeCheck(out);
  assert.ok(decoded.ok, `video should decode cleanly: ${decoded.stderr}`);
});
