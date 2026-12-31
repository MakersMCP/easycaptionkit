"use strict";

// Whole runs on videos ffmpeg makes here: each caption and each lit word
// lands on the frame captions.json names, at any frame rate and time base,
// with frames added only where the video has too few; sheet.png takes its
// pictures from the frames that show each caption; and the result keeps the
// video's length, sound tracks and chapters, and the launch-film timeline
// beside it.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { spawnSync } = require("node:child_process");
const { readWords } = require("../skills/easycaptionkit/scripts/lib/words");
const { findChrome } = require("../skills/easycaptionkit/scripts/lib/chrome");
const { inkOf } = require("../skills/easycaptionkit/scripts/lib/places");
const h = require("./helpers");
const { out, files, caption, blackVideo, litFrames } = require("./render-helpers");
const { asNine } = require("./fixtures/nine");

// Chrome found the way the kit finds it.
const skip = (!h.hasFfmpeg && "needs ffmpeg") || (!findChrome() && "needs Chrome");

test("each caption state starts on the frame its word starts on, and captions.json names that frame", { skip }, () => {
  const video = blackVideo("black-30.mp4");
  const words = h.write("timed.json", { task: "transcribe", words: [{ word: "one", start: 1.0, end: 1.4 }, { word: "two", start: 1.5, end: 1.9 }, { word: "three", start: 2.0, end: 2.4 }] });
  const c = caption([video, "--words", words, "--highlight", "#00ff00", "--out", out("timing")]);
  const band = c.layout.band;
  const file = path.join(out("timing"), "captioned.mp4");
  const frames = litFrames(file, band);
  // A time inside a frame shows from the next frame, and captions.json says so.
  const late = caption([video, "--words", h.write("timed-late.json", { task: "transcribe", words: [{ word: "one", start: 1.01, end: 1.4 }, { word: "two", start: 1.51, end: 1.9 }, { word: "three", start: 2.02, end: 2.4 }] }), "--highlight", "#00ff00", "--out", out("timing-late")]);
  assert.equal(late.cues[0].startFrame, 31);
  assert.deepEqual(late.cues[0].words.map((w) => w.frame), [31, 46, 61]);
  const seen = litFrames(path.join(out("timing-late"), "captioned.mp4"), late.layout.band);
  assert.equal(seen.findIndex((f) => f.white > 0 || f.green > 0), 31);
  const at = seen.map((f) => Math.round(f.x / 40));
  assert.ok(at[45] !== at[46] && at[60] !== at[61], `the lit word moves at frames 46 and 61: ${at.slice(42, 64).join(",")}`);
  // Nothing before frame 30 (1.0 s), "one" lit from 30, "two" from 45, "three" from 60, gone from 84.
  const shown = frames.map((f) => f.white > 0 || f.green > 0);
  assert.equal(shown.indexOf(true), 30);
  assert.equal(shown.lastIndexOf(true), 83);
  const lit = frames.map((f) => Math.round(f.x / 40));
  assert.ok(lit[44] !== lit[45] && lit[45] === lit[59] && lit[59] !== lit[60], `the lit word moves at frames 45 and 60: ${lit.slice(40, 64).join(",")}`);
  assert.ok(frames[31].x < frames[46].x && frames[46].x < frames[61].x, "left to right");
  assert.deepEqual([c.cues[0].startFrame, c.cues[0].endFrame], [30, 84]);
  const srt = readWords(path.join(out("timing"), "captions.srt"));
  assert.equal(srt.words[0].start, 1);
});

