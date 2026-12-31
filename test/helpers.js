"use strict";

// Media and word files for the tests, made on the spot: videos and sound
// from ffmpeg's own sources (testsrc2, color, sine, anoisesrc), word files
// in each speech-to-text shape, and a font kit folder like easyfontkit's
// with the OFL Inter fixture. Everything goes into one temporary folder.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "easycaptionkit-test-"));
process.on("exit", () => fs.rmSync(dir, { recursive: true, force: true }));

// Why a folder of the tests' own cannot go on PATH, where the temporary
// folder's path holds the character that ends a folder there, as a colon;
// else false.
const notOnPath = dir.includes(path.delimiter) && `the temporary folder's path holds ${path.delimiter}, which ends a folder on PATH`;

const CLI = path.resolve(__dirname, "../skills/easycaptionkit/scripts/easycaptionkit.js");
const FIXTURES = path.join(__dirname, "fixtures");

function has(name) {
  return spawnSync(name, ["-version"], { stdio: "ignore" }).status === 0;
}
const hasFfmpeg = has("ffmpeg") && has("ffprobe");
// fontconfig's two programs, which the kit asks on Linux.
const hasFontconfig = process.platform === "linux" && ["fc-list", "fc-match"].every((name) => spawnSync(name, ["--version"], { stdio: "ignore" }).status === 0);

// -fps_mode came in ffmpeg 5.1, in the place of -vsync, which Ubuntu
// 22.04's 4.4 has: the kit picks one as this does. 9.0 has no -vsync.
const OPTIONS = hasFfmpeg ? spawnSync("ffmpeg", ["-hide_banner", "-h", "full"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).stdout || "" : "";
const FPS_MODE = /-fps_mode/.test(OPTIONS);
const VSYNC = /^-vsync\b/m.test(OPTIONS);
const fpsMode = (mode) => (FPS_MODE ? ["-fps_mode", mode] : ["-vsync", mode]);

function ffmpeg(args) {
  const run = spawnSync("ffmpeg", ["-hide_banner", "-nostdin", "-y", "-loglevel", "error", ...args], { encoding: "utf8", timeout: 300_000 });
  if (run.status !== 0) throw new Error(`ffmpeg ${args.join(" ")} failed: ${run.stderr}`);
}

// A test video: testsrc2 at the size and rate asked, with a tone (or
// silence, or none) at the rate and channels asked.
// options: { width, height, fps, seconds, rate, channels, sound: "tone" |
// "silence" | "none", codec, rotate, sar, name }
function video(options = {}) {
  const o = { width: 1080, height: 1920, fps: 30, seconds: 6, rate: 48000, channels: 2, sound: "tone", ...options };
  const file = path.join(dir, o.name || `v-${o.width}x${o.height}-${String(o.fps).replace("/", "_")}-${o.seconds}-${o.sound}-${o.rate}-${o.channels}${o.codec ? `-${o.codec}` : ""}${o.rotate ? `-r${o.rotate}` : ""}${o.sar ? "-sar" : ""}.${o.width % 2 || o.height % 2 ? "mkv" : "mp4"}`);
  if (fs.existsSync(file)) return file;
  // testsrc2 draws even sizes only; an odd one is scaled to after it.
  const odd = o.width % 2 || o.height % 2;
  const args = ["-f", "lavfi", "-i", `testsrc2=s=${o.width + (o.width % 2)}x${o.height + (o.height % 2)}:r=${o.fps}:d=${o.seconds}`];
  if (o.sound === "tone") args.push("-f", "lavfi", "-i", `sine=f=440:d=${o.seconds}:sample_rate=${o.rate}`);
  if (o.sound === "silence") args.push("-f", "lavfi", "-i", `anullsrc=r=${o.rate}:cl=${o.channels === 1 ? "mono" : "stereo"}:d=${o.seconds}`);
  if (o.sar) args.push("-vf", `setsar=${o.sar}`);
  if (odd) args.push("-vf", `format=yuv444p,scale=${o.width}:${o.height}`);
  // An odd size cannot be H.264 in 4:2:0; FFV1 in Matroska takes any size.
  if (o.width % 2 || o.height % 2) args.push("-c:v", "ffv1", "-pix_fmt", "yuv444p");
  else args.push("-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast");
  if (o.sound !== "none") args.push("-ac", String(o.channels), "-c:a", o.codec || "aac", "-shortest");
  const raw = o.rotate ? file.replace(/\.(\w+)$/, ".raw.$1") : file;
  ffmpeg([...args, raw]);
  if (o.rotate) {
    turn(raw, file, o.rotate);
    fs.rmSync(raw, { force: true });
  }
  return file;
}

// The video `from` as `to`, which its file turns by so many degrees against the clock.
// ffmpeg 7 and newer set the display matrix with -display_rotation; older ones with the
// rotate tag.
function turn(from, to, degrees) {
  try {
    ffmpeg(["-display_rotation:v:0", String(degrees), "-i", from, "-c", "copy", to]);
  } catch {
    ffmpeg(["-i", from, "-c", "copy", "-metadata:s:v:0", `rotate=${degrees}`, to]);
  }
}

// A variable frame rate video: frames kept at uneven times, as a phone
// writes them.
function vfrVideo() {
  const file = path.join(dir, "vfr.mp4");
  if (fs.existsSync(file)) return file;
  ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=1080x1920:r=60:d=6", "-f", "lavfi", "-i", "sine=f=300:d=6", "-vf", "select='not(mod(n,3))+not(mod(n,7))'", ...fpsMode("vfr"), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-c:a", "aac", "-shortest", file]);
  return file;
}

