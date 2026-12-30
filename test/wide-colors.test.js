"use strict";

// The captions' colors on a video in HDR, as phones film by themselves, and on one
// in the wider colors of Display P3 or BT.2020: the same three numbers are another,
// stronger color there, so each is said in the video's own.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { spawn, spawnSync } = require("node:child_process");
const { findChrome } = require("../skills/easycaptionkit/scripts/lib/chrome");
const h = require("./helpers");
const { out, caption } = require("./render-helpers");

const hasLibass = h.hasFfmpeg && / ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout);
const hasChrome = Boolean(findChrome());

// A brand's orange, #ff5a1f, a blue, #007aff, and white as each kind of video stores them, of 255:
// worked out apart from the kit's code, from the primaries' own coordinates and the curves of
// BT.2100, with the white of graphics at 203 cd/m2 (BT.2408).
const KINDS = {
  "HLG, as an iPhone films": { tags: ["bt2020", "arib-std-b67", "bt2020nc"], orange: [180.8, 101.9, 48.9], blue: [84.8, 112.9, 199.6], white: 191.2 },
  "PQ": { tags: ["bt2020", "smpte2084", "bt2020nc"], orange: [137.2, 102.5, 71.1], blue: [92.9, 106.1, 145.6], white: 148.1 },
  "HLG in Display P3": { tags: ["smpte432", "arib-std-b67", "bt709"], orange: [192.9, 91.6, 48.5], blue: [48.1, 112.2, 200.2], white: 191.2 },
  "PQ in Display P3": { tags: ["smpte432", "smpte2084", "bt709"], orange: [143.5, 97.6, 70.8], blue: [69.5, 105.8, 146.0], white: 148.1 },
  "Display P3, as the iOS Simulator records": { tags: ["smpte432", "iec61966-2-1", "bt709"], orange: [236.2, 101.7, 54.1], blue: [52.2, 120.1, 246.4], white: 255 },
  "BT.2020 without HDR": { tags: ["bt2020", "bt709", "bt2020nc"], orange: [212.5, 112.4, 54.6], blue: [92.2, 120.7, 245.0], white: 255 },
  "BT.709": { tags: ["bt709", "bt709", "bt709"], orange: [255, 90, 31], blue: [0, 122, 255], white: 255 },
};

// A black video that says its colors are of this kind, in 10 bits where it is HDR.
function videoOf(name, [primaries, transfer, matrix]) {
  const file = out(`${name.replace(/[^A-Za-z0-9]+/g, "-")}.mp4`);
  if (fs.existsSync(file)) return file;
  const deep = /b67|2084/.test(transfer);
  h.ffmpeg(["-f", "lavfi", "-i", "color=c=black:s=720x1280:r=30:d=1.4", "-f", "lavfi", "-i", "sine=d=1.4", "-vf", `format=${deep ? "yuv420p10le" : "yuv420p"},setparams=color_primaries=${primaries}:color_trc=${transfer}:colorspace=${matrix}:range=tv`, "-c:v", "libx264", "-preset", "veryfast", "-color_primaries", primaries, "-color_trc", transfer, "-colorspace", matrix, "-color_range", "tv", "-c:a", "aac", "-shortest", file]);
  return file;
}

// The strong color and the bright gray most of a frame's pixels have, in the numbers it stores, of 255.
function seenIn(args, matrix) {
  const run = spawnSync("ffmpeg", ["-v", "error", "-nostdin", ...args, "-frames:v", "1", "-vf", `scale=in_color_matrix=${matrix}:in_range=tv:flags=accurate_rnd+full_chroma_int,format=gbrp10le`, "-f", "rawvideo", "-"], { maxBuffer: 1 << 28 });
  assert.equal(run.status, 0, String(run.stderr));
  const each = run.stdout.length / 6;
  const [strong, gray] = [new Map(), new Map()];
  for (let i = 0; i < each; i++) {
    const [g, b, r] = [0, 1, 2].map((plane) => run.stdout.readUInt16LE(2 * (plane * each + i)));
    const apart = Math.max(r, g, b) - Math.min(r, g, b);
    const kept = apart >= 100 ? strong : apart < 12 && g > 400 ? gray : null;
    if (kept) kept.set(`${r},${g},${b}`, (kept.get(`${r},${g},${b}`) || 0) + 1);
  }
  const [color, white] = [strong, gray].map((kept) => [...kept].sort((a, b) => b[1] - a[1]).slice(0, 1).flatMap(([key]) => key.split(",").map((n) => Number(n) / 4)));
  return { color, white: white[1] };
}

