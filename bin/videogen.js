#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { loadSpec } from "../src/spec.js";
import { generateVideo } from "../src/generate.js";

const USAGE = `videogen — generate an MP4 from a JSON spec

Usage:
  videogen <spec.json> [-o output.mp4] [--verbose] [--keep-temp]
  videogen init [spec.json]     write a starter spec to edit

Options:
  -o, --output <file>   output path (default: <spec name>.mp4)
  --verbose             stream ffmpeg logs to stderr
  --keep-temp           keep intermediate files for debugging
  -h, --help            show this help

Spec format: see README.md or run "videogen init" for a template.`;

const STARTER_SPEC = {
  width: 1280,
  height: 720,
  fps: 30,
  defaults: { duration: 4, background: "#111827", textColor: "white" },
  slides: [
    { text: "Hello, world", subtitle: "Made with videogen" },
    { text: "Edit this spec", subtitle: "Then run: videogen my-video.json", background: "#1d4ed8" },
  ],
};

function parseArgs(argv) {
  const args = { positional: [], verbose: false, keepTemp: false, output: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") args.help = true;
    else if (arg === "--verbose") args.verbose = true;
    else if (arg === "--keep-temp") args.keepTemp = true;
    else if (arg === "-o" || arg === "--output") {
      args.output = argv[++i];
      if (!args.output) die('Missing value for "-o/--output".');
    } else if (arg.startsWith("-")) die(`Unknown option: ${arg}\n\n${USAGE}`);
    else args.positional.push(arg);
  }
  return args;
}

function die(message) {
  console.error(message);
  process.exit(1);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || args.positional.length === 0) {
    console.log(USAGE);
    process.exit(args.help ? 0 : 1);
  }

  if (args.positional[0] === "init") {
    const target = args.positional[1] ?? "my-video.json";
    if (fs.existsSync(target)) die(`Refusing to overwrite existing file: ${target}`);
    fs.writeFileSync(target, JSON.stringify(STARTER_SPEC, null, 2) + "\n");
    console.log(`Wrote starter spec to ${target}. Edit it, then run:\n  videogen ${target}`);
    return;
  }

  const specPath = args.positional[0];
  const outputPath =
    args.output ?? path.basename(specPath, path.extname(specPath)) + ".mp4";

  let spec;
  try {
    spec = loadSpec(specPath);
  } catch (e) {
    if (e.isSpecError) die(`Spec error: ${e.message}`);
    throw e;
  }

  const started = Date.now();
  const result = await generateVideo(spec, outputPath, {
    verbose: args.verbose,
    keepTemp: args.keepTemp,
    onProgress: (msg) => console.log(msg),
  });

  const elapsed = ((Date.now() - started) / 1000).toFixed(1);
  console.log(
    `Done: ${result.outputPath} (${result.slides} slide${result.slides === 1 ? "" : "s"}, ` +
      `${result.duration}s video, rendered in ${elapsed}s)`
  );
}

main().catch((e) => die(e.message));