// A variable frame rate video whose frames sit on no grid at all: 30 fps
// with each frame up to 9 ms early or late, in a 1/90000 time base.
function jitterVideo() {
  const file = path.join(dir, "jitter.mp4");
  if (fs.existsSync(file)) return file;
  ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=320x568:r=30:d=3", "-f", "lavfi", "-i", "sine=f=330:d=3", "-vf", "settb=1/90000,setpts=(N/30+0.009*sin(N*1.3))/TB", ...fpsMode("passthrough"), "-enc_time_base:v", "1:90000", "-video_track_timescale", "90000", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-c:a", "aac", "-shortest", file]);
  return file;
}

// Each frame's time in a video: its best effort time, which ffprobe 4.4
// gives under that name too, where it has no pts_time for a frame. 4.4
// also writes an empty line for the side data of a frame, which is no
// frame.
function frameTimes(file) {
  return spawnSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "frame=best_effort_timestamp_time", "-of", "csv=p=0", file], { encoding: "utf8" }).stdout.trim().split("\n").filter((line) => line.trim()).map((line) => parseFloat(line));
}

function probe(file) {
  const run = spawnSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", "-count_frames", file], { encoding: "utf8" });
  if (run.status !== 0) throw new Error(run.stderr);
  return JSON.parse(run.stdout);
}

// The md5 of a file's first sound stream packets, to tell a copy from a
// re-encode.
function audioMd5(file) {
  const run = spawnSync("ffmpeg", ["-hide_banner", "-v", "error", "-i", file, "-map", "0:a:0", "-c", "copy", "-f", "md5", "-"], { encoding: "utf8" });
  return run.stdout.trim();
}

// The RGB pixels of a region of one frame (the frame shown at t).
function region(file, t, { x, y, w, h }) {
  const run = spawnSync("ffmpeg", ["-hide_banner", "-v", "error", "-ss", t.toFixed(4), "-i", file, "-frames:v", "1", "-vf", `crop=${w}:${h}:${x}:${y},format=rgb24`, "-f", "rawvideo", "-"], { maxBuffer: 64 * 1024 * 1024 });
  return run.stdout;
}

// The frames of a video, one at a time, as count of pixels near a color
// inside a region; for finding when a caption state starts.
function colorFrames(file, { x, y, w, h }, [r, g, b], tolerance = 60) {
  const run = spawnSync("ffmpeg", ["-hide_banner", "-v", "error", "-i", file, "-vf", `crop=${w}:${h}:${x}:${y},format=rgb24`, ...fpsMode("passthrough"), "-f", "rawvideo", "-"], { maxBuffer: 1024 * 1024 * 1024 });
  const size = w * h * 3;
  const counts = [];
  for (let at = 0; at + size <= run.stdout.length; at += size) {
    let n = 0;
    for (let i = at; i < at + size; i += 3) if (Math.abs(run.stdout[i] - r) + Math.abs(run.stdout[i + 1] - g) + Math.abs(run.stdout[i + 2] - b) < tolerance) n++;
    counts.push(n);
  }
  return counts;
}