// A caption run beside others: the pages' and the encoder's time adds up otherwise.
const captioned = (args) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [h.CLI, ...args], { stdio: ["ignore", "ignore", "pipe"] });
  let said = "";
  child.stderr.on("data", (data) => (said += data));
  child.on("error", reject);
  child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`exit ${code}: ${said}`))));
});

const near = (got, want, by) => got.length === want.length && got.every((n, i) => Math.abs(n - want[i]) <= by);

for (const [how, extra, missing] of [["Chrome", [], !hasChrome && "needs Chrome"], ["libass", ["--libass"], !hasLibass && "needs an ffmpeg with libass"]]) {
  test(`a spoken word has the color given on a video in HDR or in wider colors, drawn by ${how}, where a brand's orange was a deep red on an iPhone's`, { skip: (!h.hasFfmpeg && "needs ffmpeg") || missing }, async () => {
    const words = h.write("wide-words.json", { words: [{ word: "It", start: 0.1, end: 0.4 }, { word: "TILT", start: 0.4, end: 1.3 }] });
    // Both colors on the kind most phones write, one of them on each other.
    const runs = Object.entries(KINDS).flatMap(([kind, want], i) => [["orange", "#ff5a1f"], ["blue", "#007aff"]]
      .filter((_, n) => i === 0 || i % 2 === n)
      .map(([color, hex]) => ({ kind, want, color, hex, video: videoOf(kind, want.tags), folder: out(`wide-${how}-${i}-${color}`) })));
    for (let at = 0; at < runs.length; at += 4) await Promise.all(runs.slice(at, at + 4).map((r) => captioned([r.video, "--words", words, "--highlight", r.hex, "--size", "14", "--out", r.folder, ...extra])));
    for (const { kind, want, color, hex, folder } of runs) {
      const seen = seenIn(["-ss", "1", "-i", path.join(folder, "captioned.mp4")], /2020/.test(want.tags[2]) ? "bt2020" : "bt709");
      assert.ok(near(seen.color, want[color], 4), `${kind}, ${how}: ${hex} came out as ${seen.color}, not as ${want[color]}`);
      assert.ok(Math.abs(seen.white - want.white) <= 2, `${kind}, ${how}: the captions' white came out as ${seen.white}, not as ${want.white}`);
      // captions.ass keeps the color as it was given, for players.
      assert.ok(fs.readFileSync(path.join(folder, "captions.ass"), "utf8").includes(color === "orange" ? "1F5AFF&" : "FF7A00&"), `${kind}, ${how}`);
    }
  });
}

const { asStored, hexStored, storedTable, storedName, toStored } = require("../skills/easycaptionkit/scripts/lib/videocolor");
const { shownLight, lightOf } = require("../skills/easycaptionkit/scripts/lib/hdr");

