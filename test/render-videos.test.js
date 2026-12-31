"use strict";

// Whole runs on videos of many kinds ffmpeg makes here: rotated, odd sized,
// silent, HLG and full range ones come out right, one of a few pixels is
// captioned or refused in words, and a failed run leaves the folder as it
// was; and big captions stay inside the safe space, by Chrome and by
// libass.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { spawnSync } = require("node:child_process");
const { findChrome } = require("../skills/easycaptionkit/scripts/lib/chrome");
const h = require("./helpers");
const { out, files, caption, blackVideo, inkAt } = require("./render-helpers");

// Chrome found the way the kit finds it.
const skip = (!h.hasFfmpeg && "needs ffmpeg") || (!findChrome() && "needs Chrome");

// Homebrew's ffmpeg has no libass.
const ways = () => [[], ...(/ subtitles /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout) ? [["--libass"]] : [])];

test("odd videos: rotated, odd sized, with wide pixels, at 29.97 fps, with a variable frame rate, 44.1 kHz mono, silent, soundless or with PCM sound, at a path with spaces and other letters", { skip }, () => {
  const words = h.write("odd.json", { words: h.evenWords("odd videos come out upright and whole", { start: 0.2, each: 0.2, gap: 0.05 }) });
  const odd = path.join(h.dir, "my clips", "çekim ünlü 日本");
  fs.mkdirSync(odd, { recursive: true });
  const pcm = path.join(odd, "ses kaydı.mov");
  h.ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=480x270:r=25:d=2", "-f", "lavfi", "-i", "sine=f=220:d=2:sample_rate=44100", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "pcm_s16le", "-shortest", pcm]);
  const cases = [
    { name: "rotated", file: h.video({ width: 640, height: 360, fps: 25, seconds: 2, rotate: 90 }), size: "360x640" },
    { name: "odd-size", file: h.video({ width: 721, height: 1281, fps: 30, seconds: 2 }), size: "720x1280", note: /even sides/ },
    { name: "wide-pixels", file: h.video({ width: 720, height: 576, fps: 25, seconds: 2, sar: "16/15" }), size: "768x576", note: /not square/ },
    { name: "ntsc", file: h.video({ width: 640, height: 360, fps: "30000/1001", seconds: 2, rate: 44100, channels: 1 }), size: "640x360" },
    { name: "vfr", file: h.vfrVideo(), size: "1080x1920", note: /frame rate varies/ },
    { name: "vfr-jitter", file: h.jitterVideo(), size: "320x568", note: /frame rate varies/ },
    { name: "silent", file: h.video({ width: 360, height: 640, seconds: 2, sound: "silence" }), size: "360x640" },
    { name: "soundless", file: h.video({ width: 360, height: 640, seconds: 2, sound: "none" }), size: "360x640", note: /no sound/ },
    { name: "pcm", file: pcm, size: "480x270", note: /made AAC/ },
  ];
  for (const k of cases) {
    // An ffmpeg that cannot write a display matrix makes no rotated clip to test with.
    if (k.name === "rotated" && !(h.probe(k.file).streams[0].side_data_list || []).some((d) => d.rotation)) continue;
    const folder = path.join(odd, `out ${k.name}`);
    const c = caption([k.file, "--words", words, "--out", folder]);
    const result = h.probe(path.join(folder, "captioned.mp4"));
    const v = result.streams.find((s) => s.codec_type === "video");
    const given = h.probe(k.file);
    const g = given.streams.find((s) => s.codec_type === "video");
    assert.equal(`${v.width}x${v.height}`, k.size, k.name);
    assert.ok(!(v.side_data_list || []).some((d) => d.rotation), `${k.name} is written upright, with no rotation left`);
    assert.equal(v.nb_read_frames, g.nb_read_frames, `${k.name} keeps every frame`);
    assert.ok(Math.abs(Number(result.format.duration) - Number(given.format.duration)) < 0.1, `${k.name}: ${result.format.duration} against ${given.format.duration}`);
    const sound = given.streams.filter((s) => s.codec_type === "audio");
    const kept = result.streams.filter((s) => s.codec_type === "audio");
    assert.equal(kept.length, sound.length, `${k.name} keeps its sound streams`);
    if (sound.length) assert.equal(kept[0].sample_rate, sound[0].sample_rate);
    if (sound.length && sound[0].codec_name === "aac") assert.equal(h.audioMd5(path.join(folder, "captioned.mp4")), h.audioMd5(k.file));
    if (k.note) assert.ok(c.notes.some((n) => k.note.test(n)), `${k.name}: ${c.notes.join(" | ")}`);
    if (k.name === "ntsc") assert.ok(Math.abs(c.output.fps - 29.97) < 0.01);
    if (k.name.startsWith("vfr")) {
      const a = h.frameTimes(k.file);
      const b = h.frameTimes(path.join(folder, "captioned.mp4"));
      assert.equal(b.length, a.length);
      const drift = Math.max(...a.map((t, i) => Math.abs(t - b[i])));
      assert.ok(drift < 0.0002, `${k.name}: every frame keeps its own time, off by ${drift} s at most`);
    }
  }
});