function write(name, content) {
  const file = path.join(dir, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content, null, 2));
  return file;
}

// A font kit like easyfontkit's: fonts.css, fonts.json and files/, with
// Inter's latin cut under the family name asked, and the license asked.
// The cut is the WOFF2 file a site serves, or with `ttf` the same font as
// a TrueType file, inter-latin-400.ttf, which is the WOFF2 unpacked as the
// WOFF2 spec decodes it: libass draws the two alike, and an ffmpeg whose
// FreeType reads no WOFF2 opens the TrueType one.
function fontKit(name, { family = "Inter", status = "open", ttf = false } = {}) {
  const folder = path.join(dir, name);
  const file = ttf ? "inter-latin-400.ttf" : "inter-latin-400.woff2";
  fs.mkdirSync(path.join(folder, "files"), { recursive: true });
  fs.copyFileSync(path.join(FIXTURES, file), path.join(folder, "files", file));
  fs.writeFileSync(
    path.join(folder, "fonts.css"),
    `/* Fonts of example.com, read by easyfontkit 0.1.1. */\n\n@font-face {\n  font-family: "${family}";\n  src: url("files/${file}") format("${ttf ? "truetype" : "woff2"}");\n  font-weight: 400;\n  font-style: normal;\n  font-display: swap;\n}\n\n:root {\n  --font-heading: "${family}", sans-serif;\n  --font-heading-free: "Inter", sans-serif;\n  --font-body: "${family}", sans-serif;\n}\n`,
  );
  const license =
    status === "open"
      ? { status: "open", name: "SIL Open Font License", url: "https://openfontlicense.org", maker: "", basis: "the font file names the SIL Open Font License", copyright: "Copyright (c) 2016 The Inter Project Authors" }
      : { status: "commercial", name: "", url: "https://example.com/eula", maker: "Example Type", basis: "the file sells or restricts itself", copyright: "Copyright Example Type" };
  fs.writeFileSync(
    path.join(folder, "fonts.json"),
    JSON.stringify({ version: 1, url: "https://example.com/", generator: "easyfontkit 0.1.1", roles: { heading: { family, key: "f" } }, families: [{ key: "f", name: family, cssNames: [family], host: "example.com", license, free: status === "open" ? [] : [{ family: "Inter", from: "Google Fonts", license: "OFL-1.1" }] }] }, null, 2),
  );
  return folder;
}

// Whether the ffmpeg on PATH has a libass that draws the Inter fixture from
// a fonts folder, by what libass says at -loglevel debug of the font it
// picks: one it read from the folder goes by its name alone, one of the
// machine's by its path. The static builds BtbN makes, the hosted worker's
// 9.0.2 among them, have a FreeType that reads no WOFF2 file, so their
// libass picks a font of the machine's. A run whose result this predicts
// runs with onPath's environment, so it takes that ffmpeg too.
let takesWoff2 = null;
function libassTakesWoff2() {
  if (takesWoff2 !== null) return takesWoff2;
  const folder = path.join(dir, "libass-woff2");
  fs.mkdirSync(path.join(folder, "fonts"), { recursive: true });
  fs.copyFileSync(path.join(FIXTURES, "inter-latin-400.woff2"), path.join(folder, "fonts", "inter-latin-400.woff2"));
  fs.writeFileSync(
    path.join(folder, "inter.ass"),
    "[Script Info]\nScriptType: v4.00+\nPlayResX: 64\nPlayResY: 64\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: C,Inter,20,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:00.00,0:00:01.00,C,,0,0,0,,Hi\n",
  );
  const r = spawnSync("ffmpeg", ["-hide_banner", "-nostdin", "-loglevel", "debug", "-f", "lavfi", "-i", "color=c=black:s=64x64:r=1:d=1", "-vf", "ass=filename=inter.ass:fontsdir=fonts", "-frames:v", "1", "-f", "null", "-"], { cwd: folder, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  takesWoff2 = /fontselect: \(Inter, 400, 0\) -> Inter-Regular,/.test(r.stderr || "");
  return takesWoff2;
}

// The environment of a run that takes the ffmpeg and ffprobe on PATH, the
// ones the tests ask themselves: without FFMPEG_PATH and FFPROBE_PATH,
// which can name others where the tests run, and with `extra` on top.
function onPath(extra = {}) {
  const env = { ...process.env };
  delete env.FFMPEG_PATH;
  delete env.FFPROBE_PATH;
  return { ...env, ...extra };
}

// A brand kit like easybrandkit's.
function brandKit(name, colors) {
  const folder = path.join(dir, name);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, "brand.json"), JSON.stringify({ version: 1, url: "https://example.com/", name: "Example", generator: "easybrandkit 0.4.0", colors, fonts: { heading: "Inter", body: "Inter" } }, null, 2));
  return folder;
}