test("a color as a video stores it: the values worked out apart, white at BT.2408's for graphics, and Display P3's and BT.2020's back as they were", () => {
  const names = { "HLG, as an iPhone films": "hlg", PQ: "pq", "HLG in Display P3": "hlg-p3", "PQ in Display P3": "pq-p3", "Display P3, as the iOS Simulator records": "p3", "BT.2020 without HDR": "bt2020" };
  for (const [name, kind] of Object.entries(names)) {
    const want = KINDS[name];
    for (const [rgb, wanted] of [[[255, 90, 31], want.orange], [[0, 122, 255], want.blue], [[255, 255, 255], [want.white, want.white, want.white]], [[0, 0, 0], [0, 0, 0]]]) {
      const got = asStored(kind, rgb.map((v) => v / 255)).map((v) => 255 * v);
      assert.ok(near(got, wanted, 0.2), `${kind} ${rgb}: ${got}`);
    }
  }
  assert.equal(hexStored("hlg", "#ffffff"), "#bfbfbf");
  assert.equal(hexStored("p3", "#ff5a1f"), "#ec6636");
  // The other way round by hdr.js, whose colors are turned into BT.709's.
  const srgb = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
  for (const kind of ["p3", "bt2020"]) {
    for (const rgb of [[255, 90, 31], [0, 122, 255], [255, 0, 0], [0, 255, 0], [0, 0, 255], [12, 34, 56], [128, 128, 128]]) {
      const back = shownLight(kind, ...asStored(kind, rgb.map((v) => v / 255)).map(lightOf(kind))).map((v) => 255 * srgb(Math.max(0, v)));
      assert.ok(near(back, rgb, 0.5), `${kind} ${rgb}: ${back}`);
    }
  }
});