// The part of its picture an MP4 or a MOV means to be shown stands in a box of the
// picture's description. The index stands last, so no place in it moves.
function showsPart(file, width, height) {
  const bytes = fs.readFileSync(file);
  const box = Buffer.alloc(40);
  box.writeUInt32BE(40, 0);
  box.write("clap", 4, "latin1");
  [width, 1, height, 1, 0, 1, 0, 1].forEach((n, i) => box.writeInt32BE(n, 8 + 4 * i));
  const inside = [];
  let [from, to] = [0, bytes.length];
  for (const name of ["moov", "trak", "mdia", "minf", "stbl", "stsd", "avc1"]) {
    let at = from;
    while (at < to && bytes.toString("latin1", at + 4, at + 8) !== name) at += bytes.readUInt32BE(at);
    assert.ok(at < to, `${name} is in the file`);
    inside.push(at);
    [from, to] = [at + (name === "stsd" ? 16 : 8), at + bytes.readUInt32BE(at)];
  }
  for (const at of inside) bytes.writeUInt32BE(bytes.readUInt32BE(at) + box.length, at);
  fs.writeFileSync(file, Buffer.concat([bytes.subarray(0, to), box, bytes.subarray(to)]));
}

test("a video that hides the edges of its picture, as an iPhone's Live Photo does, is captioned by what it shows", { skip }, () => {
  const words = h.write("hidden.json", { words: [{ word: "Hidden", start: 0.1, end: 0.5 }, { word: "edges", start: 0.5, end: 0.9 }] });
  const gray = (name, width, height) => {
    const file = path.join(h.dir, name);
    h.ffmpeg(["-f", "lavfi", "-i", `color=c=0x808080:s=${width}x${height}:r=25:d=1`, "-c:v", "libx264", "-pix_fmt", "yuv420p", file]);
    return file;
  };
  const live = gray("live.mov", 720, 960);
  showsPart(live, 600, 800);
  for (const more of ways()) {
    const folder = out(`hidden${more.join("")}`);
    const c = caption([live, "--words", words, ...more, "--out", folder]);
    // An ffmpeg from 7.1 on shows the part, one before it all of the picture.
    const { width, height } = h.probe(path.join(folder, "captioned.mp4")).streams[0];
    assert.ok(["600x800", "720x960"].includes(`${width}x${height}`), `${width}x${height}`);
    assert.deepEqual([c.output.width, c.output.height], [width, height]);
    const plain = out(`as-shown${more.join("")}`);
    caption([gray("as-shown.mov", width, height), "--words", words, ...more, "--out", plain]);
    assert.deepEqual(inkAt(path.join(folder, "captioned.mp4"), 0.3, width, height), inkAt(path.join(plain, "captioned.mp4"), 0.3, width, height), "the caption stands where it does on a video of that size");
  }
});

test("a video that names no matrix is read by the lines it is stored with, as players read it, one that is stored lying or hides some of them too", { skip }, () => {
  const words = h.write("lines.json", { words: [{ word: "Lines", start: 0.1, end: 0.8 }] });
  const lying = h.video({ width: 960, height: 540, fps: 25, seconds: 1, sound: "none", rotate: 90 });
  const bars = path.join(h.dir, "bars.mov");
  h.ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=1280x720:r=25:d=1", "-c:v", "libx264", "-pix_fmt", "yuv420p", bars]);
  showsPart(bars, 1280, 536);
  // Chrome takes a matrix that is named alone for none, and goes by the lines then: those
  // of captioned.mp4 are others, so it names the primaries and the transfer too.
  const named = (file) => ["color_space", "color_primaries", "color_transfer"].map((name) => h.probe(file).streams[0][name] || "unknown").join(" ");
  for (const [file, matrix] of [[lying, "smpte170m"], [bars, "bt709"]]) {
    assert.equal(named(file), "unknown unknown unknown");
    const folder = out(`lines-${matrix}`);
    caption([file, "--words", words, "--out", folder]);
    const made = path.join(folder, "captioned.mp4");
    const lines = h.probe(made).streams[0].height;
    assert.equal(named(made), (lines >= 720) === (matrix === "bt709") ? `${matrix} unknown unknown` : `${matrix} ${matrix} ${matrix}`, `${path.basename(file)}, ${lines} lines`);
  }
});