// Words spoken at even times: `text` split at spaces, from `start`, each
// word `each` seconds with `gap` between.
function evenWords(text, { start = 0.5, each = 0.4, gap = 0.1 } = {}) {
  return text.split(" ").map((word, i) => ({ word, start: +(start + i * (each + gap)).toFixed(3), end: +(start + i * (each + gap) + each).toFixed(3) }));
}

function run(args, options = {}) {
  return spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", timeout: 600_000, ...options });
}

// The options that take the word after them, and the switches, as the
// kit's table has them.
const VALUED = new Set(["--words", "--words-from", "--style", "--for", "--brand", "--fonts", "--font", "--highlight", "--position", "--lines", "--max-chars", "--size", "--out", "--video", "--sound-tracks"]);
const SWITCHES = new Set(["--json", "--dry-run", "--box", "--libass"]);

// The parameters a command line gives, as the one JSON object --params
// takes: subtitles or styles as the command where it is the first word
// that is no option, the file the run is of as video (a caption) or words
// (subtitles), each option by its flag's name without the dashes, a switch
// as true, and an option with no value as "", which the kit refuses in the
// same words. null for a command line no object gives: more than one
// file, --video for a caption or --words for subtitles, which are the
// file the run is of there.
function paramsOf(args) {
  const p = {};
  const files = [];
  let command = "caption";
  let named = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const eq = a.indexOf("=");
    if (a === "--") {
      files.push(...args.slice(i + 1));
      break;
    } else if (a === "-h" || a === "--help") p.help = true;
    else if (a === "-v" || a === "--version") p.version = true;
    else if (SWITCHES.has(a)) p[a.slice(2)] = true;
    else if (a.startsWith("--") && eq > 0) p[a.slice(2, eq)] = a.slice(eq + 1);
    else if (VALUED.has(a)) p[a.slice(2)] = args[++i] === undefined ? "" : args[i];
    else if (a.startsWith("--")) p[a.slice(2)] = true;
    else if (!named && !files.length && (a === "subtitles" || a === "styles")) {
      command = a;
      named = true;
    } else files.push(a);
  }
  if (files.length > 1 || (command === "caption" && "video" in p) || (command === "subtitles" && "words" in p)) return null;
  if (files.length && command === "styles") return null;
  if (command !== "caption") p.command = command;
  if (files.length) p[command === "subtitles" ? "words" : "video"] = files[0];
  return p;
}

// A run with its parameters as one JSON object on stdin.
function runParams(params, options = {}) {
  return spawnSync(process.execPath, [CLI, "--params", "-"], { encoding: "utf8", timeout: 600_000, ...options, input: typeof params === "string" ? params : JSON.stringify(params) });
}

// A path as sh reads it, in single quotes, for the stand-ins' scripts:
// within double quotes sh reads a $ in a path, which a temporary folder's
// name may hold, as the start of a variable.
const sq = (text) => `'${String(text).replace(/'/g, "'\\''")}'`;

module.exports = { dir, notOnPath, CLI, FIXTURES, hasFfmpeg, hasFontconfig, VSYNC, fpsMode, ffmpeg, video, turn, vfrVideo, jitterVideo, frameTimes, probe, audioMd5, region, colorFrames, write, fontKit, libassTakesWoff2, onPath, brandKit, evenWords, run, runParams, paramsOf, sq };
