"use strict";

// What two or more of the render-*.test.js files use: a caption run with its
// JSON read, a black video, and what a frame, a picture or a folder holds.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const h = require("./helpers");

const out = (name) => path.join(h.dir, name);
const files = (folder) => fs.readdirSync(folder).sort();

function caption(args, options = {}) {
  const r = h.run([...args, "--json"], options);
  assert.equal(r.status, 0, r.stderr || r.stdout);
  return JSON.parse(r.stdout);
}

function blackVideo(name, { width = 1080, height = 1920, fps = 30, seconds = 4 } = {}) {
  const file = out(name);
  if (!fs.existsSync(file)) h.ffmpeg(["-f", "lavfi", "-i", `color=c=black:s=${width}x${height}:r=${fps}:d=${seconds}`, "-f", "lavfi", "-i", `sine=f=500:d=${seconds}`, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", file]);
  return file;
}

// For each frame of a captioned video, in the band the captions take: how
// many pixels are green (the lit word), where they are, and how many white.
function litFrames(file, band, width = 1080) {
  // Every frame as it is: a variable frame rate is not filled up to a steady one.
  const run = spawnSync("ffmpeg", ["-v", "error", "-i", file, "-vf", `crop=${width}:${band.height}:0:${band.y},format=rgb24`, ...h.fpsMode("passthrough"), "-f", "rawvideo", "-"], { maxBuffer: 1 << 30 });
  const size = width * band.height * 3;
  const frames = [];
  for (let at = 0; at + size <= run.stdout.length; at += size) {
    let green = 0;
    let x = 0;
    let white = 0;
    for (let i = at; i < at + size; i += 3) {
      const [r, g, b] = [run.stdout[i], run.stdout[i + 1], run.stdout[i + 2]];
      if (g > 180 && r < 90 && b < 90) {
        green++;
        x += ((i - at) / 3) % width;
      }
      if (r > 200 && g > 200 && b > 200) white++;
    }
    frames.push({ green, x: green ? x / green : -1, white });
  }
  return frames;
}

// The pixels of one frame that differ from a flat gray background.
function inkAt(file, t, width, height) {
  const run = spawnSync("ffmpeg", ["-hide_banner", "-v", "error", "-ss", t.toFixed(3), "-i", file, "-frames:v", "1", "-vf", "format=rgb24", "-f", "rawvideo", "-"], { maxBuffer: 1 << 28 });
  const px = run.stdout;
  let left = width;
  let right = -1;
  let top = -1;
  let bottom = -1;
  for (let i = 0; i + 2 < px.length; i += 3) {
    if (Math.abs(px[i] - 128) + Math.abs(px[i + 1] - 128) + Math.abs(px[i + 2] - 128) < 40) continue;
    const x = (i / 3) % width;
    left = Math.min(left, x);
    right = Math.max(right, x);
    bottom = Math.floor(i / 3 / width);
    if (top < 0) top = bottom;
  }
  return { left, right, top, bottom };
}

// The types of a PNG's chunks, in order.
function pngChunks(file) {
  const buf = fs.readFileSync(file);
  const types = [];
  for (let at = 8; at + 12 <= buf.length; at += 12 + buf.readUInt32BE(at)) types.push(buf.toString("latin1", at + 4, at + 8));
  return types;
}

module.exports = { out, files, caption, blackVideo, litFrames, inkAt, pngChunks };