test("a video whose frames alone say that it is turned is captioned as it is stored, as players show it", { skip }, () => {
  const words = h.write("message.json", { words: [{ word: "Said", start: 0.1, end: 0.5 }, { word: "within", start: 0.5, end: 0.9 }] });
  const plain = path.join(h.dir, "no-message.mp4");
  // A white mark in one of its corners tells which way up it is.
  h.ffmpeg(["-f", "lavfi", "-i", "color=c=0x808080:s=640x360:r=25:d=1", "-vf", "drawbox=x=0:y=0:w=48:h=24:color=white:t=fill", "-c:v", "libx264", "-g", "10", "-pix_fmt", "yuv420p", plain]);
  // Each key frame names it, and no other does.
  const turned = path.join(h.dir, "message.mp4");
  h.ffmpeg(["-i", plain, "-c", "copy", "-bsf:v", "h264_metadata=display_orientation=insert:rotate=90", turned]);
  assert.ok(!(h.probe(turned).streams[0].side_data_list || []).some((side) => side.rotation), "the file names no turn");
  for (const more of ways()) {
    const [a, b] = [plain, turned].map((file, i) => {
      const folder = out(`message-${i}${more.join("")}`);
      caption([file, "--words", words, ...more, "--out", folder]);
      return path.join(folder, "captioned.mp4");
    });
    const { width, height, side_data_list: sides = [] } = h.probe(b).streams[0];
    assert.deepEqual([width, height, sides.some((side) => side.rotation)], [640, 360, false]);
    assert.deepEqual(inkAt(b, 0.7, 640, 360), inkAt(a, 0.7, 640, 360));
  }
});

// The light of a video's frame at `t`, which the filters `lay` turn before.
const lightAt = (file, t, lay = "null") => spawnSync("ffmpeg", ["-nostdin", "-v", "error", "-ss", String(t), "-i", file, "-frames:v", "1", "-vf", lay, "-f", "rawvideo", "-pix_fmt", "gray", "-"], { maxBuffer: 1 << 26 }).stdout;

// How far the rows of a picture from `from` to `to` stand from those above and below
// them, as the lines of two fields do at an edge that moves.
function comb(file, t, width, from, to) {
  const stdout = lightAt(file, t);
  let sum = 0;
  for (let i = from * width; i < to * width; i++) sum += Math.abs(2 * stdout[i] - stdout[i - width] - stdout[i + width]);
  return sum / (to - from) / width;
}

// Two seconds of a white bar that goes across `size`, 50 moments of it a second, put into
// 25 frames by `filter`: two fields each of the next moment, or every other one whole.
const crossing = (name, size, filter, coded) => {
  const file = path.join(h.dir, name);
  h.ffmpeg(["-f", "lavfi", "-i", `color=c=0x303030:s=${size}:r=50:d=2`, "-f", "lavfi", "-i", "color=c=white:s=40x200:r=50:d=2", "-filter_complex", `[0][1]overlay=x=60+t*200:y=20,format=yuv420p,${filter}`, "-r", "25", ...coded, file]);
  return file;
};
const FIELDS = "interlace=scan=tff:lowpass=0";
const CODED = ["-c:v", "libx264", "-flags", "+ilme+ildct", "-x264-params", "tff=1"];