test("on a variable frame rate and in a millisecond time base, captions.json names the frame that shows each change, and the rate the frames keep", { skip }, () => {
  // Frames dropped unevenly from 60 fps.
  const vfr = out("black-vfr.mp4");
  h.ffmpeg(["-f", "lavfi", "-i", "color=c=black:s=360x640:r=60:d=4", "-f", "lavfi", "-i", "sine=d=4", "-vf", "select='not(mod(n,3))+not(mod(n,7))'", ...h.fpsMode("vfr"), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-c:a", "aac", "-shortest", vfr]);
  const words = h.write("vfr-timed.json", { task: "transcribe", words: [{ word: "one", start: 1.01, end: 1.4 }, { word: "two", start: 1.51, end: 1.9 }, { word: "three", start: 2.02, end: 2.4 }] });
  const c = caption([vfr, "--words", words, "--highlight", "#00ff00", "--out", out("vfr-frames")]);
  const file = path.join(out("vfr-frames"), "captioned.mp4");
  const times = h.frameTimes(file);
  const firstAt = (t) => times.findIndex((p) => p >= Math.round(t * 1000) / 1000 - 1e-6);
  const named = c.cues[0].words.map((w) => w.frame);
  assert.deepEqual(named, [1.01, 1.51, 2.02].map(firstAt));
  assert.equal(c.output.frames, times.length);
  assert.ok(c.notes.some((n) => /frame rate varies/.test(n)), c.notes.join(" | "));
  // The video shows the caption from the frame named, and the lit word moves on the frames named.
  const seen = litFrames(file, c.layout.band, 360);
  assert.equal(seen.findIndex((f) => f.white > 0 || f.green > 0), c.cues[0].startFrame);
  const at = seen.map((f) => Math.round(f.x / 20));
  for (const f of named.slice(1)) assert.ok(at[f - 1] !== at[f], `the lit word moves at frame ${f}: ${at.slice(f - 3, f + 3).join(",")}`);
  // 24 fps in a Matroska file's millisecond time base: frames a millisecond off the grid.
  const mkv = out("ms-24.mkv");
  h.ffmpeg(["-f", "lavfi", "-i", "color=c=black:s=320x180:r=24:d=3", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", mkv]);
  const m = caption([mkv, "--words", h.write("ms-timed.json", { words: [{ word: "Early.", start: 1.0418, end: 1.6 }, { word: "Late.", start: 2.0418, end: 2.6 }] }), "--style", "line", "--out", out("ms-frames")]);
  assert.equal(m.output.fps, 24);
  const msTimes = h.frameTimes(path.join(out("ms-frames"), "captioned.mp4"));
  const msFirst = (t) => msTimes.findIndex((p) => p >= Math.round(t * 1000) / 1000 - 1e-6);
  assert.deepEqual(m.cues.map((cue) => cue.startFrame), [msFirst(1.0418), msFirst(2.0418)]);
});

test("in a time base as coarse as a frame, as an MP4 whose timescale is its frame rate has, or a video given frames at a steady rate, each change shows from the first frame at or after its time, the frame captions.json names, not the nearest", { skip }, () => {
  // An MP4 whose timescale is 30, and a video that holds a frame from 0.5 s to 2.5 s, which is given frames at 30 fps.
  const coarse = out("timescale-30.mp4");
  h.ffmpeg(["-f", "lavfi", "-i", "color=c=black:s=360x640:r=30:d=3", "-f", "lavfi", "-i", "sine=d=3", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-video_track_timescale", "30", "-c:a", "aac", "-shortest", coarse]);
  assert.equal(h.probe(coarse).streams.find((s) => s.codec_type === "video").time_base, "1/30");
  const held = out("held-1-to-2.mp4");
  h.ffmpeg(["-f", "lavfi", "-i", "color=c=black:s=360x640:r=30:d=4", "-f", "lavfi", "-i", "sine=d=4", "-vf", "select='lt(t,0.5)+gte(t,2.5)'", ...h.fpsMode("vfr"), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-c:a", "aac", "-shortest", held]);
  // Each word a few milliseconds after a frame: the frame after it shows it, not the one before, which is nearer.
  const words = h.write("after-a-frame.json", { words: [{ word: "one", start: 0.84, end: 1.2 }, { word: "two", start: 1.21, end: 1.5 }, { word: "three", start: 1.505, end: 2 }] });
  for (const [video, name] of [[coarse, "timescale-30"], [held, "held-filled"]]) {
    const c = caption([video, "--words", words, "--highlight", "#00ff00", "--out", out(`coarse-${name}`)]);
    assert.equal(c.output.fps, 30, name);
    const named = c.cues[0].words.map((w) => w.frame);
    assert.deepEqual(named, [26, 37, 46], name);
    const frames = litFrames(path.join(out(`coarse-${name}`), "captioned.mp4"), c.layout.band, 360);
    assert.equal(frames.findIndex((f) => f.green > 0), 26, `${name}: the first lit frame`);
    const at = frames.map((f) => Math.round(f.x / 20));
    for (const f of named.slice(1)) assert.ok(at[f - 2] === at[f - 1] && at[f - 1] !== at[f], `${name}: the lit word moves at frame ${f}: ${at.slice(f - 3, f + 2).join(",")}`);
  }
});

test("a video that holds a frame for seconds, as a screen recording that writes one only when the picture changes, is written at a steady rate, so every caption and every lit word shows on frames of its own", { skip: !h.hasFfmpeg && "needs ffmpeg" }, function () {
  if (!/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  // Frames from 0 to 1.47 s, one at 5 s, then from 8 s on.
  const sparse = out("sparse.mp4");
  h.ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=360x640:r=30:d=10", "-f", "lavfi", "-i", "sine=d=10", "-vf", "select='lt(t,1.5)+gte(t,8)+eq(n,150)'", ...h.fpsMode("vfr"), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-c:a", "aac", "-shortest", sparse]);
  assert.equal(h.frameTimes(sparse).length, 106);
  const words = h.write("sparse.json", { words: h.evenWords("the screen holds still here while the voice goes on so these words fall between two frames then the picture moves again", { start: 0.2, each: 0.3, gap: 0.12 }) });
  const env = { env: { ...process.env, CHROME_PATH: "/nonexistent/chrome" } };
  for (const style of ["line", "karaoke"]) {
    const c = caption([sparse, "--words", words, "--libass", "--style", style, "--lines", "1", "--max-chars", "14", "--out", out(`sparse-${style}`)], env);
    assert.ok(c.cues.length > 5);
    for (const cue of c.cues) assert.ok(cue.endFrame > cue.startFrame, `${style}: caption ${cue.n} (${cue.start} to ${cue.end} s) is on frames ${cue.startFrame} to ${cue.endFrame}`);
    if (style === "karaoke") {
      const lit = c.cues.flatMap((cue) => cue.words.map((w) => w.frame));
      assert.equal(new Set(lit).size, lit.length, "every lit word has a frame of its own");
    }
    assert.equal(c.output.fps, 30);
    assert.equal(c.output.frames, 300);
    assert.ok(c.notes.some((n) => /^The captions show on the video's own frames, and the video holds some frames for up to 3\.5\d s, as a recording that writes a frame only when the picture changes does, so \d+ captions would have shown late or on no frame\. captioned\.mp4 is written at 30 fps instead, each frame repeated until the next comes, so every caption shows at its time\.$/.test(n)), c.notes.join(" | "));
    assert.ok(!c.notes.some((n) => /frame rate varies|on no frame of captioned/.test(n)), c.notes.join(" | "));
  }
  // A video whose frames come evenly keeps its own.
  const even = caption([h.video({ width: 360, height: 640, seconds: 2 }), "--words", h.write("even.json", { words: h.evenWords("every frame its own", { start: 0.2 }) }), "--libass", "--out", out("even-frames")], env);
  assert.ok(!even.notes.some((n) => /steady rate|written at \d+ fps instead/.test(n)), even.notes.join(" | "));
});

test("a still picture over a podcast's sound at a frame a second is written at 24 fps, so every lit word shows on frames of its own, and a caption shorter than a frame is named and not said to show", { skip: !h.hasFfmpeg && "needs ffmpeg" }, function () {
  if (!/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  const env = { env: { ...process.env, CHROME_PATH: "/nonexistent/chrome" } };
  const still = out("still-1fps.mp4");
  h.ffmpeg(["-f", "lavfi", "-i", "color=c=navy:s=360x640:r=1:d=8", "-f", "lavfi", "-i", "sine=d=8", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-c:a", "aac", still]);
  assert.equal(h.frameTimes(still).length, 8);
  const words = h.write("podcast-words.json", { words: h.evenWords("welcome back to the show where we talk about the week and the people who made it", { start: 0.4, each: 0.26, gap: 0.04 }) });
  const c = caption([still, "--words", words, "--libass", "--out", out("still-1fps")], env);
  assert.equal(c.output.fps, 24);
  const lit = c.cues.flatMap((cue) => cue.words.map((w) => w.frame));
  assert.equal(new Set(lit).size, lit.length, "every lit word has a frame of its own");
  for (const cue of c.cues) assert.ok(cue.startFrame / 24 - cue.start < 1 / 24 + 0.011, `caption ${cue.n} starts at ${cue.start} s and shows from frame ${cue.startFrame}`);
  assert.ok(c.notes.some((n) => /^The captions show on the video's own frames, and the video has 1 frame a second, so \d+ captions would have shown late or on no frame\. captioned\.mp4 is written at 24 fps instead, each frame repeated until the next comes, so every caption shows at its time\.$/.test(n)), c.notes.join(" | "));
  // A caption up for two hundredths of a second between two frames shows on none, even at 24 fps.
  const blink = h.write("blink-words.json", { words: [{ word: "One", start: 0.4, end: 0.9 }, { word: "Blinking", start: 2.01, end: 2.02 }, { word: "Tomorrow", start: 2.03, end: 2.6 }] });
  const b = caption([still, "--words", blink, "--libass", "--style", "line", "--lines", "1", "--max-chars", "8", "--out", out("still-1fps-blink")], env);
  const unseen = b.cues.filter((cue) => cue.endFrame <= cue.startFrame).map((cue) => cue.n);
  assert.deepEqual(unseen, [2]);
  assert.ok(b.notes.some((n) => /^The captions show on the video's own frames, and the video has 1 frame a second, .* captioned\.mp4 is written at 24 fps instead, each frame repeated until the next comes\.$/.test(n)), b.notes.join(" | "));
  assert.ok(b.notes.includes("Caption 2 shows on no frame of captioned.mp4, which has no frame while it is up. It is in captions.srt, captions.vtt and captions.ass."), b.notes.join(" | "));
});

test("a caption that comes or goes inside the last frame of a video at a steady rate needs no frames the video does not have, and a video of few frames a second gets a usual rate", () => {
  const { fillFor, steadyRate } = require("../skills/easycaptionkit/scripts/lib/ffmpeg");
  const times = Array.from({ length: 60 }, (_, i) => i / 30);
  const v = { times, fps: 30, baseRate: "30/1", duration: 2, picture: { start: 0, end: 2, last: times.at(-1) } };
  assert.equal(fillFor(v, [{ cue: 1, from: 0.5, to: 1.99 }]), null);
  // Its last frame held for 2 s: a caption that goes in it is late.
  const held = { ...v, duration: 4, picture: { start: 0, end: 4, last: times.at(-1) } };
  assert.equal(fillFor(held, [{ cue: 1, from: 0.5, to: 3 }]).held.toFixed(2), "2.03");
  const steady = (fps, base) => steadyRate({ times: Array.from({ length: 40 }, (_, i) => i / fps), fps, baseRate: base }).rate;
  assert.deepEqual([[1, "1/1"], [2, "2/1"], [5, "5/1"], [10, "10/1"], [12, "12/1"], [15, "15/1"], [20, "20/1"]].map(([fps, base]) => steady(fps, base)), ["24", "24", "25", "30", "24", "30", "24"]);
  assert.deepEqual([[24000 / 1001, "24000/1001"], [25, "25/1"], [30, "30/1"], [60, "60/1"], [120, "120/1"]].map(([fps, base]) => steady(fps, base)), ["24000/1001", "25/1", "30/1", "60/1", "60"]);
});

test("sheet.png takes each caption's frame from the frames that show it, nearest the middle of its words, and seeks a moment before that frame", () => {
  const { shotOf, momentOf } = require("../skills/easycaptionkit/scripts/lib/draw");
  // Frames from 0 to 1.47 s, one at 5 s, then from 8 s on, at 30 fps.
  const times = [...Array.from({ length: 45 }, (_, i) => i / 30), 5, ...Array.from({ length: 60 }, (_, i) => 8 + i / 30)];
  const cue = (start, end) => ({ start, end, spoken: end });
  // A caption in the stretch with no frame but the one at 5 s is shown by that frame.
  assert.deepEqual(shotOf(cue(3.9, 5.7), times), { seek: 4.9995, time: 5 });
  // One no frame shows: the frame on screen at its moment, which the note names.
  assert.equal(shotOf(cue(1.8, 3.8), times).time, 44 / 30);
  // Frames all through: the one nearest the middle of its words.
  const near = shotOf(cue(8.2, 9), times);
  assert.ok(Math.abs(near.time - momentOf(cue(8.2, 9))) <= 1 / 60 + 1e-9, String(near.time));
  assert.ok(near.time >= 8.2 && near.time < 9);
  // Without the frames' times, the moment.
  assert.deepEqual(shotOf(cue(8.2, 9)), { seek: momentOf(cue(8.2, 9)), time: momentOf(cue(8.2, 9)) });
});

// Paints a frame's number on it as sixteen bars, light or dark.
const NUMBERED = "geq=lum='if(gte(mod(floor(N/pow(2,floor(X/20))),2),1),200,40)':cb=128:cr=128";

// The number each frame of a video shows, read from the bars at its top.
function numbersOf(file) {
  const row = spawnSync("ffmpeg", ["-v", "error", "-i", file, "-map", "0:v", ...h.fpsMode("passthrough"), "-vf", "crop=iw:16:0:0,scale=16:1:flags=area,format=gray", "-f", "rawvideo", "-"]).stdout;
  return Array.from({ length: row.length / 16 }, (_, k) => [...row.subarray(k * 16, k * 16 + 16)].reduce((n, v, b) => n + (v > 120 ? 2 ** b : 0), 0));
}

// A recording of 47 numbered frames with a tone of `seconds`, or silent with 0,
// each frame at the milliseconds `at` gives for its number, an expression of
// ffmpeg's.
const FRAMES = 47;
function recording(name, at, seconds) {
  const codecs = name.endsWith(".webm") ? ["-c:v", "libvpx", "-deadline", "realtime", "-cpu-used", "8", "-b:v", "1M", "-c:a", "libopus"] : ["-c:v", "libx264", "-preset", "veryfast", "-bf", "0", "-c:a", name.endsWith(".mkv") ? "pcm_s16le" : "aac"];
  const [tone, heard] = seconds ? [["-f", "lavfi", "-i", `sine=r=48000:d=${seconds}`], ["-map", "1:a"]] : [[], []];
  h.ffmpeg(["-f", "lavfi", "-i", `color=c=black:s=320x640:r=30,${NUMBERED},trim=end_frame=${FRAMES}`, ...tone, "-map", "0:v", ...heard, "-vf", `settb=1/1000,setpts='${at}'`, ...h.fpsMode("passthrough"), "-enc_time_base:v", "1:1000", ...codecs, "-pix_fmt", "yuv420p", out(name)]);
  return out(name);
}

// Takes what a Matroska or a WebM says of how long a frame is shown, its
// DefaultDuration, out of it, as a browser's recording says nothing of it.
function forgetsRate(file) {
  const bytes = fs.readFileSync(file);
  const at = bytes.indexOf(Buffer.from([0x23, 0xe3, 0x83]));
  assert.ok(at > 0 && at < 4000, "it says so near its start");
  const length = bytes[at + 3] & 0x7f;
  bytes.fill(0, at, at + 4 + length);
  bytes.writeUInt16BE(0xec80 | (length + 2), at);
  fs.writeFileSync(file, bytes);
  return file;
}

// Gives a WebM the length a web app writes into a browser's recording once it
// is over, in seconds, and takes out what ffmpeg alone adds, a stream's own and
// its name as what wrote the file.
function saysLength(file, seconds) {
  const bytes = fs.readFileSync(file);
  const at = bytes.indexOf(Buffer.from([0x44, 0x89, 0x88]));
  assert.ok(at > 0 && at < 4000, "it says how long it is near its start");
  bytes.writeDoubleBE(seconds * 1000, at + 3);
  for (const word of ["DURATION", "Lavf"]) for (let i = bytes.indexOf(word); i >= 0; i = bytes.indexOf(word)) bytes.write("X", i);
  fs.writeFileSync(file, bytes);
  return file;
}

test("the last screen of a recording that does not say how long a frame is shown stands to the end of the sound, and each frame before it is where it was", { skip: !h.hasFfmpeg && "needs ffmpeg" }, function () {
  if (!/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  const env = { env: { ...process.env, CHROME_PATH: "/nonexistent/chrome" } };
  const words = h.write("last-screen.json", { words: [...h.evenWords("The order goes out.", { start: 0.3 }), ...h.evenWords("And here it is placed.", { start: 3.7, each: 0.2 })] });
  // Where the last frame comes: right on a place of 30 a second, a little before one, two seconds after the frame
  // before it, and 4 ms after it.
  const films = [
    ["on-a-place", "N*1000/30", (i) => (i * 1000) / 30],
    ["before-a-place", "N*1000/30+4.5*sin(1.1*N)+4.5*sin(2.3*N)", (i) => (i * 1000) / 30 + 4.5 * Math.sin(1.1 * i) + 4.5 * Math.sin(2.3 * i)],
    ["after-two-seconds", "(N+60*gte(N,46))*1000/30+3*sin(1.1*N)", (i) => ((i + (i >= 46 ? 60 : 0)) * 1000) / 30 + 3 * Math.sin(1.1 * i)],
    ["four-ms-after", "if(eq(N,46),45*1000/30+4,N*1000/30)", (i) => (i === 46 ? 1504 : (i * 1000) / 30)],
  ];
  for (const [name, at, time] of films) {
    // The same of one that says its rate, and of an MP4, which says how long each frame is shown.
    for (const [ext, says] of [["mkv", false], ["mkv", true], ["mp4", true]]) {
      const film = `${name}${says ? "" : "-unsaid"}.${ext}`;
      const file = recording(film, at, 5);
      if (!says) forgetsRate(file);
      const c = caption([file, "--words", words, "--libass", "--style", "line", "--out", out(`${film}-out`)], env);
      const captioned = path.join(out(`${film}-out`), "captioned.mp4");
      const shown = numbersOf(captioned);
      // The rate the kit gave it: 30, or 29.97 for one whose rate ffprobe takes for that.
      const [n, d] = h.probe(captioned).streams.find((s) => s.codec_type === "video").r_frame_rate.split("/");
      const rate = n / d;
      const places = Array.from({ length: FRAMES }, (_, i) => Math.round((Math.trunc(time(i) + 1e-6) * rate) / 1000 + 1e-7));
      const wanted = Array.from({ length: Math.round(c.video.duration * rate) }, (_, k) => places.findLastIndex((place) => place <= k));
      assert.deepEqual(shown, wanted, film);
    }
  }
});

test("a film of 120 frames a second, two for each place at a steady rate, stands on its last frame to the end of the sound, not on the one before", { skip: !h.hasFfmpeg && "needs ffmpeg" }, function () {
  if (!/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  const file = out("fast.mp4");
  h.ffmpeg(["-f", "lavfi", "-i", `color=c=black:s=320x640:r=120,${NUMBERED},trim=end_frame=92`, "-f", "lavfi", "-i", "sine=r=48000:d=3", "-c:v", "libx264", "-preset", "veryfast", "-bf", "0", "-pix_fmt", "yuv420p", "-c:a", "aac", file]);
  const words = h.write("fast.json", { words: h.evenWords("The order goes out and here it is", { start: 0.2, each: 0.25, gap: 0.05 }) });
  const c = caption([file, "--words", words, "--libass", "--style", "line", "--out", out("fast-out")], { env: { ...process.env, CHROME_PATH: "/nonexistent/chrome" } });
  assert.equal(c.output.fps, 60);
  assert.equal(c.output.frames, 180);
  const shown = numbersOf(path.join(out("fast-out"), "captioned.mp4"));
  assert.deepEqual([...new Set(shown.slice(48))], [91]);
  // About half of them have no place at 60, and the note says how many are left out.
  const lost = 92 - new Set(shown).size;
  assert.ok(lost > 40 && c.notes.some((n) => /written at 60 fps instead, /.test(n) && n.endsWith(` ${lost} frames come faster than that and are left out.`)), `${lost}: ${c.notes.join(" | ")}`);
});

test("a recording that ends with its last screen, by a length that ends where that screen starts, is as long as before and ends on that screen", { skip: !h.hasFfmpeg && "needs ffmpeg" }, function () {
  if (!/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  const env = { env: { ...process.env, CHROME_PATH: "/nonexistent/chrome" } };
  // The picture holds one frame for two seconds, so the captions need more frames than it has.
  const words = h.write("ends-on-it.json", { words: h.evenWords("The order goes out and here it is", { start: 0.3, each: 0.3, gap: 0.1 }) });
  const uneven = forgetsRate(recording("uneven.webm", "(N+60*gte(N,20))*1000/30+9*sin(1.3*N)", 3.6));
  const close = forgetsRate(recording("close.mkv", "if(eq(N,46),105*1000/30+4,(N+60*gte(N,20))*1000/30)", 3.6));
  // A copy, which gives such a recording a rate and a length.
  const copy = out("close-copy.mkv");
  h.ffmpeg(["-i", close, "-c", "copy", copy]);
  for (const file of [uneven, copy]) {
    const name = path.basename(file);
    const c = caption([file, "--words", words, "--libass", "--style", "line", "--out", out(`${name}-out`)], env);
    assert.ok(c.notes.some((n) => /holds some frames for up to 2\.\d\d s/.test(n)), c.notes.join(" | "));
    const shown = numbersOf(path.join(out(`${name}-out`), "captioned.mp4"));
    assert.equal(shown.length, Math.round(c.video.duration * c.output.fps), name);
    assert.equal(shown.at(-1), FRAMES - 1, `${name}: the last frames show ${shown.slice(-4).join(", ")}`);
    assert.deepEqual(shown, [...shown].sort((a, b) => a - b), name);
  }
});

test("the last frame of a silent recording that says nothing of how long it is shown stands for a step in captioned.mp4, so a player ends on it", { skip: !h.hasFfmpeg && "needs ffmpeg" }, function () {
  if (!/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  // ffmpeg 4.4 has no way to say it.
  const says = /^ +-duration /m.test(spawnSync("ffmpeg", ["-hide_banner", "-h", "bsf=setts"], { encoding: "utf8" }).stdout);
  const words = h.write("stands-a-step.json", { words: [{ word: "Ready", start: 0.5, end: 1 }] });
  for (const name of ["a-step.mkv", "a-step.webm"]) {
    const file = saysLength(forgetsRate(recording(name, "N*70+10*mod(N,3)+7*mod(N,5)", 0)), 3.238);
    const c = caption([file, "--words", words, "--libass", "--style", "line", "--out", out(`${name}-out`)], { env: { ...process.env, CHROME_PATH: "/nonexistent/chrome" } });
    const captioned = path.join(out(`${name}-out`), "captioned.mp4");
    assert.equal(numbersOf(captioned).at(-1), FRAMES - 1, name);
    const packets = spawnSync("ffprobe", ["-v", "error", "-select_streams", "v", "-show_entries", "packet=pts_time,duration_time", "-of", "csv=p=0", captioned], { encoding: "utf8" }).stdout.trim().split("\n").map((row) => row.split(",").map(Number));
    assert.equal(packets.length, FRAMES, name);
    const [at, lasts] = packets.at(-1);
    assert.ok(Math.abs(at - 3.237) < 0.002, `${name}: ${at}`);
    if (says) assert.ok(lasts > 0.06 && lasts <= 0.1, `${name}: ${lasts}`);
    assert.ok(Math.abs(c.video.duration - (3.237 + (3.237 / (FRAMES - 1)))) < 0.002, `${name}: ${c.video.duration}`);
  }
  // Of a page that changes four times a second the last slide stands for as long as one does.
  const slides = saysLength(forgetsRate(recording("slides.mkv", "N*250+11*mod(N*N,7)", 0)), 11.523);
  const c = caption([slides, "--words", words, "--libass", "--style", "line", "--out", out("slides-out")], { env: { ...process.env, CHROME_PATH: "/nonexistent/chrome" } });
  assert.ok(Math.abs(c.video.duration - (11.522 + 11.522 / (FRAMES - 1))) < 0.002, `slides: ${c.video.duration}`);
  assert.equal(numbersOf(path.join(out("slides-out"), "captioned.mp4")).at(-1), FRAMES - 1);
});

test("a recording whose last picture is stored ahead of one shown before it ends with it, on ffmpeg 9.1 too, and made again by ffmpeg", { skip: !h.hasFfmpeg && "needs ffmpeg" }, function () {
  if (!/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  // As ffmpeg writes one it left the repeated pictures out of: the last comes at 11.96 s,
  // and beside it stand the 2.8 s until the next one stored is decoded. ffmpeg 4.4 takes
  // 0.4 s for any of them. The one stored last has a frame's length beside it, but on ffmpeg
  // 9.1 the 7.16 s until the next one is shown. In a recording whose every picture says how
  // long it stands, made again, those stand there on any.
  const late = out("last-ahead.mp4");
  const mode = /^-fps_mode/m.test(spawnSync("ffmpeg", ["-hide_banner", "-h", "full"], { encoding: "utf8", maxBuffer: 1 << 26 }).stdout) ? "-fps_mode" : "-vsync";
  const few = ["-f", "lavfi", "-i", "testsrc2=s=320x180:r=25:d=12", "-vf", "select='eq(n,0)+eq(n,20)+eq(n,50)+eq(n,120)+eq(n,299)'", mode, "vfr", "-c:v", "libx264", "-pix_fmt", "yuv420p"];
  const ahead = ["-bf", "1", "-x264-params", "b-adapt=0"];
  h.ffmpeg([...few, ...ahead, late]);
  const [plain, again] = [out("last-plain.mp4"), out("last-again.mp4")];
  h.ffmpeg([...few, "-bf", "0", plain]);
  h.ffmpeg(["-i", plain, mode, "vfr", "-c:v", "libx264", ...ahead, again]);
  const words = h.write("last-ahead.json", { words: h.evenWords("The order goes out.", { start: 0.3 }) });
  const env = { ...process.env, CHROME_PATH: "/nonexistent/chrome" };
  for (const [name, film, on] of [["ahead", late, env], ["ahead-nine", late, { ...env, ...asNine(h.dir) }], ["again", again, env]]) {
    const c = caption([film, "--words", words, "--libass", "--style", "line", "--out", out(`last-${name}-out`)], { env: { ...on, CHROME_PATH: "/nonexistent/chrome" } });
    assert.ok(c.video.duration > 11.999 && c.video.duration < 12.38, `${name}: ${c.video.duration} s`);
    assert.equal(c.output.frames, Math.round(c.video.duration * c.output.fps), name);
  }
});

test("a silent recording is as long as the length a web app wrote into it, its last screen standing to the end with a caption over it or not, and one that breaks off ends with its frames", { skip: !h.hasFfmpeg && "needs ffmpeg" }, function () {
  if (!/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  const env = { env: { ...process.env, CHROME_PATH: "/nonexistent/chrome" } };
  // 12 frames a second, the last at 3.83 s, and nothing changed on the screen until the recording was over at 6 s.
  const film = saysLength(forgetsRate(recording("silent.webm", "N*1000/12", 0)), 6);
  const first = h.evenWords("The order goes out.", { start: 0.3 });
  const runs = [
    ["silent-early", first, /^The video's last screen stands from 3\.83 s to the end at 6\.00 s, and only the length the file states says so\. captioned\.mp4 is written at \d+ fps, each frame repeated until the next comes and the last until the end, so it is as long as the video\.$/],
    ["silent-both", [...first, ...h.evenWords("And here it is.", { start: 4.4, each: 0.25 })], /and the video holds some frames for up to 2\.17 s, .* so 1 caption would have shown late or on no frame\. .* each frame repeated until the next comes and the last until the end, so every caption shows at its time\.$/],
  ];
  for (const [name, words, note] of runs) {
    const c = caption([film, "--words", h.write(`${name}.json`, { words }), "--libass", "--style", "line", "--out", out(name)], env);
    assert.ok(Math.abs(c.video.duration - 6) < 0.001, `${name}: ${c.video.duration}`);
    assert.ok(c.notes.some((n) => note.test(n)), `${name}: ${c.notes.join(" | ")}`);
    assert.ok(!c.notes.some((n) => /cut short|left out|after the video ends/.test(n)), `${name}: ${c.notes.join(" | ")}`);
    const shown = numbersOf(path.join(out(name), "captioned.mp4"));
    assert.equal(shown.length, Math.round(6 * c.output.fps), name);
    const from = shown.indexOf(FRAMES - 1);
    assert.ok(Math.abs(from / c.output.fps - 46 / 12) < 1 / c.output.fps, `${name}: the last screen comes on frame ${from} at ${c.output.fps} a second`);
    assert.deepEqual([...new Set(shown.slice(from))], [FRAMES - 1], name);
  }
  // The same file cut off, as an interrupted download leaves it.
  const cut = out("silent-cut.webm");
  fs.writeFileSync(cut, fs.readFileSync(film).subarray(0, Math.round(fs.statSync(film).size * 0.6)));
  const c = caption(["subtitles", h.write("silent-cut.json", { words: first }), "--video", cut, "--style", "line", "--out", out("silent-cut")]);
  assert.ok(c.video.duration < 46 / 12, String(c.video.duration));
  assert.ok(c.notes.some((n) => /^The video says it is 6\.00 s long, and its frames end at \d\.\d\d s, as in a file cut short by an interrupted download or copy, so the captions end there\.$/.test(n)), c.notes.join(" | "));
});

test("a silent Matroska file is as long as it states only where that can be so: not a clip ffmpeg cut from a longer film, nor one whose bytes go wrong part way, nor one that states hours more", { skip: !h.hasFfmpeg && "needs ffmpeg" }, () => {
  const words = h.write("states-more.json", { words: h.evenWords("The order goes out.", { start: 0.3 }) });
  // The seconds it is captioned for, and whether it is said to be cut short.
  const read = (file) => {
    const c = caption(["subtitles", words, "--video", file, "--style", "line", "--out", `${file}-out`]);
    return [c.video.duration, c.notes.some((n) => /as in a file cut short/.test(n))];
  };
  // The length of the film stays in a clip of it: in the tag mkvmerge wrote for years, which ffmpeg copies, and where
  // ffmpeg writes into a pipe as the clip's own.
  const film = out("long.mkv");
  const long = "00:00:20.000000000";
  h.ffmpeg(["-f", "lavfi", "-i", "color=c=gray:s=320x640:r=30:d=20", "-f", "lavfi", "-i", "sine=r=48000:d=20", "-c:v", "libx264", "-preset", "veryfast", "-g", "30", "-bf", "0", "-pix_fmt", "yuv420p", "-c:a", "aac", "-metadata:s:v:0", `DURATION-eng=${long}`, "-metadata:s:a:0", `DURATION-eng=${long}`, film]);
  const cut = ["-ss", "5.5", "-t", "2.5", "-i", film, "-c", "copy"];
  h.ffmpeg([...cut, "-an", out("clip.mkv")]);
  h.ffmpeg([...cut, out("clip-heard.mkv")]);
  const fd = fs.openSync(out("clip-pipe.mkv"), "w");
  const piped = spawnSync("ffmpeg", ["-v", "error", ...cut, "-an", "-f", "matroska", "pipe:1"], { stdio: ["ignore", fd, "pipe"] });
  fs.closeSync(fd);
  assert.equal(piped.status, 0, String(piped.stderr));
  assert.equal(Math.round(h.probe(out("clip-pipe.mkv")).format.duration), 20);
  for (const [name, short] of [["clip.mkv", false], ["clip-heard.mkv", false], ["clip-pipe.mkv", true]]) {
    const [length, said] = read(out(name));
    assert.ok(Math.abs(length - 3) < 0.15 && said === short, `${name}: ${length}, ${said}`);
  }
  // Another program's clip can have the film's tag alone.
  const others = fs.readFileSync(out("clip.mkv"));
  others.write("X", others.lastIndexOf("DURATION", others.indexOf("00:00:03.0")));
  for (let i = others.indexOf("Lavf"); i >= 0; i = others.indexOf("Lavf")) others.write("X", i);
  fs.writeFileSync(out("clip-others.mkv"), others);
  assert.deepEqual(Object.keys(h.probe(out("clip-others.mkv")).streams[0].tags).filter((key) => /^DURATION/.test(key)), ["DURATION-eng"]);
  assert.deepEqual(read(out("clip-others.mkv")), [3, false]);
  // A copy that broke off in a file that had its whole size from the start.
  const whole = fs.readFileSync(saysLength(forgetsRate(recording("whole.webm", "N*1000/12", 0)), 6));
  // One that MKVToolNix made of a film of ffmpeg's keeps the tag that names ffmpeg, though that did not write it.
  const packed = Buffer.from(whole);
  packed.write("Lavf", packed.lastIndexOf("Xavf"));
  fs.writeFileSync(out("packed.webm"), packed);
  assert.match(JSON.stringify(h.probe(out("packed.webm")).format.tags), /"encoder":"Lavf/i);
  assert.deepEqual(read(out("packed.webm")), [6, false]);
  for (const [name, byte] of [["zeros.webm", () => 0], ["others.webm", (i) => (i * 7919) % 251]]) {
    fs.writeFileSync(out(name), whole.map((b, i) => (i < whole.length * 0.6 ? b : byte(i))));
    const [length, said] = read(out(name));
    assert.ok(length > 1 && length < 46 / 12 && said, `${name}: ${length}, ${said}`);
  }
  // Half a second past the last frame, the most of an hour, and a day.
  const says = (seconds) => read(saysLength(out("whole.webm"), seconds));
  assert.deepEqual([says(4.45), says(3500)], [[4.45, false], [3500, false]]);
  for (const [seconds, short] of [[4.3, false], [86400, true]]) {
    const [length, said] = says(seconds);
    assert.ok(length < 3.95 && said === short, `${seconds}: ${length}, ${said}`);
  }
  // A cover and a font in the file are no picture that runs on.
  const more = out("attached.mkv");
  const font = h.write("some.ttf", { no: "font" });
  const cover = out("cover.png");
  h.ffmpeg(["-f", "lavfi", "-i", "color=c=red:s=32x32", "-frames:v", "1", cover]);
  h.ffmpeg(["-i", recording("bare.mkv", "N*1000/12", 0), "-c", "copy", "-attach", font, "-metadata:s:t:0", "mimetype=font/ttf", "-attach", cover, "-metadata:s:t:1", "mimetype=image/png", more]);
  assert.equal(h.probe(more).streams.length, 3);
  assert.deepEqual(read(saysLength(forgetsRate(more), 6)), [6, false]);
});

test("a last screen that stands on by the file's length alone gets frames at a steady rate where no caption comes late too", () => {
  const { fillFor } = require("../skills/easycaptionkit/scripts/lib/ffmpeg");
  const film = (still) => ({ times: Array.from({ length: 41 }, (_, i) => i / 20), fps: 20, baseRate: "20/1", duration: 5, picture: { start: 0, end: 5, last: 2, stands: 0, still } });
  const states = [{ cue: 1, from: 0.5, to: 1.5 }];
  assert.equal(fillFor(film(false), states), null);
  const fill = fillFor(film(true), states);
  assert.deepEqual([fill.end, fill.last, fill.captions, fill.held, fill.still], [5, 2, 0, 0, true]);
});

test("a last frame is kept before the end only where the file gives it no time to stand in: one that says how long it stands ends as it says", () => {
  const { fillFor } = require("../skills/easycaptionkit/scripts/lib/ffmpeg");
  // 30 frames a second up to 0.5 s, then a frame at 3 s, 16 ms after a place, and the picture's end with it.
  const times = [...Array.from({ length: 15 }, (_, i) => i / 30), 3.018];
  const ends = (stands) => fillFor({ times, fps: 30, baseRate: "30/1", duration: 3.019, picture: { start: 0, end: 3.019, last: 3.018, stands } }, [{ cue: 1, from: 1, to: 2 }]).latest;
  assert.equal(ends(0), 90.5 / 30);
  assert.equal(ends(0.001), 90.5 / 30);
  assert.equal(ends(1 / 30), 0);
  // With the end in a later place than the frame's, it has a place of its own.
  const later = { times, fps: 30, baseRate: "30/1", duration: 5, picture: { start: 0, end: 5, last: 3.018, stands: 0 } };
  assert.equal(fillFor(later, [{ cue: 1, from: 1, to: 2 }]).latest, 0);
});

test("a picture given frames at a steady rate keeps each frame of its own where they come half a frame after the sound, as in Matroska at 24 a second", { skip: !h.hasFfmpeg && "needs ffmpeg" }, function () {
  if (!/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  const env = { env: { ...process.env, CHROME_PATH: "/nonexistent/chrome" } };
  const words = h.write("past-the-picture.json", { words: [...h.evenWords("The picture runs.", { start: 0.3 }), ...h.evenWords("And the voice goes on.", { start: 4.6, each: 0.3 })] });
  for (const rate of ["24", "24000/1001"]) {
    // AAC's lead puts the picture 21 ms after the sound in Matroska; without B-frames, as ffmpeg 4.4 writes the
    // first two of them 21 ms too early.
    const name = `numbers-${rate.replace("/", "-")}`;
    h.ffmpeg(["-f", "lavfi", "-i", `color=c=black:s=320x640:r=${rate}:d=4,${NUMBERED}`, "-f", "lavfi", "-i", "sine=r=48000:d=7", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-bf", "0", "-c:a", "aac", out(`${name}.mkv`)]);
    const c = caption([out(`${name}.mkv`), "--words", words, "--libass", "--style", "line", "--out", out(name)], env);
    assert.ok(c.notes.some((n) => /its picture ends at .* each frame repeated until the next comes/.test(n)), c.notes.join(" | "));
    const numbers = numbersOf(path.join(out(name), "captioned.mp4"));
    assert.deepEqual([numbers[0], numbers.at(-1)], [0, 95], rate);
    const shown = numbers.slice(numbers.lastIndexOf(0), numbers.indexOf(95) + 1);
    assert.deepEqual(shown, Array.from({ length: 96 }, (_, i) => i), `${rate}: the frames between the first and the last`);
  }
});

test("a picture that starts after its sound, or ends before it, is captioned for as long as the sound runs, its first frame shown from the start and its last until the end", { skip: !h.hasFfmpeg && "needs ffmpeg" }, function () {
  if (!/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  const env = { env: { ...process.env, CHROME_PATH: "/nonexistent/chrome" } };
  const words = h.write("both-ends.json", { words: h.evenWords("we start before the picture and we go on after it ends until the very end", { start: 0.3, each: 0.3, gap: 0.1 }) });
  // Matroska keeps each stream's length in a DURATION tag: a 4 s picture and 7 s of sound, a whole file. Without
  // B-frames: beside AAC ffmpeg 4.4 writes the first of them 21 ms early there, onto the place of the one before.
  const longer = out("longer-sound.mkv");
  h.ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=360x640:r=30:d=4", "-f", "lavfi", "-i", "sine=d=7", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-bf", "0", "-c:a", "aac", longer]);
  const subs = caption(["subtitles", words, "--video", longer, "--style", "line", "--out", out("longer-sound-subs")]);
  assert.ok(Math.abs(subs.video.duration - 7) < 0.1, String(subs.video.duration));
  assert.ok(subs.cues.at(-1).end > 6.5, String(subs.cues.at(-1).end));
  assert.ok(!subs.notes.some((n) => /cut short|left out|belong to this video/.test(n)), subs.notes.join(" | "));
  assert.ok(subs.notes.some((n) => /^The video's picture ends at 4\.0\d s, and its sound runs on to 7\.0\d s\. The captions go on to the end of the sound, over the last frame, which players hold\.$/.test(n)), subs.notes.join(" | "));
  const held = caption([longer, "--words", words, "--libass", "--style", "line", "--out", out("longer-sound")], env);
  assert.ok(Math.abs(held.output.duration - 7) < 0.1, String(held.output.duration));
  for (const cue of held.cues) assert.ok(cue.endFrame > cue.startFrame, `caption ${cue.n} is on frames ${cue.startFrame} to ${cue.endFrame}`);
  assert.ok(held.notes.some((n) => /its picture ends at 4\.0\d s while its sound runs on to 7\.0\d s, .* each frame repeated until the next comes and the last until the sound ends, so every caption shows at its time\.$/.test(n)), held.notes.join(" | "));
  // A picture that starts 2 s after its sound, as an MP4 keeps it with an edit list: copied
  // in, since ffmpeg 4.4 fills the start of a picture it encodes with its first frame.
  const picture = out("late-picture-only.mp4");
  h.ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=360x640:r=30:d=5", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", picture]);
  const late = out("late-picture.mp4");
  h.ffmpeg(["-f", "lavfi", "-i", "sine=d=7", "-itsoffset", "2", "-i", picture, "-map", "1:v", "-map", "0:a", "-c:v", "copy", "-c:a", "aac", late]);
  const early = caption([late, "--words", words, "--libass", "--style", "line", "--out", out("late-picture")], env);
  assert.ok(Math.abs(early.video.duration - 7) < 0.1, String(early.video.duration));
  assert.ok(early.cues.at(-1).end > 6.5, String(early.cues.at(-1).end));
  assert.equal(early.cues[0].startFrame, Math.round(early.cues[0].start * 30));
  for (const cue of early.cues) assert.ok(cue.endFrame > cue.startFrame, `caption ${cue.n} is on frames ${cue.startFrame} to ${cue.endFrame}`);
  assert.ok(early.notes.some((n) => /its picture starts at 2\.0\d s, after its sound, .* its first frame shown from the start and each frame repeated until the next comes/.test(n)), early.notes.join(" | "));
  // A 6 s picture and 9 s of sound cut at 2.5 s without encoding again: its edit list discards
  // the frames from the keyframe at 0, and the picture of captioned.mp4 ends with its sound.
  const gop = out("gop-long-sound.mp4");
  h.ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=360x640:r=30:d=6", "-f", "lavfi", "-i", "sine=d=9", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-g", "150", "-keyint_min", "150", "-sc_threshold", "0", "-c:a", "aac", gop]);
  const trimmed = out("gop-long-sound-cut.mp4");
  h.ffmpeg(["-ss", "2.5", "-i", gop, "-c", "copy", trimmed]);
  const cut = caption([trimmed, "--words", words, "--libass", "--style", "line", "--out", out("gop-long-sound-cut")], env);
  assert.ok(Math.abs(cut.video.duration - 6.5) < 0.05, String(cut.video.duration));
  const streams = h.probe(path.join(out("gop-long-sound-cut"), "captioned.mp4")).streams;
  const length = (type) => Number(streams.find((s) => s.codec_type === type).duration);
  assert.ok(Math.abs(length("video") - length("audio")) < 0.1, `picture ${length("video")} s, sound ${length("audio")} s`);
});

test("a caption that runs to the end of the video is still there on the last frame", { skip }, () => {
  const video = blackVideo("black-25.mp4", { width: 640, height: 360, fps: 25, seconds: 2 });
  const words = h.write("to-the-end.json", { words: [{ word: "Until", start: 1.0, end: 1.4 }, { word: "the", start: 1.4, end: 1.6 }, { word: "end.", start: 1.6, end: 1.98 }] });
  const c = caption([video, "--words", words, "--style", "line", "--out", out("to-the-end")]);
  assert.equal(c.cues.at(-1).end, 2);
  const file = path.join(out("to-the-end"), "captioned.mp4");
  const band = c.layout.band;
  const last = h.region(file, 1.96, { x: 0, y: band.y, w: 640, h: band.height });
  let white = 0;
  for (let i = 0; i < last.length; i += 3) if (last[i] > 220 && last[i + 1] > 220 && last[i + 2] > 220) white++;
  assert.ok(white > 100, `${white} white pixels on the last frame`);
  assert.equal(h.probe(file).streams.find((s) => s.codec_type === "video").nb_read_frames, "50");
});

test("a launch-film timeline next to the film is written with the run's umask, as every other file of the run is, not with the mode of the file it comes from", { skip: skip || (process.platform === "win32" && "needs a umask") }, () => {
  const folder = out("umask-film");
  fs.mkdirSync(folder, { recursive: true });
  const film = path.join(folder, "film.mp4");
  fs.copyFileSync(blackVideo("black-umask.mp4", { width: 360, height: 640, seconds: 2 }), film);
  const timeline = path.join(folder, "film.timeline.json");
  fs.writeFileSync(timeline, JSON.stringify({ clips: [{ id: "one", at: 0 }, { id: "two", at: 1 }] }));
  fs.chmodSync(timeline, 0o664);
  const words = h.write("umask-words.json", { words: h.evenWords("a film with its cuts", { start: 0.2 }) });
  const r = spawnSync("sh", ["-c", 'umask 077 && exec "$0" "$@"', process.execPath, h.CLI, film, "--words", words, "--style", "line", "--out", path.join(folder, "out")], { encoding: "utf8", timeout: 600_000 });
  assert.equal(r.status, 0, r.stderr);
  const mode = (name) => fs.statSync(path.join(folder, "out", name)).mode & 0o777;
  assert.equal(fs.readFileSync(path.join(folder, "out", "captioned.timeline.json"), "utf8"), fs.readFileSync(timeline, "utf8"));
  for (const name of ["captioned.timeline.json", "captioned.mp4", "CAPTIONS.md", "words.json"]) assert.equal(mode(name).toString(8), "600", name);
});

test("a file by a launch-film timeline's name far bigger than one is passed over, and said, where the run read it whole after the encode and a file past 2 GiB ended it with Node's error and no video", { skip: !h.hasFfmpeg && "needs ffmpeg" }, function () {
  if (!/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  const folder = out("big-timeline");
  fs.mkdirSync(folder, { recursive: true });
  const film = path.join(folder, "film.mp4");
  fs.copyFileSync(blackVideo("black-big-timeline.mp4", { width: 360, height: 640, seconds: 2 }), film);
  // 2.5 GiB, a sparse file that takes no room, where the disk keeps one so; else 5 MB.
  const timeline = path.join(folder, "film.timeline.json");
  fs.writeFileSync(timeline, "");
  fs.truncateSync(timeline, process.platform === "win32" ? 5 * 2 ** 20 : 2.5 * 2 ** 30);
  const words = h.write("big-timeline-words.json", { words: h.evenWords("a film and a big file", { start: 0.2 }) });
  const c = caption([film, "--words", words, "--libass", "--out", path.join(folder, "out")], { env: { ...process.env, CHROME_PATH: "/nonexistent/chrome" } });
  assert.equal(fs.existsSync(path.join(folder, "out", "captioned.timeline.json")), false);
  assert.ok(fs.statSync(path.join(folder, "out", "captioned.mp4")).size > 0);
  assert.ok(c.notes.includes(`film.timeline.json, next to the video, is ${process.platform === "win32" ? "5.0 MB" : "2.5 GB"}, far more than a launch-film timeline holds, so it was not copied as captioned.timeline.json.`), c.notes.join(" | "));
  fs.rmSync(timeline, { force: true });
});

// A folder someone sent can hold, beside the video, a link by the timeline's
// name to any file the user can read. In 0.2.0 and before, what it led to went
// into the folder that goes out with the video.
test("a file beside the video goes with captioned.mp4 as its timeline only where it is one, a JSON object with a list of clips, and never through a link: any other is passed over and said, and nothing it holds is written", { skip: (!h.hasFfmpeg && "needs ffmpeg") || (process.platform === "win32" && "needs symbolic links") }, function () {
  if (!/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  const root = out("beside");
  const film = h.video({ width: 360, height: 640, seconds: 1 });
  const words = h.write("beside-words.json", { words: h.evenWords("cut to it", { start: 0.1, each: 0.2, gap: 0.05 }) });
  const secret = path.join(root, "private.txt");
  const real = path.join(root, "real.json");
  const text = '{"fps": 30, "clips": [{"id": "one", "at": 0}, {"id": "two", "at": 0.5}]}\n';
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(secret, "the words of a private file\n");
  fs.writeFileSync(real, text);
  const link = "is a link, and easycaptionkit copies no file through one, so it was not copied as captioned.timeline.json.";
  const none = "is no launch-film timeline, a JSON object with a list of clips, so it was not copied as captioned.timeline.json.";
  const odd = "is no file, so it was not copied as captioned.timeline.json.";
  const cases = {
    "to-text": [(file) => fs.symlinkSync(secret, file), link],
    "to-timeline": [(file) => fs.symlinkSync(real, file), link],
    "to-nothing": [(file) => fs.symlinkSync(path.join(root, "nothing"), file), link],
    text: [(file) => fs.copyFileSync(secret, file), none],
    "no-clips": [(file) => fs.writeFileSync(file, '{"token": "the words of a private file"}'), none],
    "empty-clips": [(file) => fs.writeFileSync(file, '{"clips": [], "token": "the words of a private file"}'), none],
    list: [(file) => fs.writeFileSync(file, '[{"clips": [1]}]'), none],
    deep: [(file) => fs.writeFileSync(file, `{"clips": ${"[".repeat(100_000)}${"]".repeat(100_000)}}`), none],
    folder: [(file) => fs.mkdirSync(file), odd],
    pipe: [(file) => assert.equal(spawnSync("mkfifo", [file]).status, 0), odd],
    true: [(file) => fs.writeFileSync(file, text), "", text],
    // The same file, with a link to another in its place once the run has looked at it.
    late: [(file) => fs.writeFileSync(file, text), link],
    // Its bytes are no UTF-8, as a tool that writes Latin-1 leaves them.
    latin: [(file) => fs.writeFileSync(file, Buffer.from('{"clips": [{"id": "caf\u00e9"}]}', "latin1")), "", '{\n  "clips": [\n    {\n      "id": "caf\ufffd"\n    }\n  ]\n}\n'],
  };
  const hook = h.write("beside-late.js", `const fs = require("node:fs");
const { lstatSync } = fs;
fs.lstatSync = (at, ...rest) => {
  const stat = lstatSync(at, ...rest);
  if (!String(at).endsWith("film.timeline.json") || !new Error().stack.includes("timelineBeside") || stat?.isSymbolicLink()) return stat;
  fs.unlinkSync(at);
  fs.symlinkSync(${JSON.stringify(real)}, at);
  return stat;
};
`);
  for (const [name, [put, said, copy]] of Object.entries(cases)) {
    const folder = path.join(root, name);
    fs.mkdirSync(folder);
    fs.copyFileSync(film, path.join(folder, "film.mp4"));
    put(path.join(folder, "film.timeline.json"));
    const c = caption([path.join(folder, "film.mp4"), "--words", words, "--libass", "--for", "square", "--out", path.join(folder, "out")], { env: { ...process.env, CHROME_PATH: "/nonexistent/chrome", ...(name === "late" && { NODE_OPTIONS: `--require "${hook}"` }) }, timeout: 120_000 });
    const beside = path.join(folder, "out", "captioned.timeline.json");
    assert.equal(fs.existsSync(beside) ? fs.readFileSync(beside, "utf8") : null, copy === undefined ? null : copy, name);
    assert.deepEqual(c.notes.filter((note) => /timeline/.test(note)), said ? [`film.timeline.json, next to the video, ${said}`] : [], name);
    for (const file of files(path.join(folder, "out"))) assert.ok(!fs.readFileSync(path.join(folder, "out", file)).includes("private file"), `${name}: ${file}`);
  }
  // A link to a file of the run before is not read, so it stops no run into
  // that folder; the same file by another name is, and does.
  const folder = path.join(root, "to-text");
  const again = [path.join(folder, "film.mp4"), "--words", words, "--libass", "--for", "square", "--out", path.join(folder, "out")];
  const beside = path.join(folder, "film.timeline.json");
  const env = { ...process.env, CHROME_PATH: "/nonexistent/chrome" };
  fs.unlinkSync(beside);
  fs.symlinkSync(path.join("out", "captions.srt"), beside);
  assert.deepEqual(caption(again, { env, timeout: 120_000 }).notes.filter((note) => /timeline/.test(note)), [`film.timeline.json, next to the video, ${link}`]);
  fs.unlinkSync(beside);
  fs.linkSync(path.join(folder, "out", "captions.srt"), beside);
  const r = h.run(again, { env });
  assert.deepEqual([r.status, r.stderr], [1, `easycaptionkit: ${beside} is the captions.srt this run would write in ${path.join(folder, "out")}. Pick another --out\n`]);
});

test("a video cut short after its header is captioned as far as its frames go, with the sheet's frames in it", { skip }, () => {
  const whole = out("whole-for-cut.mp4");
  h.ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=360x640:r=30:d=8", "-f", "lavfi", "-i", "sine=f=440:d=8", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", "-movflags", "+faststart", whole]);
  const cut = out("cut-for-caption.mp4");
  fs.writeFileSync(cut, fs.readFileSync(whole).subarray(0, Math.round(fs.statSync(whole).size * 0.45)));
  const words = h.write("cut-words.json", { words: h.evenWords("words all through the video, past where the file was cut short and on to the end", { start: 0.2, each: 0.35, gap: 0.1 }) });
  const c = caption([cut, "--words", words, "--style", "line", "--out", out("cut-caption")]);
  assert.ok(c.video.duration < 6, String(c.video.duration));
  assert.ok(c.notes.some((n) => /^The video says it is 8\.00 s long, and its frames end at /.test(n)), c.notes.join(" | "));
  for (const name of ["captioned.mp4", "sheet.png", "safe-zones.png"]) assert.ok(fs.statSync(path.join(out("cut-caption"), name)).size > 0, name);
});

test("the captioned video keeps the frames, the length and the sound of the one given", { skip }, () => {
  const video = h.video({ width: 1080, height: 1920, fps: 30, seconds: 5, rate: 48000, channels: 2 });
  const words = h.write("five.json", { task: "transcribe", words: h.evenWords("Launch week is here and this one goes out with captions people can read", { start: 0.3, each: 0.24, gap: 0.06 }) });
  const fonts = h.fontKit("fonts-e2e");
  const brand = h.brandKit("brand-e2e", [{ hex: "#1a6b45", role: "logo" }]);
  const folder = out("keep");
  const c = caption([video, "--words", words, "--fonts", fonts, "--brand", brand, "--out", folder]);
  assert.deepEqual(files(folder), ["CAPTIONS.md", "captioned.mp4", "captions.ass", "captions.json", "captions.srt", "captions.vtt", "safe-zones.png", "sheet.png", "words.json"]);
  const before = h.probe(video);
  const after = h.probe(path.join(folder, "captioned.mp4"));
  const v0 = before.streams.find((s) => s.codec_type === "video");
  const v1 = after.streams.find((s) => s.codec_type === "video");
  assert.equal(v1.nb_read_frames, v0.nb_read_frames);
  assert.equal(`${v1.width}x${v1.height}`, "1080x1920");
  assert.equal(v1.r_frame_rate, "30/1");
  assert.ok(Math.abs(Number(after.format.duration) - Number(before.format.duration)) < 0.05);
  assert.equal(h.audioMd5(path.join(folder, "captioned.mp4")), h.audioMd5(video), "the sound is copied, not encoded again");
  assert.equal(c.look.font, "Inter");
  assert.ok(c.look.drawn.some((f) => f.family === "Inter" && f.glyphs > 0), JSON.stringify(c.look.drawn));
  assert.equal(c.look.highlightMode, "patch");
  assert.deepEqual(c.places.map((p) => p.place), ["tiktok", "reels", "shorts"]);
  // The captions stay inside every place's margins: the band they are
  // drawn in reaches past the block only by the outline and its shadow.
  const ink = inkOf(c.layout.fontPx, { style: "karaoke" });
  assert.ok(c.layout.band.y >= 288 - ink.reach && c.layout.band.y + c.layout.band.height <= 1920 - 672 + Math.ceil(ink.reach + ink.shadow.y + c.layout.fontPx * 0.05) + 2, JSON.stringify(c.layout.band));
  const md = fs.readFileSync(path.join(folder, "CAPTIONS.md"), "utf8");
  for (const part of ["## Files", "## Look", "## Where the captions sit", "## Reading speed", "## The words", "## Font license", "SIL Open Font License"]) assert.ok(md.includes(part), part);
  // words.json reads back as the words it came from.
  const back = readWords(path.join(folder, "words.json"));
  assert.equal(back.format, "easycaptionkit");
  assert.equal(back.words.length, 14);
  // A second run replaces this run's files and keeps someone's own.
  fs.writeFileSync(path.join(folder, "notes.txt"), "mine");
  caption([video, "--words", words, "--style", "line", "--out", folder]);
  assert.equal(fs.readFileSync(path.join(folder, "notes.txt"), "utf8"), "mine");
  assert.equal(JSON.parse(fs.readFileSync(path.join(folder, "captions.json"), "utf8")).style, "line");
  // A misheard word fixed in words.json, and the run made again from it in place.
  const list = JSON.parse(fs.readFileSync(path.join(folder, "words.json"), "utf8"));
  list.words[0].text = "Lunch";
  fs.writeFileSync(path.join(folder, "words.json"), JSON.stringify(list));
  const fixed = caption([video, "--words", path.join(folder, "words.json"), "--style", "line", "--out", folder]);
  assert.match(fixed.cues[0].text, /^Lunch week/);
  assert.match(fs.readFileSync(path.join(folder, "captions.srt"), "utf8"), /Lunch week/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(folder, "words.json"), "utf8")).words[0].text, "Lunch");
});

// Has `change` write into each block of the second track of a Matroska file,
// its first sound: it gets the file's bytes, where the block starts and where
// what it holds does. How many there were. An id and a size say how many bytes
// they take by where their first bit is set.
function inSound(file, change) {
  const bytes = fs.readFileSync(file);
  let blocks = 0;
  const number = (at, whole) => {
    const long = Math.clz32(bytes[at]) - 23;
    let value = whole ? bytes[at] : bytes[at] & (0xff >> long);
    for (let i = 1; i < long; i++) value = value * 256 + bytes[at + i];
    return { value, next: at + long };
  };
  const walk = (at, end) => {
    while (at < end) {
      const id = number(at, true).value;
      const size = number(number(at, true).next, false);
      const to = Math.min(end, size.next + size.value);
      // The segment, its clusters, and in them each block, by itself or in a group.
      if (id === 0x18538067 || id === 0x1f43b675) walk(size.next, to);
      else if (id === 0xa3 || id === 0xa0) {
        const held = id === 0xa3 ? size.next : number(number(size.next, true).next, false).next;
        if (bytes[held] === 0x82) {
          change(bytes, at, held);
          blocks++;
        }
      }
      at = to;
    }
  };
  walk(0, bytes.length);
  fs.writeFileSync(file, bytes);
  return blocks;
}

test("sound whose packets are not marked as key ones is in the captioned video as it was", { skip }, () => {
  const film = out("unmarked.mkv");
  h.ffmpeg(["-i", h.video({ width: 360, height: 640, seconds: 2 }), "-c", "copy", film]);
  const marked = h.audioMd5(film);
  // As a program that marks the frames of a picture alone writes it.
  assert.ok(inSound(film, (bytes, at, held) => (bytes[held + 3] &= 0x7f)) > 50);
  const c = caption([film, "--words", h.write("unmarked.json", { words: h.evenWords("said out loud", { start: 0.2 }) }), "--style", "line", "--out", out("unmarked")]);
  assert.deepEqual(c.output.audio, [{ codec: "aac", channels: 2, rate: 48000, copied: true }]);
  assert.equal(h.audioMd5(path.join(out("unmarked"), "captioned.mp4")), marked);
});

test("a sound track that holds nothing, as where no sound came to a recorder, is none of the video's: a silent recording is as long as it states and is said to have no sound, and a track beside it is told of by itself", { skip }, () => {
  const words = h.write("nothing-heard.json", { words: h.evenWords("said on the screen", { start: 0.2, each: 0.25, gap: 0.05 }) });
  const emptied = (file) => {
    // Each block becomes room that holds nothing.
    assert.ok(inSound(file, (bytes, at) => (bytes[at] = 0xec)) > 20);
    return file;
  };
  const silent = emptied(saysLength(forgetsRate(recording("nothing-heard.mkv", "N*1000/12", 2)), 6));
  const c = caption([silent, "--words", words, "--style", "line", "--out", out("nothing-heard")]);
  assert.deepEqual([c.video.duration, c.video.audio, c.output.audio], [6, [], []]);
  assert.ok(c.notes.includes("The video has no sound.") && !c.notes.some((n) => /made AAC|cut short/.test(n)), c.notes.join(" | "));
  const two = out("one-heard.mkv");
  h.ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=320x640:r=30:d=2", "-f", "lavfi", "-i", "sine=r=48000:d=2", "-map", "0", "-map", "1", "-map", "1", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-c:a:0", "aac", "-c:a:1", "pcm_s16le", two]);
  const heard = caption([emptied(two), "--words", words, "--style", "line", "--out", out("one-heard")]);
  assert.deepEqual(heard.output.audio, [{ codec: "aac", channels: 1, rate: 48000, copied: false, from: "pcm_s16le" }]);
  assert.ok(heard.notes.includes("The sound (pcm_s16le) was made AAC at 128k, at the same rate, as only AAC is copied."), heard.notes.join(" | "));
});

test("a sound track ffmpeg has no decoder for, as the spatial one an iPhone writes beside the stereo one, is left out of captioned.mp4 and told of, and the others are kept", { skip }, () => {
  const words = h.write("unread.json", { words: h.evenWords("filmed on a phone", { start: 0.2, each: 0.3, gap: 0.05 }) });
  const made = out("three-sounds.mov");
  const tones = [440, 220, 330].flatMap((f) => ["-f", "lavfi", "-i", `sine=f=${f}:d=2:sample_rate=48000`]);
  h.ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=320x640:r=30:d=2", ...tones, "-map", "0", "-map", "1", "-map", "2", "-map", "3", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-c:a", "aac", made]);
  // The same file with some of its tracks in another form by its index, which stands behind the sound.
  const saying = (name, forms) => {
    const bytes = fs.readFileSync(made);
    const all = (word) => {
      const at = [];
      for (let i = bytes.indexOf(word, bytes.lastIndexOf("moov")); i >= 0; i = bytes.indexOf(word, i + 4)) at.push(i);
      return at;
    };
    const entries = all("stsd");
    const sounds = entries.filter((at) => bytes.toString("latin1", at + 16, at + 20) === "mp4a");
    assert.equal(sounds.length, 3);
    for (const [n, form] of forms) {
      const end = entries.find((at) => at > sounds[n]) || bytes.length;
      for (const [word, put] of [["mp4a", form], ["esds", "zqzq"]]) for (const at of all(word)) if (at > sounds[n] && at < end) bytes.write(put, at, "latin1");
    }
    const file = out(name);
    fs.writeFileSync(file, bytes);
    return file;
  };
  const kept = { codec: "aac", channels: 1, rate: 48000, copied: true };
  // The one of an iPhone, which ffmpeg up to 8 has no name for.
  const phone = caption([saying("phone.mov", [[1, "apac"]]), "--words", words, "--style", "line", "--out", out("phone")]);
  assert.deepEqual(phone.output.audio, [kept, kept]);
  assert.ok(phone.notes.includes("Sound track 2 of the video (apac) is not in captioned.mp4, as this ffmpeg has no decoder for it. An iPhone writes its spatial sound so, beside the same sound in stereo, which captioned.mp4 has."), phone.notes.join(" | "));
  // One that every ffmpeg names and none decodes, MPEG-H.
  const first = out("first-alone.mov");
  h.ffmpeg(["-i", made, "-map", "0:v", "-map", "0:a:0", "-c", "copy", first]);
  const named = caption([saying("named.mov", [[1, "mhm1"], [2, "mhm1"]]), "--words", words, "--style", "line", "--out", out("named")]);
  assert.deepEqual(named.output.audio, [kept]);
  assert.ok(named.notes.includes("Sound tracks 2 and 3 of the video (mhm1) are not in captioned.mp4, as this ffmpeg has no decoder for them."), named.notes.join(" | "));
  assert.equal(h.audioMd5(path.join(out("named"), "captioned.mp4")), h.audioMd5(first));
  // One it does decode, whose sound begins behind more of the picture than ffprobe reads, is no such track.
  const late = out("late.mkv");
  h.ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=640x640:r=30:d=4,noise=alls=80:allf=t:all_seed=5", "-f", "lavfi", "-i", "sine=r=48000:d=4", "-itsoffset", "3", "-f", "lavfi", "-i", "sine=f=880:r=48000:d=1", "-map", "0", "-map", "1", "-map", "2", "-c:v", "libx264", "-preset", "ultrafast", "-qp", "8", "-pix_fmt", "yuv420p", "-c:a:0", "aac", "-c:a:1", "wavpack", late]);
  assert.ok(h.probe(late).streams.filter((s) => s.codec_type === "audio" && !s.sample_fmt).length === 1, "ffprobe says how the late track's samples come");
  const slow = caption([late, "--words", words, "--style", "line", "--out", out("late")]);
  assert.deepEqual(slow.output.audio, [kept, { ...kept, copied: false, from: "wavpack" }]);
  assert.ok(!slow.notes.some((note) => /decoder/.test(note)), slow.notes.join(" | "));
});

test("the captioned video keeps each sound track's language and the chapters, leaves out the file's own tags, its cover picture, its other tracks and the files attached to it, and says so", { skip }, () => {
  const folder = out("tagged");
  fs.mkdirSync(folder, { recursive: true });
  const meta = path.join(folder, "meta.txt");
  fs.writeFileSync(meta, ";FFMETADATA1\ntitle=My talk\nlocation=+41.0000+029.0000/\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=1000\ntitle=Intro\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=1000\nEND=2000\ntitle=Main\n");
  const subs = h.write("tagged.srt", "1\n00:00:00,200 --> 00:00:01,500\nA soft subtitle.\n");
  const video = path.join(folder, "talk.mp4");
  h.ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=360x640:r=30:d=2", "-f", "lavfi", "-i", "sine=d=2", "-i", subs, "-i", meta, "-map", "0:v", "-map", "1:a", "-map", "2:s", "-map_metadata", "3", "-map_chapters", "3", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-c:a", "aac", "-c:s", "mov_text", "-metadata:s:a:0", "language=tur", "-metadata:s:a:0", "handler_name=Turkish", video]);
  const c = caption([video, "--words", h.write("tagged.json", { words: h.evenWords("tags and chapters", { start: 0.2 }) }), "--out", path.join(folder, "out")]);
  assert.ok(c.notes.includes("captioned.mp4 keeps the picture, the sound with its language and the chapters, and leaves out the file's own tags (title and location) and its subtitle track."), c.notes.join(" | "));
  const r = spawnSync("ffprobe", ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", "-show_chapters", path.join(folder, "out", "captioned.mp4")], { encoding: "utf8" });
  const info = JSON.parse(r.stdout);
  const sound = info.streams.find((st) => st.codec_type === "audio");
  // MP4 names a track by its handler.
  assert.deepEqual([sound.tags.language, sound.tags.handler_name], ["tur", "Turkish"]);
  assert.deepEqual(info.chapters.map((ch) => ch.tags.title), ["Intro", "Main"]);
  assert.equal(info.streams.filter((st) => st.codec_type === "subtitle").length, 0);
  assert.equal(info.format.tags.title, undefined);
  assert.equal(info.format.tags.location, undefined);
  assert.equal(info.format.tags.comment, "Captioned with easycaptionkit");
  // A plain video says nothing of it.
  const plain = caption([h.video({ width: 360, height: 640, seconds: 2 }), "--words", h.write("untagged.json", { words: h.evenWords("nothing to leave out", { start: 0.2 }) }), "--out", out("untagged")]);
  assert.ok(!plain.notes.some((n) => /leaves out/.test(n)), plain.notes.join(" | "));
  // A cover picture, as yt-dlp --embed-thumbnail stores it, goes too, and says so.
  const cover = path.join(folder, "cover.png");
  h.ffmpeg(["-f", "lavfi", "-i", "color=c=red:s=64x64", "-frames:v", "1", cover]);
  const covered = path.join(folder, "covered.mp4");
  h.ffmpeg(["-i", h.video({ width: 360, height: 640, seconds: 2 }), "-i", cover, "-map", "0", "-map", "1", "-c", "copy", "-disposition:v:1", "attached_pic", covered]);
  const withCover = caption([covered, "--words", h.write("covered.json", { words: h.evenWords("a video with its cover", { start: 0.2, each: 0.3, gap: 0.05 }) }), "--out", path.join(folder, "covered")]);
  assert.ok(withCover.notes.includes("captioned.mp4 keeps the picture and the sound with its language, and leaves out its cover picture."), withCover.notes.join(" | "));
  assert.deepEqual(h.probe(path.join(folder, "covered", "captioned.mp4")).streams.map((s) => s.codec_type), ["video", "audio"]);
  // So does a second video track, and a file attached to a Matroska file, as its fonts are.
  const font = path.join(folder, "font.ttf");
  fs.copyFileSync(path.join(h.FIXTURES, "inter-latin-400.woff2"), font);
  const angles = path.join(folder, "angles.mkv");
  h.ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=360x640:r=30:d=2", "-f", "lavfi", "-i", "testsrc=s=320x240:r=30:d=2", "-f", "lavfi", "-i", "sine=d=2", "-map", "0", "-map", "1", "-map", "2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-c:a", "aac", "-attach", font, "-metadata:s:t", "mimetype=font/ttf", angles]);
  const twoAngles = caption([angles, "--words", h.write("angles.json", { words: h.evenWords("two angles and a font", { start: 0.2, each: 0.3, gap: 0.05 }) }), "--out", path.join(folder, "angles")]);
  assert.ok(twoAngles.notes.includes("captioned.mp4 keeps the picture and the sound with its language, and leaves out its other video track and the file attached to it."), twoAngles.notes.join(" | "));
  // Two sound tracks, AAC and AC-3: the first is copied as it was, and only the second is made AAC, which each place says by track.
  const tracks = path.join(folder, "two-sounds.mkv");
  h.ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=360x640:r=30:d=2", "-f", "lavfi", "-i", "sine=f=440:d=2:sample_rate=48000", "-f", "lavfi", "-i", "sine=f=220:d=2:sample_rate=48000", "-map", "0", "-map", "1", "-map", "2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-c:a:0", "aac", "-ac:a:0", "2", "-c:a:1", "ac3", "-ac:a:1", "6", "-metadata:s:a:0", "language=eng", "-metadata:s:a:1", "language=tur", tracks]);
  const two = h.run([tracks, "--words", h.write("two-sounds.json", { words: h.evenWords("one copied one made", { start: 0.2, each: 0.3, gap: 0.05 }) }), "--out", path.join(folder, "two-sounds")]);
  assert.equal(two.status, 0, two.stderr);
  // ffmpeg 4.4 writes the Matroska file's frames a little off a steady 30 fps, and every frame keeps its own time.
  assert.match(two.stdout, /\n {2}Video {5}captioned\.mp4, 360x640, [\d.]+ fps, 2\.\d\d s, sound copied as it was, track 2 \(ac3\) made AAC\n/);
  const twoJson = JSON.parse(fs.readFileSync(path.join(folder, "two-sounds", "captions.json"), "utf8"));
  assert.deepEqual(twoJson.output.audio, [{ codec: "aac", channels: 2, rate: 48000, copied: true }, { codec: "aac", channels: 6, rate: 48000, copied: false, from: "ac3" }]);
  assert.ok(twoJson.notes.includes("Sound track 2 (ac3) was made AAC at 384k, at the same rate, as only AAC is copied."), twoJson.notes.join(" | "));
  assert.match(fs.readFileSync(path.join(folder, "two-sounds", "CAPTIONS.md"), "utf8"), /\| captioned\.mp4 \| 360x640, [\d.]+ fps, 2(?:\.\d+)? s, H\.264 \(\w+\), sound copied as it was, track 2 \(ac3\) made AAC \|/);
  // The first track has the packets it had. Decoded, they differ on ffmpeg 9, which takes off the AAC encoder's delay
  // and padding as each file states them, Matroska otherwise than MP4.
  assert.equal(h.audioMd5(path.join(folder, "two-sounds", "captioned.mp4")), h.audioMd5(tracks));
  const { soundText } = require("../skills/easycaptionkit/scripts/lib/report");
  assert.equal(soundText([]), "no sound");
  assert.equal(soundText([{ copied: false, from: "pcm_s16le" }]), "sound made AAC");
  assert.equal(soundText([{ copied: true }, { copied: true }]), "2 sound tracks, copied as they were");
  assert.equal(soundText([{ copied: false, from: "ac3" }, { copied: false, from: "dts" }]), "2 sound tracks, made AAC");
  assert.equal(soundText([{ copied: true }, { copied: false, from: "ac3" }, { copied: false, from: "dts" }]), "sound copied as it was, tracks 2 (ac3) and 3 (dts) made AAC");
});