test("ffmpeg gives every color by the table as the formula has it, and leaves how much shows through as it is", { skip: !h.hasFfmpeg && "needs ffmpeg" }, () => {
  // Colors as captions have them, an emoji's among them: strong ones, pale ones and grays, each with another opacity.
  const colors = [];
  for (const r of [0, 60, 128, 200, 255]) for (const g of [0, 60, 128, 200, 255]) for (const b of [0, 60, 128, 200, 255]) colors.push([r, g, b, 255 - (colors.length % 7) * 40]);
  for (const kind of ["hlg", "pq", "hlg-p3", "pq-p3", "p3", "bt2020"]) {
    const folder = fs.mkdtempSync(path.join(h.dir, "table-"));
    fs.writeFileSync(path.join(folder, storedName(kind)), storedTable(kind));
    const run = spawnSync("ffmpeg", ["-v", "error", "-nostdin", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${colors.length}x1`, "-i", "pipe:0", "-vf", toStored(kind), "-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1"], { cwd: folder, input: Buffer.from(colors.flat()) });
    assert.equal(run.status, 0, String(run.stderr));
    colors.forEach(([r, g, b, a], i) => {
      const got = [...run.stdout.subarray(4 * i, 4 * i + 4)];
      const want = asStored(kind, [r, g, b].map((v) => v / 255)).map((v) => 255 * v);
      assert.ok(near(got.slice(0, 3), want, 1.6) && got[3] === a, `${kind} ${r},${g},${b},${a}: ${got}, not ${want}`);
    });
  }
});

test("sheet.png shows a video in Display P3 in the colors it has, and its captions in theirs", { skip: (!h.hasFfmpeg && "needs ffmpeg") || (!hasChrome && !hasLibass && "needs Chrome or an ffmpeg with libass") }, () => {
  // The blue of iOS, #007aff, all over, as Display P3 stores it: 52,120,246.
  const file = out("p3-blue.mp4");
  h.ffmpeg(["-f", "lavfi", "-i", "color=c=0x3478f6:s=720x1280:r=30:d=2,format=rgb24", "-f", "lavfi", "-i", "sine=d=2", "-vf", "scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd,format=yuv420p,setparams=color_primaries=smpte432:color_trc=iec61966-2-1:colorspace=bt709:range=tv", "-c:v", "libx264", "-preset", "veryfast", "-crf", "10", "-color_primaries", "smpte432", "-color_trc", "iec61966-2-1", "-colorspace", "bt709", "-color_range", "tv", "-c:a", "aac", "-shortest", file]);
  const words = h.write("p3-words.json", { words: [{ word: "TILT", start: 0.2, end: 1.8 }] });
  for (const extra of [...(hasChrome ? [[]] : []), ...(hasLibass ? [["--libass"]] : [])]) {
    const folder = out(`p3-blue${extra.join("")}`);
    caption([file, "--words", words, "--style", "word", "--highlight", "#ff5a1f", "--size", "14", "--out", folder, ...extra], extra.length ? { env: { ...process.env, CHROME_PATH: "/nonexistent/chrome" } } : {});
    // The video's own file keeps the numbers it had.
    assert.ok(near(seenIn(["-ss", "1", "-i", path.join(folder, "captioned.mp4")], "bt709").color, [52, 120, 246], 3), extra.join("") || "Chrome");
    const run = spawnSync("ffmpeg", ["-v", "error", "-nostdin", "-i", path.join(folder, "sheet.png"), "-vf", "format=rgb24", "-f", "rawvideo", "-"], { maxBuffer: 1 << 28 }).stdout;
    const has = (want) => {
      let n = 0;
      for (let i = 0; i + 2 < run.length; i += 3) if (near([run[i], run[i + 1], run[i + 2]], want, 10)) n++;
      return n;
    };
    assert.ok(has([0, 122, 255]) > 20_000, `${extra.join("") || "Chrome"}: ${has([0, 122, 255])} pixels of the video's blue, ${has([52, 120, 246])} of the numbers it stores`);
    assert.ok(has([255, 90, 31]) > 40, `${extra.join("") || "Chrome"}: ${has([255, 90, 31])} pixels of the spoken word's orange`);
  }
});

test("a video in Display P3 whose sides are odd is captioned, with its pictures", { skip: (!h.hasFfmpeg && "needs ffmpeg") || (!hasChrome && !hasLibass && "needs Chrome or an ffmpeg with libass") }, () => {
  const file = out("p3-odd.mp4");
  h.ffmpeg(["-f", "lavfi", "-i", "color=c=0x3478f6:s=361x641:r=25:d=1,format=yuv444p", "-vf", "setparams=color_primaries=smpte432:color_trc=iec61966-2-1:colorspace=bt709:range=tv", "-c:v", "libx264", "-preset", "ultrafast", "-color_primaries", "smpte432", "-color_trc", "iec61966-2-1", "-colorspace", "bt709", "-color_range", "tv", file]);
  const words = h.write("odd-words.json", { words: [{ word: "Odd", start: 0.1, end: 0.8 }] });
  for (const extra of [...(hasChrome ? [[]] : []), ...(hasLibass ? [["--libass"]] : [])]) {
    const folder = out(`p3-odd${extra.join("")}`);
    caption([file, "--words", words, "--out", folder, ...extra]);
    const { width, height } = h.probe(path.join(folder, "captioned.mp4")).streams[0];
    assert.deepEqual([width, height], [360, 640]);
    for (const picture of ["sheet.png", "safe-zones.png"]) assert.ok(fs.statSync(path.join(folder, picture)).size > 0, picture);
  }
});

test("a color libass cannot draw on a video is named, on one in wider colors too, and none it can", { skip: (!h.hasFfmpeg && "needs ffmpeg") || (!hasLibass && "needs an ffmpeg with libass") }, async () => {
  const words = h.write("reach-words.json", { words: [{ word: "It", start: 0.1, end: 0.4 }, { word: "TILT", start: 0.4, end: 1.3 }] });
  const kinds = { "Display P3, as the iOS Simulator records": "p3", "BT.2020 without HDR": "bt2020", "HLG, as an iPhone films": "hlg", "BT.709": "" };
  const runs = Object.entries(kinds).map(([name, kind]) => ({ name, kind, folder: out(`reach-${kind || "bt709"}`) }));
  await Promise.all(runs.map((r) => captioned([videoOf(r.name, KINDS[r.name].tags), "--words", words, "--highlight", "#00ff00", "--size", "14", "--libass", "--out", r.folder])));
  for (const { name, kind, folder } of runs) {
    const seen = seenIn(["-ss", "1", "-i", path.join(folder, "captioned.mp4")], /2020/.test(KINDS[name].tags[2]) ? "bt2020" : "bt709").color;
    const want = kind ? asStored(kind, [0, 1, 0]).map((v) => 255 * v) : [0, 255, 0];
    const off = Math.max(...seen.map((n, i) => Math.abs(n - want[i])));
    const { notes } = JSON.parse(fs.readFileSync(path.join(folder, "captions.json"), "utf8"));
    assert.equal(notes.some((note) => /libass cannot draw #00ff00 .* nearest it can draw/.test(note)), off > 5, `${name}: ${seen}, not ${want}: ${notes.join(" | ")}`);
  }
});