test("an interlaced video, as a camcorder records it, is captioned in whole pictures, one for each of its frames", { skip }, () => {
  const words = h.write("fields.json", { words: [{ word: "Two", start: 0.2, end: 0.8 }, { word: "fields", start: 0.8, end: 1.5 }] });
  const fields = crossing("fields.mp4", "640x360", FIELDS, CODED);
  // The same with its sound 0.8 s before its picture, so its frames are given at a steady rate.
  const later = path.join(h.dir, "fields-later.mp4");
  h.ffmpeg(["-itsoffset", "0.8", "-i", fields, "-f", "lavfi", "-i", "sine=duration=2.8", "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", later]);
  // A MiniDV tape as an AVI, which does not say so but in its frames.
  const tape = crossing("tape.avi", "720x576", "interlace=scan=bff:lowpass=0,setsar=16/15", ["-c:v", "dvvideo"]);
  // And a HuffYUV, whose decoder says nothing of its frames, where the file names it.
  const huff = crossing("huff.mkv", "640x360", FIELDS, ["-c:v", "huffyuv", "-pix_fmt", "yuv422p", "-flags", "+ilme+ildct"]);
  for (const [file, frames, at, width, rows] of [[fields, 50, [0.5, 1, 1.5], 640, 640], [later, 70, [1.3, 1.8, 2.3], 640, 640], [tape, 50, [0.5, 1, 1.5], 768, 720], [huff, 50, [0.5, 1, 1.5], 640, 640]]) {
    for (const t of at) assert.ok(comb(file, t, rows, 40, 200) > 1, `${comb(file, t, rows, 40, 200)} at ${t}`);
    for (const more of ways()) {
      const folder = out(`${path.basename(file, path.extname(file))}${more.join("")}`);
      const { notes } = caption([file, "--words", words, ...more, "--out", folder]);
      assert.ok(notes.some((n) => /^The video is interlaced, /.test(n)), notes.join("\n"));
      const made = path.join(folder, "captioned.mp4");
      assert.equal(Number(h.probe(made).streams[0].nb_frames), frames);
      for (const t of at) assert.ok(comb(made, t, width, 40, 200) < 0.1, `${comb(made, t, width, 40, 200)} at ${t}`);
    }
  }
});

test("whole pictures a file writes as interlaced stay as they are, and the fields of a video its file turns are found as they lie in it", { skip: !h.hasFfmpeg && "needs ffmpeg" }, () => {
  // The caption comes after all that is looked at.
  const words = h.write("whole.json", { words: [{ word: "Whole", start: 1.6, end: 1.9 }] });
  const run = (file) => {
    const folder = out(path.parse(file).name);
    const { notes } = caption([file, "--words", words, ...(findChrome() ? [] : ["--libass"]), "--out", folder]);
    return { made: path.join(folder, "captioned.mp4"), told: notes.some((n) => /^The video is interlaced, /.test(n)) };
  };
  // Made whole once more, a picture would lose what is a line high wherever it moves.
  const LINES = "mandelbrot=s=640x360:r=25:start_scale=1.5:end_scale=0.3:end_pts=100";
  const written = path.join(h.dir, "whole.mp4");
  h.ffmpeg(["-f", "lavfi", "-i", LINES, "-t", "2", "-pix_fmt", "yuv420p", ...CODED, written]);
  // And in a film that says of each frame by itself what it holds, two seconds of a bar in
  // fields, then two of such lines.
  const both = path.join(h.dir, "both.mkv");
  h.ffmpeg(["-f", "lavfi", "-i", "color=c=0x303030:s=640x360:r=50:d=2", "-f", "lavfi", "-i", "color=c=white:s=40x360:r=50:d=2", "-f", "lavfi", "-i", `${LINES},trim=duration=2`, "-filter_complex", "[0][1]overlay=x=20+t*200,format=yuv420p,interlace=scan=tff:lowpass=0[a];[2]format=yuv420p,setfield=prog[b];[a][b]concat=n=2:v=1", "-r", "25", "-c:v", "ffv1", "-level", "3", "-flags", "+ildct+ilme", both]);
  for (const [film, told, times] of [[written, false, [0.3, 0.8, 1.3]], [both, true, [2.3, 2.8, 3.3]]]) {
    const got = run(film);
    assert.equal(got.told, told);
    for (const t of times) {
      const [was, is] = [film, got.made].map((file) => comb(file, t, 640, 1, 250));
      assert.ok(Math.abs(is - was) < 0.1 * was, `${was} at ${t}, then ${is}`);
    }
  }
  // Turned a quarter either way and upside down it comes out as it does upright.
  const fields = crossing("lies.mp4", "640x360", FIELDS, CODED);
  const upright = run(fields);
  for (const [turn, back] of [[90, "transpose=clock"], [180, "hflip,vflip"], [270, "transpose=cclock"], ["-display_hflip", "hflip"], ["-display_vflip", "vflip"]]) {
    const file = path.join(h.dir, `lies-${turn}.mp4`);
    if (Number.isInteger(turn)) h.turn(fields, file, turn);
    // Mirrored: ffmpeg 4.4 has no such option, nor does it mirror a picture whose file says so.
    else if (spawnSync("ffmpeg", ["-nostdin", "-v", "error", "-y", turn, "-i", fields, "-c", "copy", file]).status) continue;
    const { made, told } = run(file);
    assert.equal(told, true);
    for (const t of [0.3, 0.8, 1.3]) {
      const [a, b] = [lightAt(upright.made, t), lightAt(made, t, back)];
      assert.equal(a.length, b.length);
      const most = a.reduce((far, light, i) => Math.max(far, Math.abs(light - b[i])), 0);
      assert.ok(most < 40, `turned by ${turn} a point at ${t} is off by ${most}`);
    }
  }
});

