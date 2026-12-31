"use strict";

// The colors of whole runs: each video's color tags, matrix and range are
// taken as they are or converted, and the captions are coded to match, by
// Chrome and by libass; sheet.png and safe-zones.png show the colors
// players show; and a note says what 8-bit 4:2:0 loses.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { spawnSync } = require("node:child_process");
const { findChrome } = require("../skills/easycaptionkit/scripts/lib/chrome");
const h = require("./helpers");
const { out, caption, pngChunks } = require("./render-helpers");

// Chrome found the way the kit finds it.
const skip = (!h.hasFfmpeg && "needs ffmpeg") || (!findChrome() && "needs Chrome");

test("a video whose color tags are values no standard gives, which ffprobe calls reserved, or a log transfer or a matrix such as YCgCo, is captioned, in full range, 4:2:2 and 10 bits too, which ffmpeg 8 has to convert: setparams gets only the names it takes", { skip: !h.hasFfmpeg && "needs ffmpeg" }, function () {
  const { optionNames, colorOf } = require("../skills/easycaptionkit/scripts/lib/ffmpeg");
  // The names setparams takes, from its help as ffmpeg 4.4 (two spaces in) and 8 (three) print it.
  for (const indent of ["  ", "   "]) {
    const help = `setparams AVOptions:\n${indent}color_primaries   <int>        ..FV....... select color primaries (from -1 to 22) (default auto)\n     auto            -1           ..FV....... keep the same color primaries\n     bt709           1            ..FV.......\n     unknown         2            ..FV.......\n${indent}colorspace        <int>        ..FV....... select colorspace (from -1 to 14) (default auto)\n     bt709           1            ..FV.......\n     chroma-derived-nc 12           ..FV.......\n`;
    const names = optionNames(help);
    assert.deepEqual([...names.color_primaries], ["auto", "bt709", "unknown"]);
    assert.deepEqual([...names.colorspace], ["bt709", "chroma-derived-nc"]);
    // A tag by a name setparams does not take is left as the frames have it.
    assert.equal(colorOf({ height: 1080, color: { range: "tv", space: "bt709", transfer: "reserved", primaries: "reserved" } }, names).params, "colorspace=bt709:range=tv");
  }
  // Without the names, "reserved" is still left out.
  assert.equal(colorOf({ height: 1080, color: { range: "tv", space: "bt709", transfer: "reserved", primaries: "bt709" } }).params, "color_primaries=bt709:colorspace=bt709:range=tv");
  // A matrix tagged reserved is replaced as the video is read, by the matrix the captions take for its size.
  assert.deepEqual(colorOf({ height: 1080, color: { range: "tv", space: "bt709", transfer: "", primaries: "" } }).input, []);
  assert.deepEqual(colorOf({ height: 1080, color: { range: "tv", space: "reserved", transfer: "", primaries: "" } }).input, ["-colorspace", "bt709"]);
  assert.deepEqual(colorOf({ height: 640, color: { range: "tv", space: "reserved", transfer: "", primaries: "" } }).input, ["-colorspace", "smpte170m"]);
  // ffmpeg 8's scaler converts no frame tagged reserved, log100 or log316, or YCgCo: first in the chain they are unknown,
  // or the matrix the captions are converted with, and setparams gives back each by a name it takes. The others stay.
  const names8 = optionNames(spawnSync("ffmpeg", ["-hide_banner", "-h", "filter=setparams"], { encoding: "utf8" }).stdout);
  const tags = (space, transfer, primaries, height = 1080) => colorOf({ height, color: { range: "tv", space, transfer, primaries } }, names8);
  assert.equal(tags("bt709", "bt709", "bt709").retag, "");
  assert.equal(tags("bt2020nc", "smpte2084", "bt2020").retag, "");
  // A matrix the video does not name is the one the captions take, and so is a range, where ffmpeg 7.1 and newer
  // gave the overlay's two pictures one matrix and took the video's for BT.601. A picture stored as RGB is converted
  // to them in its chain.
  assert.deepEqual([tags("", "", "").retag, tags("unknown", "", "", 640).retag], ["colorspace=bt709", "colorspace=smpte170m"]);
  assert.deepEqual([colorOf({ height: 1080, color: { range: "", space: "", transfer: "", primaries: "" } }).retag, colorOf({ height: 1080, color: { range: "", space: "bt709", transfer: "", primaries: "" } }).retag], ["colorspace=bt709:range=tv", "range=tv"]);
  assert.equal(colorOf({ height: 720, pixFmt: "rgb24", color: { range: "", space: "", transfer: "", primaries: "" } }).retag, "");
  assert.equal(tags("bt709", "reserved", "reserved").retag, "color_primaries=unknown:color_trc=unknown");
  assert.deepEqual([tags("bt709", "log100", "bt709").retag, tags("bt709", "log316", "bt709").params], ["color_trc=unknown", "color_primaries=bt709:color_trc=log316:colorspace=bt709:range=tv"]);
  // YCgCo is converted with the colorspace filter, and written as the matrix it was converted to; ICtCp, which nothing converts, is kept.
  assert.deepEqual([tags("ycgco", "bt709", "bt709").retag, tags("ycgco", "bt709", "bt709").params, tags("ycgco", "", "").params], ["colorspace=bt709", "color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv", "color_primaries=unknown:color_trc=unknown:colorspace=bt709:range=tv"]);
  assert.match(tags("ycgco", "bt709", "bt709").recode, /^colorspace=iprimaries=bt709:itrc=bt709:ispace=ycgco:irange=tv:primaries=bt709:trc=bt709:space=bt709:range=tv$/);
  assert.deepEqual([tags("ictcp", "smpte2084", "bt2020", 640).retag, tags("ictcp", "smpte2084", "bt2020", 640).kept, tags("ictcp", "smpte2084", "bt2020", 640).recode], ["colorspace=bt2020nc", "ictcp", ""]);
  // A matrix tagged reserved is written as the one the captions were converted with.
  assert.deepEqual([tags("reserved", "", "", 640).retag, tags("reserved", "", "", 640).params], ["colorspace=smpte170m", "colorspace=smpte170m:range=tv"]);
  if (!/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  const words = h.write("reserved-words.json", { words: h.evenWords("colors no standard gives", { start: 0.2 }) });
  // A picture in a pixel format of its own, a full range one, 4:2:2 or 10 bits, which has to be converted to 4:2:0.
  const source = (format, [width, height] = [360, 640]) => {
    if (format === "yuv420p") return h.video({ width, height, seconds: 2 });
    const file = out(`colors-${format}-${width}x${height}.mp4`);
    if (!fs.existsSync(file)) h.ffmpeg(["-f", "lavfi", "-i", `testsrc2=s=${width}x${height}:r=30:d=2`, "-f", "lavfi", "-i", "sine=f=440:d=2", "-c:v", "libx264", "-pix_fmt", format, "-preset", "veryfast", "-c:a", "aac", "-shortest", file]);
    return file;
  };
  const tenBit = /yuv420p10le/.test(spawnSync("ffmpeg", ["-hide_banner", "-h", "encoder=libx264"], { encoding: "utf8" }).stdout);
  // Reserved primaries and transfer, and all three tags reserved, the matrix too, which ffmpeg 8 refuses as an "Invalid color space";
  // a log transfer and YCgCo, which setparams gives back, so the pictures are taken from a captioned.mp4 that has them.
  const cases = [
    ["reserved-colors", "yuv420p", ["3", "3", "1"], [360, 640], "bt709"],
    ["reserved-matrix", "yuv420p", ["3", "3", "3"], [360, 640], "smpte170m"],
    ["reserved-matrix-hd", "yuv420p", ["3", "3", "3"], [1280, 720], "bt709"],
    ["reserved-full", "yuvj420p", ["3", "3", "3"], [360, 640], "smpte170m"],
    ["reserved-422", "yuv422p", ["3", "3", "1"], [360, 640], "bt709"],
    ...(tenBit ? [["reserved-10bit", "yuv420p10le", ["3", "3", "3"], [360, 640], "smpte170m"]] : []),
    ["log100-422", "yuv422p", ["1", "9", "1"], [360, 640], "bt709"],
    ["ycgco-full", "yuvj420p", ["1", "1", "8"], [360, 640], "smpte170m"],
  ];
  for (const [name, format, [primaries, transfer, space], size, written] of cases) {
    const tagged = out(`${name}.mp4`);
    h.ffmpeg(["-i", source(format, size), "-c", "copy", "-color_primaries", primaries, "-color_trc", transfer, "-colorspace", space, "-movflags", "+write_colr", tagged]);
    const stream = h.probe(tagged).streams.find((s) => s.codec_type === "video");
    const named = { 1: "bt709", 3: "reserved", 8: "ycgco", 9: "log100" };
    assert.deepEqual([stream.pix_fmt, stream.color_primaries, stream.color_transfer, stream.color_space], [format, named[primaries], named[transfer], named[space]], name);
    const c = caption([tagged, "--words", words, "--libass", "--out", out(name)], { env: { ...process.env, CHROME_PATH: "/nonexistent/chrome" } });
    const result = h.probe(path.join(out(name), "captioned.mp4")).streams.find((s) => s.codec_type === "video");
    assert.equal(result.color_space, written, name);
    // ffprobe leaves out a tag that says nothing.
    assert.equal(result.color_transfer || "unknown", transfer === "9" ? "log100" : transfer === "1" ? "bt709" : "unknown", name);
    assert.equal(result.color_range, format === "yuvj420p" ? "pc" : "tv", name);
    assert.ok(c.cues.length > 0);
    for (const picture of ["sheet.png", "safe-zones.png"]) assert.ok(fs.statSync(path.join(out(name), picture)).size > 0, `${name} ${picture}`);
  }
  // Chrome's captions go over the picture of a YCgCo video in 4:2:2 too, where ffmpeg 8 found no way to lay them over it.
  if (findChrome()) {
    const tagged = out("ycgco-422.mp4");
    h.ffmpeg(["-i", source("yuv422p"), "-c", "copy", "-colorspace", "8", "-movflags", "+write_colr", tagged]);
    caption([tagged, "--words", words, "--out", out("ycgco-422-chrome")]);
    assert.equal(h.probe(path.join(out("ycgco-422-chrome"), "captioned.mp4")).streams.find((s) => s.codec_type === "video").color_space, "smpte170m");
  }
});

// The color of a pixel of the frame at 0.5 s, decoded with the matrix and range given, as a player that follows them does.
function pixelAt(file, x, y, matrix, range) {
  const run = spawnSync("ffmpeg", ["-v", "error", "-ss", "0.5", "-i", file, "-frames:v", "1", "-vf", `crop=2:2:${x}:${y},scale=in_color_matrix=${matrix}:in_range=${range},format=rgb24`, "-f", "rawvideo", "-"], { maxBuffer: 1 << 20 });
  return [...run.stdout.subarray(0, 3)];
}

const near = (got, want, by, what) => assert.ok(got.length === 3 && got.every((c, i) => Math.abs(c - want[i]) <= by), `${what}: ${got} is not ${want}`);

test("a video stored as RGB, as PNG or QuickTime Animation in a MOV is, is converted with the matrix its captions take and tagged with it, and a video that names no matrix is tagged with the one its captions were converted with", { skip: !h.hasFfmpeg && "needs ffmpeg" }, function () {
  if (!/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  const words = h.write("rgb-words.json", { words: h.evenWords("stored as red green blue", { start: 0.2 }) });
  // A patch of 192,48,48: PNG in a MOV 1280 rows tall, which ffprobe 8 tags gbr, and QuickTime Animation 720 rows tall, which names no matrix.
  const png = out("rgb-png.mov");
  h.ffmpeg(["-f", "lavfi", "-i", "color=c=0xc03030:s=720x1280:r=30:d=2,format=rgba", "-f", "lavfi", "-i", "sine=d=2", "-c:v", "png", "-c:a", "aac", "-shortest", png]);
  const qtrle = out("rgb-qtrle.mov");
  h.ffmpeg(["-f", "lavfi", "-i", "color=c=0xc03030:s=1280x720:r=30:d=2,format=rgb24", "-f", "lavfi", "-i", "sine=d=2", "-c:v", "qtrle", "-c:a", "aac", "-shortest", qtrle]);
  const runs = [["--libass"], ...(findChrome() ? [[]] : [])];
  for (const source of [png, qtrle]) {
    for (const extra of runs) {
      const name = `${path.basename(source, ".mov")}${extra.join("")}`;
      caption([source, "--words", words, ...extra, "--out", out(name)], { env: { ...process.env, ...(extra.length ? { CHROME_PATH: "/nonexistent/chrome" } : {}) } });
      const file = path.join(out(name), "captioned.mp4");
      const v = h.probe(file).streams.find((s) => s.codec_type === "video");
      assert.deepEqual([v.pix_fmt, v.color_space, v.color_range], ["yuv420p", "bt709", "tv"], name);
      near(pixelAt(file, 40, 40, "bt709", "tv"), [192, 48, 48], 4, name);
      const c = JSON.parse(fs.readFileSync(path.join(out(name), "captions.json"), "utf8"));
      assert.ok(c.notes.some((n) => /^The video's picture is stored as RGB \((?:rgb24|rgba|argb|bgra)\); it was written as 8-bit 4:2:0, with the BT\.709 matrix, which every app takes\.$/.test(n)), `${name}: ${c.notes.join(" | ")}`);
    }
  }
  // A plain video that names no matrix says the one players take for its size, which its captions were converted with.
  caption([h.video({ width: 360, height: 640, seconds: 2 }), "--words", words, "--libass", "--out", out("no-matrix")], { env: { ...process.env, CHROME_PATH: "/nonexistent/chrome" } });
  assert.equal(h.probe(path.join(out("no-matrix"), "captioned.mp4")).streams.find((s) => s.codec_type === "video").color_space, "smpte170m");
});

// How a color is coded in a matrix (bt601 or bt709) and range (tv or pc), in 8 bits.
function coding(hex, matrix, range) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [kr, kb] = matrix === "bt709" ? [0.2126, 0.0722] : [0.299, 0.114];
  const y = kr * r + (1 - kr - kb) * g + kb * b;
  const [u, v] = [(b - y) / (2 * (1 - kb)), (r - y) / (2 * (1 - kr))];
  return range === "pc" ? [255 * y, 128 + 255 * u, 128 + 255 * v].map(Math.round) : [16 + 219 * y, 128 + 224 * u, 128 + 224 * v].map(Math.round);
}

// In the frame of a black 8-bit 4:2:0 video at t, read as it is stored: the coding of the lit word, the one color of the
// frame, as the median luma and color differences of the blocks of four pixels inside its letters, and the brightest
// luma, the captions' white.
function captionCoding(file, t, width, height) {
  const buf = spawnSync("ffmpeg", ["-v", "error", "-ss", String(t), "-i", file, "-frames:v", "1", "-f", "rawvideo", "-"], { maxBuffer: 1 << 28 }).stdout;
  const found = [[], [], []];
  let white = 0;
  const [ys, cw, cs] = [width * height, width / 2, (width / 2) * (height / 2)];
  for (let y = 0; y < height - 1; y += 2) {
    for (let x = 0; x < width - 1; x += 2) {
      const luma = [buf[y * width + x], buf[y * width + x + 1], buf[(y + 1) * width + x], buf[(y + 1) * width + x + 1]];
      white = Math.max(white, ...luma);
      const [u, v] = [buf[ys + (y / 2) * cw + x / 2], buf[ys + cs + (y / 2) * cw + x / 2]];
      if (Math.abs(u - 128) + Math.abs(v - 128) < 40 || Math.min(...luma) < 60 || Math.max(...luma) - Math.min(...luma) > 4) continue;
      [Math.round(luma.reduce((a, b) => a + b) / 4), u, v].forEach((c, i) => found[i].push(c));
    }
  }
  const median = (list) => list.sort((a, b) => a - b)[list.length >> 1];
  return { lit: found[0].length ? found.map(median) : [], white };
}

test("libass draws the captions' colors as the video's own matrix and range code them, and captions.ass names them, on a 360p BT.709 video, a 1080p BT.601 one and a full range one, on ffmpeg 8 and on 4.4, whose ass filter takes BT.601 whatever it is told", { skip: !h.hasFfmpeg && "needs ffmpeg" }, function () {
  if (!/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  const { colorOf, matrixLine, as601 } = require("../skills/easycaptionkit/scripts/lib/ffmpeg");
  // The YCbCr Matrix line: the video's own, or for BT.2020, RGB, YCgCo or ICtCp, None, with which a player takes the video's.
  assert.deepEqual([matrixLine("bt709", "tv"), matrixLine("bt601", "pc"), matrixLine("bt2020", "tv")], ["TV.709", "PC.601", "None"]);
  const tagged = (space, extra = {}) => colorOf({ height: 1080, pixFmt: "yuv420p", color: { space, range: "tv", primaries: "", transfer: "", ...extra } }).header;
  assert.deepEqual([tagged("bt709"), tagged("smpte170m"), tagged(""), tagged("bt2020nc"), tagged("ycgco"), tagged("ictcp"), colorOf({ height: 1080, pixFmt: "rgb24", color: { space: "", range: "", primaries: "", transfer: "" } }).header], ["TV.709", "TV.601", "TV.709", "None", "None", "None", "None"]);
  // For an ass filter that takes BT.601: the color whose BT.601 coding is the color's BT.709 coding, and for a pure green,
  // which none is, the nearest.
  const yellow = as601("#ffd23f", "bt709");
  assert.deepEqual(yellow.shown, "#ffd23f");
  coding(yellow.hex, "bt601", "tv").forEach((c, i) => assert.ok(Math.abs(c - coding("#ffd23f", "bt709", "tv")[i]) <= 1, `${yellow.hex}: ${coding(yellow.hex, "bt601", "tv")}`));
  assert.notEqual(as601("#00ff00", "bt709").shown, "#00ff00");
  const env = { env: { ...process.env, CHROME_PATH: "/nonexistent/chrome" } };
  const words = h.write("matrix-words.json", { words: [{ word: "Captions", start: 0.2, end: 0.9 }, { word: "LOOK", start: 0.9, end: 1.4 }, { word: "right", start: 1.4, end: 1.9 }] });
  // A red whose BT.601 and BT.709 codings are 14 apart in luma.
  const red = "#ff3b30";
  const cases = [
    ["small-709", 640, 360, "yuv420p", ["-colorspace", "bt709", "-color_range", "tv"], "bt709", "tv", "TV.709"],
    ["big-601", 1920, 1080, "yuv420p", ["-colorspace", "smpte170m", "-color_range", "tv"], "bt601", "tv", "TV.601"],
    ["full-709", 720, 1280, "yuvj420p", ["-colorspace", "bt709", "-color_range", "pc"], "bt709", "pc", "PC.709"],
  ];
  for (const [name, width, height, format, tags, matrix, range, line] of cases) {
    const video = out(`matrix-${name}.mp4`);
    h.ffmpeg(["-f", "lavfi", "-i", `color=c=black:s=${width}x${height}:r=30:d=2`, "-f", "lavfi", "-i", "sine=d=2", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", format, ...tags, "-c:a", "aac", "-shortest", video]);
    caption([video, "--words", words, "--libass", "--highlight", red, "--size", "12", "--out", out(`matrix-${name}`)], env);
    const folder = out(`matrix-${name}`);
    assert.match(fs.readFileSync(path.join(folder, "captions.ass"), "utf8"), new RegExp(`^YCbCr Matrix: ${line.replace(".", "\\.")}$`, "m"), name);
    // LOOK is lit at 1.1 s.
    const { lit, white } = captionCoding(path.join(folder, "captioned.mp4"), 1.1, width, height);
    const want = coding(red, matrix, range);
    assert.ok(lit.length && lit.every((c, i) => Math.abs(c - want[i]) <= 3), `${name}: the lit word is coded ${lit}, and ${red} is ${want} in ${matrix} ${range}`);
    assert.ok(range === "pc" ? white >= 250 : white >= 230 && white <= 250, `${name}: the captions' white is ${white}`);
  }
  // A subtitles run with the video names its matrix and range too.
  caption(["subtitles", words, "--video", out("matrix-big-601.mp4"), "--out", out("matrix-big-601-subtitles")]);
  assert.match(fs.readFileSync(path.join(out("matrix-big-601-subtitles"), "captions.ass"), "utf8"), /^YCbCr Matrix: TV\.601$/m);
});

test("the note says what the picture loses on its way to 8-bit 4:2:0: a 12-bit 4:4:4 or 4:2:2 video says both, an 8-bit 4:4:4 one its sampling, and an 8-bit NV12 one nothing, where nv12 read as 10-bit", { skip: !h.hasFfmpeg && "needs ffmpeg" }, function () {
  if (!/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  const env = { env: { ...process.env, CHROME_PATH: "/nonexistent/chrome" } };
  const words = h.write("formats-words.json", { words: h.evenWords("every format says what it lost", { start: 0.2 }) });
  const cases = [
    ["ffv1-444-12.mkv", ["-c:v", "ffv1", "-pix_fmt", "yuv444p12le"], "The video is 12-bit 4:4:4; it was written as 8-bit 4:2:0, which every app takes."],
    ["ffv1-422-12.mkv", ["-c:v", "ffv1", "-pix_fmt", "yuv422p12le"], "The video is 12-bit 4:2:2; it was written as 8-bit 4:2:0, which every app takes."],
    ["x264-444.mp4", ["-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv444p"], "The video is 4:4:4; it was written as 4:2:0, which every app takes."],
    ["raw-nv12.nut", ["-c:v", "rawvideo", "-pix_fmt", "nv12"], ""],
  ];
  for (const [name, args, note] of cases) {
    const file = out(`format-${name}`);
    h.ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=360x640:r=30:d=2", "-f", "lavfi", "-i", "sine=d=2", ...args, "-c:a", name.endsWith(".mp4") ? "aac" : "pcm_s16le", "-shortest", file]);
    const c = caption([file, "--words", words, "--libass", "--out", out(`format-${name.replace(/\./g, "-")}`)], env);
    const said = c.notes.filter((n) => /-bit|4:[0-4]:[0-4]/.test(n));
    assert.deepEqual(said, note ? [note] : [], name);
  }
});

// The color of one pixel of a picture.
const pictureAt = (file, x, y) => [...spawnSync("ffmpeg", ["-v", "error", "-i", file, "-vf", `crop=1:1:${x}:${y},format=rgb24`, "-f", "rawvideo", "-"], { maxBuffer: 1 << 20 }).stdout];

test("sheet.png and safe-zones.png show an HD video's colors as players show them: its frames go to Chrome as PNG, not as a JPEG of the BT.709 picture, which Chrome reads as BT.601, and a PNG that names no primaries or transfer, which Chrome converts its colors by", { skip }, () => {
  // 192,48,48 all over, coded BT.709 and tagged BT.709 in its primaries, transfer and matrix, as launch-film writes its films and phones record, 720x1280.
  const red = out("red-709.mp4");
  h.ffmpeg(["-f", "lavfi", "-i", "color=c=0xc03030:s=720x1280:r=30:d=2,format=rgb24", "-f", "lavfi", "-i", "sine=d=2", "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv", "-c:v", "libx264", "-preset", "veryfast", "-crf", "10", "-c:a", "aac", "-shortest", red]);
  const v = h.probe(red).streams.find((s) => s.codec_type === "video");
  assert.deepEqual([v.color_primaries, v.color_transfer, v.color_space, v.color_range], ["bt709", "bt709", "bt709", "tv"]);
  const words = h.write("red-words.json", { words: h.evenWords("red as it is", { start: 0.2 }) });
  const c = caption([red, "--words", words, "--out", out("red-709")]);
  assert.equal(c.cues.length, 1);
  // The first frame of the sheet is 240 px wide, 24 px in from its top left corner; a point well above the captions. In
  // safe-zones.png, a point of the first phone clear of its margins and buttons.
  near(pictureAt(path.join(out("red-709"), "sheet.png"), 144, 174), [192, 48, 48], 4, "sheet.png");
  near(pictureAt(path.join(out("red-709"), "safe-zones.png"), 120, 200), [192, 48, 48], 4, "safe-zones.png");
  // The pictures ffmpeg makes without Chrome name none either, so a viewer shows them as they are.
  caption([red, "--words", words, "--libass", "--out", out("red-709-plain")], { env: { ...process.env, CHROME_PATH: "/nonexistent/chrome" } });
  for (const picture of ["sheet.png", "safe-zones.png"]) assert.deepEqual(pngChunks(path.join(out("red-709-plain"), picture)).filter((type) => ["cICP", "cHRM", "gAMA", "sRGB", "iCCP"].includes(type)), [], picture);
});

test("a YCgCo video's picture is converted to the matrix its captions take, which captioned.mp4 says, and one in ICtCp, which nothing converts, keeps its matrix and says the captions' colors are coded for another", { skip: !h.hasFfmpeg && "needs ffmpeg" }, function () {
  if (!/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  const env = { env: { ...process.env, CHROME_PATH: "/nonexistent/chrome" } };
  const words = h.write("ycgco-words.json", { words: h.evenWords("coded in green and orange", { start: 0.2 }) });
  // A picture coded in YCgCo, in TV range: 255,210,63 above, 26,107,69 below.
  const coded = ([r, g, b]) => [0.25 * r + 0.5 * g + 0.25 * b, -0.25 * r + 0.5 * g - 0.25 * b, 0.5 * r - 0.5 * b].map((c, i) => Math.round(i ? 128 + (224 * c) / 255 : 16 + (219 * c) / 255));
  const [top, bottom] = [coded([255, 210, 63]), coded([26, 107, 69])];
  const raw = out("ycgco.yuv");
  fs.writeFileSync(raw, Buffer.concat([0, 1, 2].map((p) => Buffer.concat([Buffer.alloc(360 * 320, top[p]), Buffer.alloc(360 * 320, bottom[p])]))));
  const ycgco = out("true-ycgco.mp4");
  h.ffmpeg(["-f", "rawvideo", "-pix_fmt", "yuv444p", "-s", "360x640", "-r", "30", "-i", raw, "-f", "lavfi", "-i", "sine=d=2", "-vf", "loop=loop=59:size=1:start=0,setparams=colorspace=bt709:range=tv,format=yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-crf", "8", "-bsf:v", "h264_metadata=matrix_coefficients=8", "-c:a", "aac", "-t", "2", ycgco]);
  assert.equal(h.probe(ycgco).streams.find((s) => s.codec_type === "video").color_space, "ycgco");
  const c = caption([ycgco, "--words", words, "--libass", "--out", out("true-ycgco")], env);
  const file = path.join(out("true-ycgco"), "captioned.mp4");
  assert.equal(h.probe(file).streams.find((s) => s.codec_type === "video").color_space, "smpte170m");
  near(pixelAt(file, 40, 40, "bt601", "tv"), [255, 210, 63], 5, "above");
  near(pixelAt(file, 40, 400, "bt601", "tv"), [26, 107, 69], 5, "below");
  assert.ok(!c.notes.some((n) => /color matrix is/.test(n)), c.notes.join(" | "));
  // One with odd sides, which the colorspace filter takes only once they are even.
  const odd = out("odd-ycgco.mkv");
  h.ffmpeg(["-f", "lavfi", "-i", "color=c=gray:s=362x642:r=25:d=1", "-vf", "format=yuv444p,crop=361:641:0:0:exact=1", "-c:v", "libx264", "-bsf:v", "h264_metadata=matrix_coefficients=8", odd]);
  assert.equal(h.probe(odd).streams[0].color_space, "ycgco");
  const { width, height } = caption([odd, "--words", h.write("odd-ycgco.json", { words: h.evenWords("odd", { start: 0.2 }) }), "--libass", "--out", out("odd-ycgco")], env).output;
  assert.deepEqual([width, height], [360, 640]);
  // ICtCp: kept, and said.
  const ictcp = out("ictcp.mp4");
  h.ffmpeg(["-i", h.video({ width: 360, height: 640, seconds: 2 }), "-c", "copy", "-bsf:v", "h264_metadata=matrix_coefficients=14", ictcp]);
  const i = caption([ictcp, "--words", words, "--libass", "--out", out("ictcp")], env);
  assert.equal(h.probe(path.join(out("ictcp"), "captioned.mp4")).streams.find((s) => s.codec_type === "video").color_space, "ictcp");
  assert.ok(i.notes.includes("The video's color matrix is ICtCp, which ffmpeg converts no colors into, so captioned.mp4 keeps it, and the captions' colors are coded in BT.601: a player that follows the video's matrix shows the captions in other colors."), i.notes.join(" | "));
});

test("Chrome's captions over an HD video that names no matrix, as a browser's recording and many clips ffmpeg makes do, are coded BT.709, as players take the video, and its own picture keeps its coding, in 4:4:4 and in full range too, where ffmpeg 7.1 and newer took the picture for BT.601 and converted the captions or the picture", { skip }, () => {
  const words = h.write("unnamed-words.json", { words: h.evenWords("named no matrix", { start: 0.2 }) });
  // One 1280x720 frame written raw, so nothing names its matrix: black, or 192,48,48 coded BT.709 above black, in 4:4:4,
  // and in full range 4:2:0. Each plane is the rows of the color above, then black's.
  const unnamed = (name, format, range, top) => {
    const black = range === "pc" ? [0, 128, 128] : [16, 128, 128];
    const planes = format === "yuv444p" ? [[1280, 720], [1280, 720], [1280, 720]] : [[1280, 720], [640, 360], [640, 360]];
    const raw = out(`${name}.yuv`);
    fs.writeFileSync(raw, Buffer.concat(planes.map(([w, rows], p) => Buffer.concat([Buffer.alloc((w * rows) / 2, top ? top[p] : black[p]), Buffer.alloc((w * rows) / 2, black[p])]))));
    const file = out(`${name}.mp4`);
    h.ffmpeg(["-f", "rawvideo", "-pix_fmt", format, "-s", "1280x720", "-r", "30", "-i", raw, "-f", "lavfi", "-i", "sine=d=2", "-vf", "loop=loop=59:size=1:start=0", "-c:v", "libx264", "-preset", "veryfast", "-crf", "8", "-pix_fmt", format, "-c:a", "aac", "-t", "2", file]);
    const v = h.probe(file).streams.find((s) => s.codec_type === "video");
    assert.deepEqual([v.color_space, v.color_primaries, v.color_range === "pc"], [undefined, undefined, range === "pc"], name);
    return file;
  };
  // The lit word of a plain 8-bit 4:2:0 one.
  const red = "#ff3b30";
  caption([unnamed("unnamed-420", "yuv420p", "tv", null), "--words", words, "--highlight", red, "--out", out("unnamed-420")]);
  const { lit } = captionCoding(path.join(out("unnamed-420"), "captioned.mp4"), 0.4, 1280, 720);
  const want = coding(red, "bt709", "tv");
  assert.ok(lit.length && lit.every((c, i) => Math.abs(c - want[i]) <= 3), `the lit word is coded ${lit}, and ${red} is ${want} in BT.709`);
  // The picture of a 4:4:4 one and a full range one, which go through the scaler.
  for (const [name, format, range] of [["unnamed-444", "yuv444p", "tv"], ["unnamed-full", "yuvj420p", "pc"]]) {
    const video = unnamed(name, format, range, coding("#c03030", "bt709", range));
    near(pixelAt(video, 40, 40, "bt709", range), [192, 48, 48], 4, `${name} as made`);
    caption([video, "--words", words, "--out", out(name)]);
    const file = path.join(out(name), "captioned.mp4");
    const v = h.probe(file).streams.find((s) => s.codec_type === "video");
    assert.deepEqual([v.color_space, v.color_range], ["bt709", range], name);
    near(pixelAt(file, 40, 40, "bt709", range), [192, 48, 48], 4, name);
  }
});
