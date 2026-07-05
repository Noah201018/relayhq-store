import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ffmpegInstaller from "@ffmpeg-installer/ffmpeg";

const ffmpegPath = ffmpegInstaller.path;

/**
 * Escape a value used inside an ffmpeg filter option
 * (fontfile=..., textfile=...). Backslashes, colons, and quotes
 * are the characters the filter graph parser cares about.
 */
function escapeFilterValue(value) {
  return String(value)
    .replaceAll("\\", "\\\\")
    .replaceAll(":", "\\:")
    .replaceAll("'", "\\'");
}

function runFfmpeg(args, { verbose = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath, ["-hide_banner", "-y", ...args], {
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
      if (verbose) process.stderr.write(chunk);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve(stderr);
      else reject(new Error(`ffmpeg exited with code ${code}:\n${stderr.slice(-4000)}`));
    });
  });
}

function drawTextFilter({ textFile, fontFile, fontSize, color, y }) {
  return [
    "drawtext=",
    `fontfile='${escapeFilterValue(fontFile)}'`,
    `:textfile='${escapeFilterValue(textFile)}'`,
    `:fontsize=${fontSize}`,
    `:fontcolor=${color}`,
    ":x=(w-text_w)/2",
    `:y=${y}`,
    ":line_spacing=12",
  ].join("");
}

function buildSlideFilters(slide, spec, workDir, index) {
  const filters = [];

  if (slide.backgroundIsImage) {
    filters.push(
      `scale=${spec.width}:${spec.height}:force_original_aspect_ratio=increase`,
      `crop=${spec.width}:${spec.height}`,
      `fps=${spec.fps}`
    );
  }

  if (slide.text) {
    const textFile = path.join(workDir, `slide-${index}-text.txt`);
    fs.writeFileSync(textFile, slide.text);
    const y = slide.subtitle ? "(h-text_h)/2-40" : "(h-text_h)/2";
    filters.push(
      drawTextFilter({
        textFile,
        fontFile: spec.fontFile,
        fontSize: slide.fontSize,
        color: slide.textColor,
        y,
      })
    );
  }

  if (slide.subtitle) {
    const subFile = path.join(workDir, `slide-${index}-subtitle.txt`);
    fs.writeFileSync(subFile, slide.subtitle);
    filters.push(
      drawTextFilter({
        textFile: subFile,
        fontFile: spec.fontFile,
        fontSize: slide.subtitleFontSize,
        color: slide.subtitleColor,
        y: "(h-text_h)/2+60",
      })
    );
  }

  if (slide.fade > 0) {
    filters.push(
      `fade=t=in:st=0:d=${slide.fade}`,
      `fade=t=out:st=${(slide.duration - slide.fade).toFixed(3)}:d=${slide.fade}`
    );
  }

  return filters;
}

async function renderSlide(slide, spec, workDir, index, options) {
  const segmentPath = path.join(workDir, `segment-${index}.mp4`);
  const filters = buildSlideFilters(slide, spec, workDir, index);

  const inputArgs = slide.backgroundIsImage
    ? ["-loop", "1", "-t", String(slide.duration), "-i", slide.background]
    : [
        "-f", "lavfi",
        "-i",
        `color=c=${slide.background}:s=${spec.width}x${spec.height}:r=${spec.fps}:d=${slide.duration}`,
      ];

  const args = [
    ...inputArgs,
    ...(filters.length ? ["-vf", filters.join(",")] : []),
    "-c:v", "libx264",
    "-preset", "medium",
    "-pix_fmt", "yuv420p",
    "-r", String(spec.fps),
    segmentPath,
  ];

  await runFfmpeg(args, options);
  return segmentPath;
}

async function concatSegments(segments, spec, workDir, outputPath, options) {
  const listPath = path.join(workDir, "segments.txt");
  fs.writeFileSync(
    listPath,
    segments.map((p) => `file '${p.replaceAll("'", "'\\''")}'`).join("\n") + "\n"
  );

  const args = ["-f", "concat", "-safe", "0", "-i", listPath];

  if (spec.audio) {
    // Loop the audio if it is shorter than the video; -shortest
    // then trims everything to the video's length.
    args.push("-stream_loop", "-1", "-i", spec.audio);
    args.push("-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-shortest");
  } else {
    args.push("-c", "copy");
  }

  args.push("-movflags", "+faststart", outputPath);
  await runFfmpeg(args, options);
}

/**
 * Render a normalized spec (see spec.js) to an MP4 file.
 *
 * @param {object} spec - output of normalizeSpec()/loadSpec()
 * @param {string} outputPath - where to write the .mp4
 * @param {object} [options]
 * @param {boolean} [options.verbose] - stream ffmpeg logs to stderr
 * @param {boolean} [options.keepTemp] - keep the temp work directory
 * @param {(msg: string) => void} [options.onProgress]
 */
export async function generateVideo(spec, outputPath, options = {}) {
  if (!ffmpegPath) {
    throw new Error(
      "ffmpeg-static did not provide a binary for this platform. " +
        "Install ffmpeg manually and file an issue."
    );
  }

  const progress = options.onProgress ?? (() => {});
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "videogen-"));

  try {
    const segments = [];
    for (let i = 0; i < spec.slides.length; i++) {
      progress(`Rendering slide ${i + 1}/${spec.slides.length}…`);
      segments.push(await renderSlide(spec.slides[i], spec, workDir, i, options));
    }

    progress(spec.audio ? "Joining slides and muxing audio…" : "Joining slides…");
    fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });
    await concatSegments(segments, spec, workDir, outputPath, options);

    const totalDuration = spec.slides.reduce((sum, s) => sum + s.duration, 0);
    return { outputPath, duration: totalDuration, slides: spec.slides.length };
  } finally {
    if (options.keepTemp) {
      progress(`Temp files kept at ${workDir}`);
    } else {
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  }
}

export { ffmpegPath };