test("a picture that loses the last column of an odd side keeps its colors beside its lines, as one that has none too many", { skip: !h.hasFfmpeg && "needs ffmpeg" }, () => {
  const words = h.write("side.json", { words: [{ word: "Side", start: 0.1, end: 0.8 }] });
  // U and V of the first 200 lines of a frame, which no caption covers. In 4:4:4 the
  // picture has a color for each column, one for two of them in the file.
  const colors = [[641, 361], [640, 360]].map(([width, height]) => {
    const file = path.join(h.dir, `side-${width}.mkv`);
    h.ffmpeg(["-f", "lavfi", "-i", "color=c=0xff00ff:s=642x362:r=25:d=1", "-vf", `format=yuv444p,drawbox=x=568:y=0:w=80:h=362:color=0x00ffff:t=fill,crop=${width}:${height}:0:0:exact=1`, "-c:v", "ffv1", file]);
    const folder = out(`side-${width}`);
    caption([file, "--words", words, ...(findChrome() ? [] : ["--libass"]), "--out", folder]);
    const run = spawnSync("ffmpeg", ["-v", "error", "-nostdin", "-ss", "0.4", "-i", path.join(folder, "captioned.mp4"), "-frames:v", "1", "-vf", "format=yuv420p", "-f", "rawvideo", "-"], { maxBuffer: 1 << 24 });
    assert.equal(run.stdout.length, 640 * 360 * 1.5, String(run.stderr));
    return [0, 1].flatMap((p) => [...run.stdout.subarray(640 * 360 + p * 320 * 180, 640 * 360 + p * 320 * 180 + 320 * 100)]);
  });
  const most = Math.max(...colors[0].map((value, i) => Math.abs(value - colors[1][i])));
  assert.ok(most <= 12, `a color is off by ${most}`);
});

test("captions stay to the end of a video whose picture changes its size or its color tags on the way, as a recorded call's or that of two clips joined as they are, drawn by Chrome or by libass", { skip }, () => {
  const words = h.write("stays.json", { words: ["These", "stay", "until", "the", "end"].map((word, i) => ({ word, start: 0.1 + 0.56 * i, end: 0.6 + 0.56 * i })) });
  const part = (name, size, tags = "", asked = []) => {
    const file = path.join(h.dir, name);
    h.ffmpeg(["-f", "lavfi", "-i", `color=c=0x808080:s=${size}:r=25:d=1`, "-vf", `format=yuv420p${tags}`, "-c:v", "libx264", "-g", "25", ...asked, file]);
    return name;
  };
  const joined = (name, parts) => {
    const list = h.write(`${name}.txt`, parts.map((one) => `file ${one}\n`).join(""));
    const file = path.join(h.dir, name);
    h.ffmpeg(["-f", "concat", "-i", list, "-c", "copy", file]);
    return file;
  };
  const small = part("small.ts", "360x640");
  const big = part("big.ts", "720x1280");
  const tagged = part("tagged.ts", "360x640", ",setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv", ["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"]);
  for (const [name, parts] of [["grows", [small, big, small]], ["tags", [small, tagged, small]]]) {
    const file = joined(`${name}.ts`, parts);
    for (const more of ways()) {
      const what = `${name}${more.join("")}`;
      const folder = out(what);
      caption([file, "--words", words, ...more, "--out", folder]);
      const made = path.join(folder, "captioned.mp4");
      assert.equal(h.probe(made).streams[0].nb_read_frames, "75", what);
      const [first, ...later] = [0.5, 1.5, 2.5].map((t) => Object.values(inkAt(made, t, 360, 640)));
      assert.ok(first[1] > first[0] && later.every((ink) => ink.every((n, i) => Math.abs(n - first[i]) <= 2)), `${what}: the captions stand at ${[first, ...later].map((ink) => ink.join(" ")).join(", then ")}`);
    }
  }
  // One that is stored turned gets smaller: ffmpeg turns its frames before any filter of the kit's.
  const file = joined("shrinks.ts", [big, small]);
  const turned = path.join(h.dir, "shrinks-turned.mp4");
  const turn = spawnSync("ffmpeg", ["-v", "error", "-nostdin", "-y", "-display_rotation", "90", "-i", file, "-c", "copy", "-bsf:v", "dump_extra", turned]);
  if (turn.status !== 0) return;
  caption([turned, "--words", words, "--out", out("shrinks-turned")]);
  assert.equal(h.probe(path.join(out("shrinks-turned"), "captioned.mp4")).streams[0].nb_read_frames, h.probe(turned).streams[0].nb_read_frames);
});

test("an HLG video stays HDR, with the captions' white at the reference white for graphics, drawn by Chrome or by libass", { skip }, () => {
  const hlg = out("hlg.mp4");
  h.ffmpeg(["-f", "lavfi", "-i", "color=c=gray:s=360x640:r=30:d=2", "-f", "lavfi", "-i", "sine=d=2", "-vf", "format=yuv420p10le,setparams=color_trc=arib-std-b67:color_primaries=bt2020:colorspace=bt2020nc", "-c:v", "libx264", "-preset", "veryfast", "-c:a", "aac", "-shortest", hlg]);
  const words = h.write("hlg.json", { words: h.evenWords("bright but not blinding", { start: 0.2 }) });
  for (const extra of ways()) {
    const folder = out(`hlg${extra.join("")}`);
    const c = caption([hlg, "--words", words, "--style", "line", "--out", folder, ...extra]);
    const v = h.probe(path.join(folder, "captioned.mp4")).streams.find((s) => s.codec_type === "video");
    assert.equal(v.color_transfer, "arib-std-b67");
    assert.equal(v.color_primaries, "bt2020");
    assert.ok(c.notes.some((n) => /HDR \(HLG\)/.test(n)));
    if (v.pix_fmt === "yuv420p10le") {
      // White letters at 75% of the signal: 64 + 0.75 * 876 in 10-bit luma.
      const run = spawnSync("ffmpeg", ["-v", "error", "-ss", "1", "-i", path.join(folder, "captioned.mp4"), "-frames:v", "1", "-pix_fmt", "yuv420p10le", "-f", "rawvideo", "-"], { maxBuffer: 1 << 26 });
      const luma = new Uint16Array(run.stdout.buffer, run.stdout.byteOffset, 360 * 640);
      let top = 0;
      for (const y of luma) top = Math.max(top, y);
      assert.ok(top > 690 && top < 760, `${extra.join(" ") || "Chrome"}: brightest caption luma ${top}`);
    }
    // captions.ass keeps the plain white, for players.
    assert.match(fs.readFileSync(path.join(folder, "captions.ass"), "utf8"), /Style: Caption,[^,]*,\d+,&H00FFFFFF,/);
  }
});

test("a full range video, as some phones and screen recorders write it, stays in full range, its picture as it was, where ffmpeg 4.4 took the picture to TV range and the video came out pale", { skip: !h.hasFfmpeg && "needs ffmpeg" }, function () {
  // The chain keeps the range: ffmpeg 4.4 took a full range 4:2:0 picture to TV range on its way to yuv420p.
  const { prepareChain } = require("../skills/easycaptionkit/scripts/lib/ffmpeg");
  const plainVideo = { sar: 1, width: 720, height: 1280, out: { width: 720, height: 1280 }, color: { range: "tv" } };
  const own = "sidedata=mode=delete:type=DISPLAYMATRIX";
  assert.equal(prepareChain(plainVideo), `${own},scale=720:1280,format=yuv420p`);
  assert.equal(prepareChain({ ...plainVideo, color: { range: "pc" } }), `${own},scale=720:1280:in_range=pc:out_range=pc,format=yuv420p`);
  assert.equal(prepareChain({ ...plainVideo, width: 721, pixFmt: "yuvj444p", color: { range: "pc" } }), `${own},scale=721:1280,format=yuvj444p,crop=720:1280:0:0,scale=in_range=pc:out_range=pc,format=yuv420p`);
  // Where ffmpeg turns or cuts the picture by itself, its frames come as they are.
  assert.equal(prepareChain({ ...plainVideo, moved: true, color: { range: "pc" } }), "scale=in_range=pc:out_range=pc,format=yuv420p");
  assert.equal(prepareChain({ ...plainVideo, sar: 4 / 3, color: { range: "pc" } }), `${own},scale=720:1280:in_range=pc:out_range=pc,setsar=1,format=yuv420p`);
  const full = out("full-range-src.mp4");
  // On one thread, as x264 makes another picture with the CPUs it is given and the load on them (16 encodes at once
  // gave 12 pictures, on one thread each one), so the source is the same on every machine and every run.
  h.ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=360x640:r=30:d=2", "-f", "lavfi", "-i", "sine=f=440:d=2", "-c:v", "libx264", "-threads", "1", "-pix_fmt", "yuvj420p", "-preset", "veryfast", "-c:a", "aac", "-shortest", "-color_primaries", "1", "-color_trc", "1", "-colorspace", "1", full]);
  // The averages of Y, U and V over a 16 by 16 block of a frame that no caption covers, from the raw values in the
  // file's own pixel format, 4:2:0, so an 8 by 8 block of each of U and V.
  const block = (file) => {
    const bytes = [...spawnSync("ffmpeg", ["-v", "error", "-ss", "0.5", "-i", file, "-frames:v", "1", "-vf", "crop=16:16:56:56", "-f", "rawvideo", "-"], { maxBuffer: 1 << 20 }).stdout];
    assert.equal(bytes.length, 384, file);
    const mean = (from, to) => bytes.slice(from, to).reduce((sum, value) => sum + value, 0) / (to - from);
    return [mean(0, 256), mean(256, 320), mean(320, 384)];
  };
  const words = h.write("full-range-words.json", { words: h.evenWords("full range stays full", { start: 0.2 }) });
  const libass = / ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout);
  for (const [name, args] of [["full-range-libass", ["--libass"]], ["full-range-chrome", []]]) {
    if (name.endsWith("libass") ? !libass : !findChrome()) continue;
    caption([full, "--words", words, ...args, "--out", out(name)], { env: { ...process.env, ...(args.length ? { CHROME_PATH: "/nonexistent/chrome" } : {}) } });
    const result = path.join(out(name), "captioned.mp4");
    assert.equal(h.probe(result).streams.find((s) => s.codec_type === "video").color_range, "pc", name);
    const [before, after] = [block(full), block(result)];
    // x264 at CRF 18 moves these averages by less than half a step, on any number of CPUs; the picture taken to TV
    // range moves Y by 5 steps, U by 10 and V by 7.
    before.forEach((value, i) => assert.ok(Math.abs(after[i] - value) <= 2, `${name}: Y, U and V ${before.map((v) => v.toFixed(2))} became ${after.map((v) => v.toFixed(2))}`));
  }
});

test("a run that fails part way leaves the folder as it was", { skip }, () => {
  const video = h.video({ width: 360, height: 640, seconds: 2 });
  const words = h.write("fail.json", { words: h.evenWords("this one fails", { start: 0.2 }) });
  const folder = out("fails");
  caption([video, "--words", words, "--out", folder]);
  fs.writeFileSync(path.join(folder, "notes.txt"), "mine");
  const before = Object.fromEntries(files(folder).map((f) => [f, fs.readFileSync(path.join(folder, f)).length]));
  // An ffmpeg that fails only when it is asked to encode.
  const fake = path.join(h.dir, "fake-bin", "ffmpeg");
  fs.mkdirSync(path.dirname(fake), { recursive: true });
  const real = spawnSync("sh", ["-c", "command -v ffmpeg"], { encoding: "utf8" }).stdout.trim();
  fs.writeFileSync(fake, `#!/bin/sh\nfor a in "$@"; do [ "$a" = "-filter_complex" ] && { echo "disk full, as a test" >&2; exit 1; }; done\nexec ${h.sq(real)} "$@"\n`, { mode: 0o755 });
  const r = h.run([video, "--words", words, "--style", "word", "--out", folder], { env: { ...process.env, FFMPEG_PATH: fake } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /disk full, as a test/);
  const after = Object.fromEntries(files(folder).map((f) => [f, fs.readFileSync(path.join(folder, f)).length]));
  assert.deepEqual(after, before, "no file changed, none added, no work folder left");
  // A folder the failed run made itself is gone, and so are the folders it made to hold it.
  const fresh = out("fails-fresh");
  assert.equal(h.run([video, "--words", words, "--out", fresh], { env: { ...process.env, FFMPEG_PATH: fake } }).status, 1);
  assert.equal(fs.existsSync(fresh), false);
  assert.equal(h.run([video, "--words", words, "--out", path.join(out("fails-new"), "a", "b", "c")], { env: { ...process.env, FFMPEG_PATH: fake } }).status, 1);
  assert.equal(fs.existsSync(out("fails-new")), false);
});

test("big letters, the word style and Reels alone keep every pixel of the caption inside the safe space, outline and shadow included", { skip }, () => {
  const gray = out("gray-vertical.mp4");
  h.ffmpeg(["-f", "lavfi", "-i", "color=c=0x808080:s=1080x1920:r=25:d=3", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", gray]);
  const words = h.write("wide-caps.json", { words: h.evenWords("WATCH NEW MAKERS WORK WONDERS WITH MCP", { start: 0.2, each: 0.3, gap: 0.05 }) });
  for (const [name, args] of [["size-17", ["--size", "17", "--style", "line"]], ["word-20", ["--size", "20", "--style", "word"]], ["reels", ["--for", "reels", "--style", "line"]], ["box", ["--size", "12", "--box", "--style", "line"]]]) {
    const folder = out(`safe-${name}`);
    const c = caption([gray, "--words", words, "--out", folder, ...args]);
    const L = c.layout;
    assert.ok(L.fontPx * 4 <= L.textWidth, `${name}: ${L.fontPx} px letters in ${L.textWidth} px`);
    // Each caption whole, or in the word style each word alone.
    const moments = c.cues.flatMap((cue) => (c.style === "word" ? cue.words.map((w) => (w.start + Math.min(w.end, cue.end)) / 2) : [(cue.start + cue.end) / 2]));
    for (const t of moments) {
      const { left, right } = inkAt(path.join(folder, "captioned.mp4"), t, 1080, 1920);
      if (right < 0) continue;
      assert.ok(left >= L.side - 1 && right <= 1080 - L.side, `${name} at ${t.toFixed(2)} s: caption pixels from x ${left} to ${right}, safe space from ${L.side} to ${1080 - L.side}`);
    }
  }
});

test("captions in capitals that libass draws stay inside the safe space, at the letter size CAPTIONS.md gives", { skip }, function () {
  if (!/ subtitles /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  const gray = out("gray-caps.mp4");
  if (!fs.existsSync(gray)) h.ffmpeg(["-f", "lavfi", "-i", "color=c=0x808080:s=1080x1920:r=25:d=6", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", gray]);
  // Lines cut for small letters, which in capitals are wider than the safe space.
  const words = h.write("caps-libass.json", { words: h.evenWords("FIX IT IN WORDS.JSON AND RUN IT AGAIN WITH THE SAME COMMAND, MAKERS WHO SHIP EVERY WEEK", { start: 0.2, each: 0.3, gap: 0.05 }) });
  const folder = out("caps-libass");
  const c = caption([gray, "--words", words, "--style", "line", "--libass", "--out", folder]);
  const L = c.layout;
  for (const cue of c.cues) {
    const { left, right } = inkAt(path.join(folder, "captioned.mp4"), (cue.start + cue.end) / 2, 1080, 1920);
    if (right < 0) continue;
    assert.ok(left >= L.side - 1 && right <= 1080 - L.side, `"${cue.text}": caption pixels from x ${left} to ${right}, safe space from ${L.side} to ${1080 - L.side}`);
  }
  assert.ok(c.notes.some((n) => /a line longer than the safe space takes at 70 px, by an estimate of the letters' width, so libass drew (it|them) smaller/.test(n)), c.notes.join(" | "));
  // The font's em is the 70 px of the layout: Arial, and Liberation Sans for it, are 1.1172 of their em tall.
  const style = /^Style: Caption,([^,]*),(\d+),/m.exec(fs.readFileSync(path.join(folder, "captions.ass"), "utf8"));
  assert.deepEqual([style[1], Number(style[2])], ["Arial", Math.round(70 * (1854 + 434) / 2048)]);
});

test("a video of a few pixels is captioned, and one too small for letters a pixel tall says so", { skip }, () => {
  const words = h.write("tiny.json", { words: h.evenWords("a small one", { start: 0.2 }) });
  // Chrome's window is never that small: it would not answer for a picture of it.
  const small = blackVideo("black-64.mp4", { width: 64, height: 64, seconds: 2 });
  const started = Date.now();
  const c = caption([small, "--words", words, "--out", out("tiny-64")]);
  assert.ok(Date.now() - started < 30_000, "it took a long time");
  assert.equal(c.cues.length > 0, true);
  // At 2x2 the letters would be 0 px, with or without Chrome.
  const dot = blackVideo("black-2.mp4", { width: 2, height: 2, seconds: 2 });
  for (const extra of [[], ["--libass"]]) {
    const r = h.run([dot, "--words", words, "--out", out("tiny-2"), ...extra]);
    assert.equal(r.status, 1);
    assert.equal(r.stderr.trim().split("\n").pop(), "easycaptionkit: The video is 2x2, too small for captions: at --size 6.5 the letters would be less than a pixel tall");
    assert.equal(fs.existsSync(out("tiny-2")), false);
  }
  const subs = h.run(["subtitles", words, "--video", dot, "--out", out("tiny-2-subs")]);
  assert.match(subs.stderr, /The video is 2x2, too small for captions/);
});
