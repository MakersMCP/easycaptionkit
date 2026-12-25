"use strict";

// How whole runs go: into folders with odd names and long paths, with a
// stand-in for Ubuntu 22.04's ffmpeg 4.4, with a temporary folder of any
// path, and with a line wider than the safe space, which comes out smaller;
// and a run that is stopped or fails on the way ends its ffmpeg and Chrome
// and leaves no folder and no Chrome profile behind.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { spawnSync } = require("node:child_process");
const { findChrome } = require("../skills/easycaptionkit/scripts/lib/chrome");
const h = require("./helpers");
const { out, files, caption, blackVideo, litFrames, inkAt, pngChunks } = require("./render-helpers");

// Chrome found the way the kit finds it.
const skip = (!h.hasFfmpeg && "needs ffmpeg") || (!findChrome() && "needs Chrome");

test("output folders with % ' = , [ ] ; : ? # \\, a line break in their names, and a video named like a protocol", { skip }, () => {
  const { filterPath, libassFilter } = require("../skills/easycaptionkit/scripts/lib/ffmpeg");
  // Escaped for the option parser, then for the graph parser; a backslash
  // is a folder's separator only on Windows.
  assert.equal(filterPath("/a\\b/c:d", "linux"), "/a\\\\\\\\b/c\\\\:d");
  assert.equal(filterPath("C:\\a\\b", "win32"), "C\\\\:/a/b");
  // Both parsers take the spaces off the ends of a value that are not
  // escaped, so a space is escaped for each.
  assert.equal(filterPath("/a/kit ", "linux"), "/a/kit\\\\\\ ");
  // libass draws with ffmpeg's ass filter in its complex shaping, which
  // joins Arabic letters in a font without their presentation forms, as
  // Noto Kufi Arabic is, and Devanagari's conjuncts; the subtitles filter
  // sets the simple shaping.
  assert.equal(libassFilter("/a/captions.ass"), "ass=filename=/a/captions.ass:shaping=complex");
  if (/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) {
    // A fonts folder whose name ends in a space, next to one whose name does not.
    const spaced = path.join(h.dir, "fonts-space ");
    for (const folder of [spaced, path.join(h.dir, "fonts-space")]) fs.mkdirSync(folder, { recursive: true });
    fs.copyFileSync(path.join(h.FIXTURES, "inter-latin-400.woff2"), path.join(spaced, "inter.woff2"));
    const ass = h.write("space-fonts.ass", "[Script Info]\nScriptType: v4.00+\nPlayResX: 320\nPlayResY: 240\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: C,Inter,40,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2,0,2,10,10,10,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:00.00,0:00:01.00,C,,0,0,0,,Hello\n");
    const log = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "verbose", "-f", "lavfi", "-i", "color=c=black:s=320x240:r=2:d=1", "-filter_complex", `[0:v]${libassFilter(ass, spaced)}[v]`, "-map", "[v]", "-f", "null", "-"], { encoding: "utf8" }).stderr;
    assert.ok(log.includes(`Loading font file '${path.join(spaced, "inter.woff2")}'`), log.split("\n").filter((l) => /font/i.test(l)).join("\n"));
  }
  const source = h.video({ width: 360, height: 640, seconds: 2 });
  const named = path.join(h.dir, "take1:final.mp4");
  fs.copyFileSync(source, named);
  const words = h.write("odd-names.json", { words: h.evenWords("names that ffmpeg reads its own way", { start: 0.2, each: 0.15, gap: 0.03 }) });
  const caps = spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout;
  const runs = [[path.join(h.dir, "take%03d"), []]];
  // A line break, and ? and #, which a link would read as its query and
  // fragment: ffmpeg reads the animated PNG of the states by its name.
  if (process.platform !== "win32") runs.push([path.join(h.dir, "two\nlines? #1"), []]);
  // On Linux and macOS a backslash is a letter of a folder's name.
  if (/ subtitles /.test(caps)) runs.push([path.join(h.dir, `out it's a=b,[c];d:e %d${process.platform === "win32" ? "" : " back\\slash"}`), ["--libass"]]);
  if (/ subtitles /.test(caps) && process.platform !== "win32") runs.push([path.join(h.dir, "plain\nlines? #2"), ["--libass"], { env: { ...process.env, CHROME_PATH: "/nonexistent/chrome" } }]);
  for (const [folder, extra, options] of runs) {
    const c = caption([named, "--words", words, "--out", folder, ...extra], options);
    assert.equal(c.video.file, "take1:final.mp4");
    for (const name of ["captioned.mp4", "sheet.png", "safe-zones.png"]) assert.ok(fs.statSync(path.join(folder, name)).size > 0, `${folder}: ${name}`);
    assert.equal(h.probe(path.join(folder, "captioned.mp4")).streams.find((s) => s.codec_type === "video").nb_read_frames, h.probe(source).streams.find((s) => s.codec_type === "video").nb_read_frames);
  }
});

// ffmpeg 4.4 to 7 cut the path of a picture their image2 muxer writes past
// 1023 bytes (lib/ffmpeg.js): 4.4.2 wrote a frame meant for a path of 1033
// bytes to another name in its folder, and one meant for a path of 1100
// bytes into the folder above, each with exit 0, so a run into an out
// folder of 1000 or 1100 bytes failed at its end. A picture whose path is
// longer than 1023 bytes goes to ffmpeg as ./<name>, ffmpeg started in its
// folder. The recorders stand in for ffmpeg and ffprobe as each run
// goes, and note the longest word it was given that names a picture.
const noShell = (!h.hasFfmpeg && "needs ffmpeg") || (process.platform === "win32" && "the recorders are shell scripts");

// A folder under `from` whose whole path is `bytes` long, made.
function deepFolder(from, bytes) {
  let at = from;
  let need = bytes - Buffer.byteLength(at);
  while (need > 0) {
    let take = need > 202 ? 201 : need;
    if (need - take === 1) take -= 1;
    at = path.join(at, "d".repeat(take - 1));
    need -= take;
  }
  fs.mkdirSync(at, { recursive: true });
  return at;
}

// Every file under `base`, by its whole path, sorted.
const filesUnder = (base) =>
  fs
    .readdirSync(base, { recursive: true })
    .map((name) => path.join(base, name))
    .filter((file) => fs.statSync(file).isFile())
    .sort();

function recorders(name) {
  const tools = path.join(h.dir, name);
  fs.mkdirSync(tools, { recursive: true });
  const log = path.join(tools, "longest.log");
  for (const tool of ["ffmpeg", "ffprobe"]) {
    const real = spawnSync("sh", ["-c", `command -v ${tool}`], { encoding: "utf8" }).stdout.trim();
    fs.writeFileSync(path.join(tools, tool), `#!/bin/sh\nn=0\nfor w; do case "$w" in *.png|*.jpg) [ \${#w} -gt $n ] && n=\${#w} ;; esac; done\necho "${tool} $n" >> ${h.sq(log)}\nexec ${h.sq(real)} "$@"\n`, { mode: 0o755 });
  }
  return { ffmpeg: path.join(tools, "ffmpeg"), ffprobe: path.join(tools, "ffprobe"), longest: () => fs.readFileSync(log, "utf8").trim().split("\n").map((line) => line.split(" ")) };
}

test("a frame whose path is longer than 1023 bytes, which ffmpeg 4.4 to 7 cut, is written as that same file, as ./<name> from its folder, and one of 1023 bytes by its whole path", { skip: noShell }, async () => {
  const { frameAt } = require("../skills/easycaptionkit/scripts/lib/ffmpeg");
  const video = h.video({ width: 360, height: 640, seconds: 2 });
  const base = path.join(h.dir, "long-frames");
  const tools = recorders("long-frames-bin");
  const at = (bytes, name) => path.join(deepFolder(path.join(base, String(bytes)), bytes - Buffer.byteLength(name) - 1), name);
  // At the bound, and past it inside the name and inside a folder's name.
  const pictures = [at(1023, "zone-frame.png"), at(1024, "zone-frame.png"), at(1100, "sheet-001.png")];
  assert.deepEqual(pictures.map((p) => Buffer.byteLength(p)), [1023, 1024, 1100]);
  for (const picture of pictures) assert.equal(await frameAt({ ffmpeg: tools.ffmpeg, ffprobe: tools.ffprobe }, video, 1, picture, { width: 240 }), picture);
  // Each is where it was meant to be, a whole PNG, and nothing else is
  // anywhere: no file of a cut name.
  for (const picture of pictures) assert.equal(pngChunks(picture).pop(), "IEND", picture);
  assert.deepEqual(filesUnder(base), [...pictures].sort());
  // The picture of 1023 bytes went whole, the others as ./ and their names.
  assert.deepEqual(tools.longest(), [["ffmpeg", "1023"], ["ffmpeg", "16"], ["ffmpeg", "15"]]);
});

test("a run into an out folder of 1100 bytes writes its pictures there whole, those ffmpeg makes without Chrome and the frames it takes for Chrome", { skip: noShell }, function () {
  const caps = spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout;
  if (!/ subtitles /.test(caps)) return this.skip("this ffmpeg has no libass");
  const video = h.video({ width: 360, height: 640, seconds: 2 });
  const words = h.write("long-out.json", { words: h.evenWords("every picture where it was meant", { start: 0.2, each: 0.2, gap: 0.05 }) });
  const runs = [["plain", ["--libass"], { CHROME_PATH: "/nonexistent/chrome" }]];
  if (findChrome()) runs.push(["chrome", [], {}]);
  for (const [kind, extra, env] of runs) {
    const base = path.join(h.dir, `long-out-${kind}`);
    const folder = deepFolder(base, 1100);
    const tools = recorders(`long-out-${kind}-bin`);
    const c = caption([video, "--words", words, "--out", folder, ...extra], { env: { ...process.env, ...env, FFMPEG_PATH: tools.ffmpeg, FFPROBE_PATH: tools.ffprobe } });
    assert.equal(c.drawnWith, kind === "plain" ? "libass" : "chrome");
    assert.equal(c.notes.some((note) => note.startsWith("ffmpeg made sheet.png and safe-zones.png, plainer")), kind === "plain", c.notes.join(" | "));
    const names = ["CAPTIONS.md", "captioned.mp4", "captions.ass", "captions.json", "captions.srt", "captions.vtt", "safe-zones.png", "sheet.png", "words.json"];
    assert.deepEqual(filesUnder(base), names.map((name) => path.join(folder, name)).sort());
    for (const picture of ["sheet.png", "safe-zones.png"]) assert.equal(pngChunks(path.join(folder, picture)).pop(), "IEND", `${kind}: ${picture}`);
    // A frame for each caption shown and one for the safe zones, and, without
    // Chrome, sheet.png and safe-zones.png: each named in 1023 bytes or less.
    const named = tools.longest().filter(([tool, n]) => tool === "ffmpeg" && n !== "0");
    assert.ok(named.length >= (kind === "plain" ? 4 : 2), `${kind}: ${named.join("; ")}`);
    for (const [, n] of named) assert.ok(Number(n) <= 1023, `${kind}: ffmpeg was given a picture's path of ${n} bytes`);
  }
});

test("the caption states go to ffmpeg as one animated PNG, each frame at its own millisecond however many come before it", { skip: !h.hasFfmpeg && "needs ffmpeg" }, () => {
  const { statesFrames } = require("../skills/easycaptionkit/scripts/lib/render");
  const { writeApng } = require("../skills/easycaptionkit/scripts/lib/apng");
  // A gap before the first state, two states back to back, a gap of more than a minute, and the blank second after the last state.
  const timeline = [{ from: 0.2004, to: 0.25, file: "a" }, { from: 0.25, to: 1.0006, file: "b" }, { from: 70, to: 70.5, file: "a" }];
  const frames = statesFrames(timeline, "blank", 71);
  assert.deepEqual(frames, [{ png: "blank", ms: 200 }, { png: "a", ms: 50 }, { png: "b", ms: 751 }, { png: "blank", ms: 68999 }, { png: "a", ms: 500 }, { png: "blank", ms: 1000 }]);
  // The stream ends with the captions, not with the length a header claims.
  assert.deepEqual(statesFrames(timeline, "blank", 1e9), frames);
  // A state that runs past the video ends with it.
  assert.deepEqual(statesFrames([{ from: 1, to: 3, file: "a" }], "blank", 2), [{ png: "blank", ms: 1000 }, { png: "a", ms: 1000 }, { png: "blank", ms: 1000 }]);
  const folder = out("apng");
  fs.mkdirSync(folder, { recursive: true });
  const png = {};
  for (const [name, color] of [["blank", "black@0.0"], ["a", "red@0.5"], ["b", "lime"]]) {
    png[name] = path.join(folder, `${name}.png`);
    h.ffmpeg(["-f", "lavfi", "-i", `color=c=${color}:s=48x16,format=rgba`, "-frames:v", "1", png[name]]);
  }
  const file = path.join(folder, "states.apng");
  writeApng(file, frames.map((f) => ({ png: png[f.png], ms: f.ms })));
  const times = spawnSync("ffprobe", ["-v", "error", "-f", "apng", "-max_fps", "0", "-i", file, "-show_entries", "packet=pts_time", "-of", "csv=p=0"], { encoding: "utf8" }).stdout.trim().split("\n").map(Number);
  // The minute and more of blank is a frame held twice: a frame's time is 16 bits of milliseconds.
  assert.deepEqual(times, [0, 0.2, 0.25, 1.001, 61.001, 70, 70.5]);
  const px = spawnSync("ffmpeg", ["-v", "error", "-f", "apng", "-max_fps", "0", "-i", file, "-vf", "crop=1:1:0:0", ...h.fpsMode("passthrough"), "-f", "rawvideo", "-pix_fmt", "rgba", "-"], { maxBuffer: 1 << 20 }).stdout;
  assert.deepEqual([...px], [0, 0, 0, 0, 255, 0, 0, 127, 0, 255, 0, 255, 0, 0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 127, 0, 0, 0, 0], "each frame replaces the one before, its see-through pixels too");
});

// An ffmpeg that says it is Ubuntu 22.04's 4.4, has no -fps_mode, and,
// like MakersMCP's guard, refuses a concat list. It takes -vsync, as 4.4
// does, and gives the ffmpeg under it -fps_mode in its place where that
// one has no -vsync, as 9.0 has none.
function ffmpeg44(name) {
  const real = spawnSync("sh", ["-c", "command -v ffmpeg"], { encoding: "utf8" }).stdout.trim();
  const fake = path.join(h.dir, name, "ffmpeg");
  fs.mkdirSync(path.dirname(fake), { recursive: true });
  const vsync = h.VSYNC ? "" : 'for a in "$@"; do\n  shift\n  if [ "$a" = "-vsync" ]; then set -- "$@" -fps_mode; else set -- "$@" "$a"; fi\ndone\n';
  fs.writeFileSync(fake, `#!/bin/sh\nfor a in "$@"; do\n  case "$a" in\n    -version) echo "ffmpeg version 4.4.2-0ubuntu0.22.04.1 Copyright (c) 2000-2021 the FFmpeg developers"; exit 0 ;;\n    -fps_mode*) echo "Unrecognized option '\${a#-}'." >&2; exit 1 ;;\n    concat) echo "concat is not on the format whitelist" >&2; exit 1 ;;\n  esac\ndone\n${vsync}exec ${h.sq(real)} "$@"\n`, { mode: 0o755 });
  return fake;
}

test("on Ubuntu 22.04's ffmpeg 4.4 behind a guard that refuses concat lists, Chrome's captions and libass's are burned, each state on its frame", { skip }, () => {
  const fake = ffmpeg44("ffmpeg-44");
  const env = { env: { ...process.env, FFMPEG_PATH: fake } };
  const video = blackVideo("black-30.mp4");
  const words = h.write("timed-44.json", { task: "transcribe", words: [{ word: "one", start: 1.0, end: 1.4 }, { word: "two", start: 1.5, end: 1.9 }, { word: "three", start: 2.0, end: 2.4 }] });
  const c = caption([video, "--words", words, "--highlight", "#00ff00", "--out", out("on-44")], env);
  assert.deepEqual(c.cues[0].words.map((w) => w.frame), [30, 45, 60]);
  const frames = litFrames(path.join(out("on-44"), "captioned.mp4"), c.layout.band);
  assert.equal(frames.length, 120);
  assert.equal(frames.findIndex((f) => f.white > 0 || f.green > 0), 30);
  const lit = frames.map((f) => Math.round(f.x / 40));
  assert.ok(lit[44] !== lit[45] && lit[45] === lit[59] && lit[59] !== lit[60], `the lit word moves at frames 45 and 60: ${lit.slice(40, 64).join(",")}`);
  const libass = / subtitles /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout);
  if (libass) {
    const l = caption([video, "--words", words, "--libass", "--out", out("on-44-libass")], env);
    assert.equal(l.output.frames, 120);
    for (const name of ["captioned.mp4", "sheet.png", "safe-zones.png"]) assert.ok(fs.statSync(path.join(out("on-44-libass"), name)).size > 0, name);
    // Without Chrome, the sheet's frames go to ffmpeg's tile as one animated PNG too.
    const plain = caption([video, "--words", words, "--libass", "--out", out("on-44-plain")], { env: { ...env.env, CHROME_PATH: "/nonexistent/chrome" } });
    assert.equal(plain.drawnWith, "libass");
    assert.ok(fs.statSync(path.join(out("on-44-plain"), "sheet.png")).size > 0);
  }
  // Older than 4.4 is refused, and says so.
  const old = path.join(h.dir, "ffmpeg-43", "ffmpeg");
  fs.mkdirSync(path.dirname(old), { recursive: true });
  fs.writeFileSync(old, fs.readFileSync(fake, "utf8").replace("4.4.2-0ubuntu0.22.04.1", "4.3.6"), { mode: 0o755 });
  const r = h.run([video, "--words", words, "--out", out("on-43")], { env: { ...process.env, FFMPEG_PATH: old } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /^easycaptionkit: ffmpeg 4\.4 or newer is needed, and this one is 4\.3\./);
});

test("an FFMPEG_PATH and FFPROBE_PATH given from the folder the run starts in are refused before any work, as ffmpeg runs in the work folder and Windows reads such a path from there", { skip }, () => {
  const where = out("relative-bin");
  fs.mkdirSync(path.join(where, "bin"), { recursive: true });
  for (const name of ["ffmpeg", "ffprobe"]) fs.symlinkSync(spawnSync("sh", ["-c", `command -v ${name}`], { encoding: "utf8" }).stdout.trim(), path.join(where, "bin", name));
  const video = h.video({ width: 360, height: 640, seconds: 2 });
  const words = h.write("relative.json", { words: h.evenWords("found from here", { start: 0.2 }) });
  const why = "a path from no folder in particular, as the folder a program starts in would read it: give its whole path, or a name on PATH";
  const r = h.run([video, "--words", words, "--out", "out-chrome"], { cwd: where, env: { ...process.env, FFMPEG_PATH: "./bin/ffmpeg", FFPROBE_PATH: "./bin/ffprobe" } });
  assert.equal(r.status, 1, r.stdout);
  assert.equal(r.stderr, `easycaptionkit: easycaptionkit needs ffmpeg, and FFMPEG_PATH is ./bin/ffmpeg, ${why}. Set FFMPEG_PATH to an ffmpeg that runs, or unset it and install one (brew install ffmpeg, sudo apt install ffmpeg or winget install ffmpeg).\n`);
  assert.equal(fs.existsSync(path.join(where, "out-chrome")), false);
});

test("a line wider than the safe space comes out smaller with libass and in captions.ass, by Chrome's measure where Chrome drew it", { skip }, () => {
  const gray = out("gray-vertical.mp4");
  if (!fs.existsSync(gray)) h.ffmpeg(["-f", "lavfi", "-i", "color=c=0x808080:s=1080x1920:r=25:d=3", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", gray]);
  const words = h.write("too-wide.json", { words: [{ text: "Internationalization", start: 0.3, end: 1.2 }, { text: "matters.", start: 1.2, end: 1.8 }, { text: "makersmcp.com/kits/easycaptionkit", start: 2.0, end: 2.9 }] });
  const scaled = (folder) => fs.readFileSync(path.join(folder, "captions.ass"), "utf8").split("\n").filter((l) => l.startsWith("Dialogue:") && /\\fscx\d+\\fscy\d+/.test(l)).length;
  const libass = / subtitles /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout);
  for (const [name, extra] of [["chrome", []], ...(libass ? [["libass", ["--libass"]]] : [])]) {
    const folder = out(`too-wide-${name}`);
    const c = caption([gray, "--words", words, "--style", "line", "--for", "reels", "--out", folder, ...extra]);
    const L = c.layout;
    for (const cue of c.cues) {
      const { left, right } = inkAt(path.join(folder, "captioned.mp4"), (cue.start + cue.end) / 2, 1080, 1920);
      if (right < 0) continue;
      assert.ok(left >= L.side - 1 && right <= 1080 - L.side, `${name}, "${cue.text}": caption pixels from x ${left} to ${right}, safe space from ${L.side} to ${1080 - L.side}`);
    }
    assert.ok(scaled(folder) >= 1, `${name}: captions.ass draws the long line smaller`);
    assert.ok(c.notes.some((n) => (name === "libass" ? /a line longer than the safe space takes at \d+ px, by an estimate of the letters' width, so libass drew (it|them) smaller/ : /wider than the safe space and drawn smaller to fit/).test(n)), `${name}: ${c.notes.join(" | ")}`);
  }
  // captions.ass of a subtitles run draws it smaller too, and says so.
  const subs = caption(["subtitles", words, "--for", "reels", "--style", "line", "--out", out("too-wide-subs")]);
  assert.ok(scaled(out("too-wide-subs")) >= 1);
  assert.ok(subs.notes.some((n) => /of captions\.ass (has|have) a line longer than the safe space takes at \d+ px, by an estimate of the letters' width, so captions\.ass draws (it|them) smaller/.test(n)), subs.notes.join(" | "));
});

test("a stopped run ends its ffmpeg and Chrome and leaves no Chrome profile; Chrome starts under a long TMPDIR", { skip: (skip || ((process.platform !== "linux" || spawnSync("ps", ["--version"], { stdio: "ignore" }).status !== 0) && "needs Linux's ps")) }, async () => {
  const tmp = path.join(h.dir, "a-temporary-folder-whose-path-is-long-enough-to-trouble-chrome");
  fs.mkdirSync(tmp, { recursive: true });
  const env = { ...process.env, TMPDIR: tmp };
  const long = out("long-video.mp4");
  h.ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=720x1280:r=30:d=40", "-f", "lavfi", "-i", "sine=d=40", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", long]);
  const many = h.write("many-words.json", { words: h.evenWords(Array.from({ length: 300 }, (_, i) => `w${i}`).join(" "), { start: 0.1, each: 0.1, gap: 0.03 }) });
  const children = (pid) => spawnSync("ps", ["-o", "pid=,comm=", "--ppid", String(pid)], { encoding: "utf8" }).stdout.trim().split("\n").filter(Boolean).map((l) => ({ pid: Number(l.trim().split(/\s+/)[0]), name: l.trim().split(/\s+/)[1] }));
  const alive = (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  const stopAt = (folder, phase, signal) =>
    new Promise((resolve) => {
      const child = require("node:child_process").spawn(process.execPath, [h.CLI, long, "--words", many, "--out", folder], { env, stdio: ["ignore", "ignore", "pipe"] });
      let err = "";
      let sent = false;
      let kids = [];
      child.stderr.on("data", (d) => {
        err += d;
        if (!sent && phase.test(err)) {
          sent = true;
          setTimeout(() => {
            kids = children(child.pid);
            child.kill(signal);
          }, 1500);
        }
      });
      child.on("exit", (code, signal) => resolve({ code, signal, kids, err }));
    });
  for (const [phase, signal, name] of [[/Encoding/, "SIGTERM", "encode"], [/in Chrome/, "SIGTERM", "draw"], [/in Chrome/, "SIGINT", "draw-int"]]) {
    const folder = out(`stopped-${name}`);
    const r = await stopAt(folder, phase, signal);
    // It ends by the signal, as a program stopped that way does, and says the folder is as it was.
    assert.equal(r.signal, signal, `${name}: exit ${r.code}, ${r.err}`);
    assert.equal(r.err.trim().split("\n").pop(), `easycaptionkit: stopped, so ${folder} is as it was`, name);
    assert.ok(r.kids.length > 0, `${name}: the run had a program going`);
    await new Promise((resolve) => setTimeout(resolve, 500));
    for (const kid of r.kids) assert.equal(alive(kid.pid), false, `${name}: ${kid.name} (${kid.pid}) is still running`);
    assert.deepEqual(chromesUnder(tmp), [], `${name}: a helper of Chrome is still running`);
    assert.equal(fs.existsSync(folder), false, `${name}: the folder it made is gone`);
    assert.deepEqual(fs.readdirSync(tmp).filter((n) => n.startsWith("easycaptionkit-chrome-")), [], `${name}: a Chrome profile was left`);
  }
  // Ctrl-C in a shell loop over videos stops the loop, not just this video:
  // bash goes on to the next one unless its program died by SIGINT.
  const loop = await new Promise((resolve) => {
    const script = `for i in 1 2 3; do echo "start $i"; ${h.sq(process.execPath)} ${h.sq(h.CLI)} ${h.sq(long)} --words ${h.sq(many)} --out ${h.sq(`${out("loop")}-`)}"$i"; done`;
    const sh = require("node:child_process").spawn("bash", ["-c", script], { env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    let said = "";
    let err = "";
    let sent = false;
    sh.stdout.on("data", (d) => (said += d));
    sh.stderr.on("data", (d) => {
      err += d;
      if (!sent && /in Chrome/.test(err)) {
        sent = true;
        setTimeout(() => process.kill(-sh.pid, "SIGINT"), 1500);
      }
    });
    sh.on("exit", (code, signal) => resolve({ code, signal, said }));
  });
  assert.equal(loop.said.trim(), "start 1", `the loop went on: ${loop.said}`);
  assert.equal(loop.signal, "SIGINT");
  // Under the same long TMPDIR, a whole run draws with Chrome.
  const ok = h.run([h.video({ width: 360, height: 640, seconds: 2 }), "--words", h.write("long-tmp.json", { words: h.evenWords("drawn under a long temporary folder") }), "--out", out("long-tmp"), "--json"], { env });
  assert.equal(ok.status, 0, ok.stderr);
  assert.deepEqual(fs.readdirSync(tmp).filter((n) => n.startsWith("easycaptionkit-chrome-")), []);
});

// Chrome starts in its profile, so a relative TMPDIR named another folder
// there: a run could not start, or left Chrome's profiles behind for good.
test("a run draws with a relative TMPDIR and with one of any length, whole or relative, and leaves nothing in it or beside it", { skip: skip || (process.platform !== "linux" && "the paths here are Linux's") }, async () => {
  const { spawn } = require("node:child_process");
  const video = h.video({ width: 360, height: 640, seconds: 1 });
  const words = h.write("temps.json", { words: h.evenWords("drawn anywhere", { start: 0.1, each: 0.3, gap: 0.05 }) });
  const deep = Array(12).fill("d".repeat(250)).join("/");
  const cases = { near: "./tmp", up: "../tmp", farther: `../${deep}`, whole: null };
  await Promise.all(Object.entries(cases).map(async ([name, given]) => {
    const folder = path.join(h.dir, `temps-${name}`);
    const start = path.join(folder, "start");
    const tmp = given ? path.resolve(start, given) : path.join(folder, deep);
    fs.mkdirSync(start, { recursive: true });
    fs.mkdirSync(tmp, { recursive: true });
    const listed = () => fs.readdirSync(folder, { recursive: true }).sort();
    const before = listed();
    const to = path.join(h.dir, `temps-${name}-out`);
    let err = "";
    const child = spawn(process.execPath, [h.CLI, video, "--words", words, "--out", to], { cwd: start, env: { ...process.env, TMPDIR: given || tmp }, stdio: ["ignore", "ignore", "pipe"] });
    child.stderr.on("data", (d) => (err += d));
    const code = await new Promise((resolve) => child.once("close", resolve));
    assert.equal(code, 0, `${name}: ${err}`);
    assert.ok(fs.existsSync(path.join(to, "captioned.mp4")), name);
    assert.deepEqual(listed(), before, name);
  }));
});

// The processes whose command line names `text`, as an ffmpeg names the
// file it writes and Chrome its profile.
function holding(text) {
  const found = [];
  for (const name of fs.readdirSync("/proc")) {
    if (!/^\d+$/.test(name) || Number(name) === process.pid) continue;
    try {
      const command = fs.readFileSync(`/proc/${name}/cmdline`, "utf8").replace(/\0/g, " ");
      if (command.includes(text) && !/^(?:\S*\/)?node /.test(command)) found.push(Number(name));
    } catch {
      // Gone while it was read.
    }
  }
  return found;
}

test("a run whose output goes away while it runs, as with head, ends as it would with its files in place, and a process ended by an error nothing caught leaves no ffmpeg, Chrome, profile or folder behind", { skip: (skip || (process.platform !== "linux" && "needs Linux's /proc")) }, async () => {
  const tmp = path.join(h.dir, "gone-tmp");
  fs.mkdirSync(tmp, { recursive: true });
  const env = { ...process.env, TMPDIR: tmp };
  const video = h.video({ width: 720, height: 1280, seconds: 6 });
  const words = h.write("gone.json", { words: h.evenWords(Array.from({ length: 40 }, (_, i) => `w${i}`).join(" "), { start: 0.1, each: 0.1, gap: 0.03 }) });
  const profiles = () => fs.readdirSync(tmp).filter((n) => n.startsWith("easycaptionkit-chrome-"));
  // stdout and stderr both go away once the encode starts, as `2>&1 | head -2` makes them.
  const folder = out("gone-pipes");
  const r = await new Promise((resolve) => {
    const child = require("node:child_process").spawn(process.execPath, [h.CLI, video, "--words", words, "--out", folder], { env, stdio: ["ignore", "pipe", "pipe"] });
    let err = "";
    child.stderr.on("data", (d) => {
      err += d;
      if (/Encoding/.test(err)) {
        child.stdout.destroy();
        child.stderr.destroy();
      }
    });
    child.on("exit", (code, signal) => resolve({ code, signal, err }));
  });
  assert.equal(r.code, 0, `exit ${r.code} ${r.signal}: ${r.err}`);
  assert.deepEqual(files(folder), ["CAPTIONS.md", "captioned.mp4", "captions.ass", "captions.json", "captions.srt", "captions.vtt", "safe-zones.png", "sheet.png", "words.json"]);
  assert.deepEqual(profiles(), []);
  // An error nothing catches, thrown while Chrome draws and while ffmpeg encodes.
  const hook = h.write("throw-hook.js", 'const cp = require("node:child_process");\nconst spawn = cp.spawn;\ncp.spawn = function (file, args, ...rest) {\n  const child = spawn.call(this, file, args, ...rest);\n  if (Array.isArray(args) && args.includes(process.env.THROW_AT)) setTimeout(() => { throw new Error(`thrown while ${process.env.THROW_AT} ran`); }, 300);\n  return child;\n};\n');
  for (const [at, name] of [["--remote-debugging-pipe", "draw"], ["-filter_complex", "encode"]]) {
    const where = out(`thrown-${name}`);
    const t = spawnSync(process.execPath, ["--require", hook, h.CLI, video, "--words", words, "--out", where], { env: { ...env, THROW_AT: at }, encoding: "utf8", timeout: 300_000 });
    assert.notEqual(t.status, 0, name);
    assert.match(t.stderr, new RegExp(`thrown while ${at} ran`), name);
    await new Promise((resolve) => setTimeout(resolve, 500));
    const left = [...holding(where), ...holding(tmp)];
    for (const pid of left) process.kill(pid, "SIGKILL");
    assert.deepEqual(left, [], `${name}: a program of the run is still going`);
    assert.equal(fs.existsSync(where), false, `${name}: the folder the run made is still there: ${fs.existsSync(where) ? fs.readdirSync(where).join(", ") : ""}`);
    assert.deepEqual(profiles(), [], `${name}: a Chrome profile was left`);
  }
});

// Every process that holds a Chrome profile under `tmp`, as Chrome's
// helpers do and its crash handlers, whose database is in the profile,
// with its parent and process group, and whether it is a helper, which
// names its --type. Chrome writes its command line over as one line, so
// it is searched as text.
function chromesUnder(tmp) {
  const found = [];
  for (const name of fs.readdirSync("/proc")) {
    if (!/^\d+$/.test(name)) continue;
    try {
      const command = fs.readFileSync(`/proc/${name}/cmdline`, "utf8").replace(/\0/g, " ");
      if (!command.includes(`--user-data-dir=${tmp}`) && !command.includes(`--database=${tmp}`)) continue;
      const stat = fs.readFileSync(`/proc/${name}/stat`, "utf8");
      const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      found.push({ pid: Number(name), parent: Number(fields[1]), group: Number(fields[2]), helper: / --type=/.test(command) });
    } catch {
      // Gone while it was read.
    }
  }
  return found;
}

test("Chrome runs in the kit's process group, so a supervisor that keeps that group, as makersmcp's sweep does, keeps its Chrome", { skip: (skip || (process.platform !== "linux" && "needs Linux's /proc")) }, async () => {
  const tmp = path.join(h.dir, "group-tmp");
  fs.mkdirSync(tmp, { recursive: true });
  const video = blackVideo("black-group.mp4", { width: 360, height: 640, seconds: 6 });
  const words = h.write("group.json", { words: h.evenWords(Array.from({ length: 40 }, (_, i) => `w${i}`).join(" "), { start: 0.1, each: 0.1, gap: 0.03 }) });
  // The kit leads a session and process group of its own, as under
  // makersmcp's supervisor. Every process of its Chrome outside that group
  // is killed while it runs, as run-kit sweep does when another job ends:
  // the browser, the kit's own child, and each helper it starts, which
  // names its --type. Its crash handlers start sessions of their own and
  // end once Chrome is gone, and a process it has forked and not yet
  // started its program in still shows the browser's command line.
  const r = await new Promise((resolve) => {
    const child = require("node:child_process").spawn(process.execPath, [h.CLI, video, "--words", words, "--out", out("group")], { env: { ...process.env, TMPDIR: tmp }, detached: true, stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    child.stderr.on("data", (d) => (err += d));
    const seen = new Set();
    let swept = 0;
    const timer = setInterval(() => {
      for (const p of chromesUnder(tmp)) {
        seen.add(p.pid);
        if (p.group === child.pid || !(p.parent === child.pid || p.helper)) continue;
        try {
          process.kill(p.pid, "SIGKILL");
          swept++;
        } catch {
          // Gone already.
        }
      }
    }, 25);
    child.on("exit", (code) => {
      clearInterval(timer);
      resolve({ code, err, seen, swept });
    });
  });
  assert.equal(r.swept, 0, `${r.swept} processes of Chrome were outside the kit's process group: ${r.err}`);
  assert.equal(r.code, 0, r.err);
  assert.ok(r.seen.size > 1, "Chrome and its helpers were seen");
  assert.deepEqual(chromesUnder(tmp), [], "a process of Chrome is left");
  assert.deepEqual(fs.readdirSync(tmp).filter((n) => n.startsWith("easycaptionkit-chrome-")), []);
});

test("a Chrome profile a run killed outright left in the temporary folder goes as the next Chrome starts, once no process names it and it has not changed for a day", { skip: process.platform === "win32" && "needs POSIX command lines" }, async () => {
  const { clearOldProfiles } = require("../skills/easycaptionkit/scripts/lib/chrome");
  const { spawn } = require("node:child_process");
  const tmp = out("old-profiles");
  fs.mkdirSync(tmp, { recursive: true, mode: 0o755 });
  const profile = (name, days) => {
    const dir = path.join(tmp, name);
    fs.mkdirSync(path.join(dir, "Default"), { recursive: true });
    fs.writeFileSync(path.join(dir, "Local State"), "{}");
    const then = new Date(Date.now() - days * 24 * 3600 * 1000);
    fs.utimesSync(dir, then, then);
    return dir;
  };
  const stale = profile("easycaptionkit-chrome-Old001", 2);
  const fresh = profile("easycaptionkit-chrome-New001", 0.5);
  const busy = profile("easycaptionkit-chrome-Use001", 2);
  const other = profile("easycaptionkit-chrome-of-another-name", 2);
  // A Chrome still going names its profile on its command line: node takes what follows -- as the script's.
  const holder = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)", "--", `--user-data-dir=${busy}`], { stdio: "ignore" });
  try {
    // Once its command line shows, as Linux's /proc has it; elsewhere a moment.
    const named = () => {
      try {
        return fs.readFileSync(`/proc/${holder.pid}/cmdline`, "latin1").includes(path.basename(busy));
      } catch {
        return null;
      }
    };
    for (let waited = 0; waited < 10_000 && named() === false; waited += 50) await new Promise((resolve) => setTimeout(resolve, 50));
    if (process.platform === "linux") assert.equal(named(), true, "the process that names the profile is not going");
    else await new Promise((resolve) => setTimeout(resolve, 1000));
    clearOldProfiles(tmp);
    assert.equal(fs.existsSync(stale), false);
    for (const kept of [fresh, busy, other]) assert.ok(fs.existsSync(kept), kept);
  } finally {
    holder.kill("SIGKILL");
  }
});

test("closing Chrome, or stopping the run, ends every process that holds its profile, and the profile goes", { skip: (skip || (process.platform !== "linux" && "needs Linux's /proc")) }, async () => {
  const { launch } = require("../skills/easycaptionkit/scripts/lib/chrome");
  const { stopAll } = require("../skills/easycaptionkit/scripts/lib/running");
  const tmp = path.join(h.dir, "close-tmp");
  fs.mkdirSync(tmp, { recursive: true, mode: 0o755 });
  const before = process.env.TMPDIR;
  process.env.TMPDIR = tmp;
  // Chrome started through a script that writes down the environment it is given.
  const named = process.env.CHROME_PATH;
  const told = path.join(h.dir, "chrome-environment.txt");
  const wrapper = path.join(h.dir, "environment-chrome", "chrome");
  fs.mkdirSync(path.dirname(wrapper), { recursive: true });
  fs.writeFileSync(wrapper, `#!/bin/sh\nenv > ${h.sq(told)}\nexec ${h.sq(findChrome())} "$@"\n`, { mode: 0o755 });
  process.env.CHROME_PATH = wrapper;
  try {
    const browser = await launch({ width: 320, height: 240 });
    await (await browser.page()).call("Page.navigate", { url: "about:blank" });
    assert.ok(chromesUnder(tmp).length > 1, "Chrome started helpers");
    // Chrome keeps its crash reports where its config would be, not in the profile it is given:
    // that place is in the profile too, so a dump goes with it, and the user's own Chrome keeps none of the kit's.
    const kit = chromesUnder(tmp).find((p) => p.parent === process.pid);
    // Chrome writes its command line again as one line, its arguments joined by spaces, so the profile is the folder of
    // the test's own temporary folder that follows --user-data-dir=, whose name holds no space, whatever that folder's
    // path holds.
    const command = fs.readFileSync(`/proc/${kit.pid}/cmdline`, "utf8").replace(/\0/g, " ");
    const given = `--user-data-dir=${tmp}${path.sep}`;
    assert.ok(command.includes(given), command);
    const profile = path.join(tmp, command.slice(command.indexOf(given) + given.length).split(/[\s/]/)[0]);
    // The rest of the environment is the user's, and goes into no log.
    assert.deepEqual(fs.readFileSync(told, "utf8").split("\n").filter((line) => line.startsWith("CHROME_CONFIG_HOME=")), [`CHROME_CONFIG_HOME=${path.join(profile, "config")}`]);
    // The handlers of every Chrome on the machine are looked through, those of the other test files too, and one can be
    // gone before its command line is read again.
    const commandOf = (pid) => {
      try {
        return fs.readFileSync(`/proc/${pid}/cmdline`, "utf8").replace(/\0/g, " ");
      } catch {
        return "";
      }
    };
    const handlers = holding("--database=").map(commandOf).filter((command) => command.includes(path.basename(profile)));
    for (const command of handlers) assert.ok(command.includes(`--database=${path.join(profile, "config")}${path.sep}`), command);
    await browser.close();
    assert.deepEqual(chromesUnder(tmp), []);
    assert.equal(fs.existsSync(profile), false);
    if (named === undefined) delete process.env.CHROME_PATH;
    else process.env.CHROME_PATH = named;
    await launch({ width: 320, height: 240 });
    assert.ok(chromesUnder(tmp).length > 1);
  } finally {
    stopAll();
    // An unset TMPDIR stays unset: one set to undefined is the folder "undefined".
    if (before === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = before;
    if (named === undefined) delete process.env.CHROME_PATH;
    else process.env.CHROME_PATH = named;
  }
  assert.deepEqual(chromesUnder(tmp), []);
  assert.deepEqual(fs.readdirSync(tmp).filter((n) => n.startsWith("easycaptionkit-chrome-")), []);
});

// Chrome hides each piece of memory it shares in its temporary folder for a moment (.com.google.Chrome.XXXXXX), and one
// killed right then left it there, on GitHub's Ubuntu 24.04, once in six runs of another kit. All it makes is in its
// profile now, which goes with it.
test("Chrome makes nothing in the temporary folder but its profile, and one that is killed leaves nothing there", { skip: (skip || (process.platform !== "linux" && "needs Linux's /proc")) }, async () => {
  const { launch } = require("../skills/easycaptionkit/scripts/lib/chrome");
  const tmp = path.join(h.dir, "k");
  fs.mkdirSync(tmp, { mode: 0o700 });
  const before = process.env.TMPDIR;
  process.env.TMPDIR = tmp;
  try {
    const browser = await launch({ width: 320, height: 240 });
    try {
      await (await browser.page()).call("Page.navigate", { url: "about:blank" });
      assert.deepEqual(fs.readdirSync(tmp).map((name) => name.replace(/\w{6}$/, "")), ["easycaptionkit-chrome-"]);
      process.kill(chromesUnder(tmp).find((p) => p.parent === process.pid).pid, "SIGKILL");
      await assert.rejects(browser.lost, /^Error: Chrome was stopped by SIGKILL/);
    } finally {
      await browser.close();
    }
  } finally {
    if (before === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = before;
  }
  assert.deepEqual(chromesUnder(tmp), []);
  assert.deepEqual(fs.readdirSync(tmp), []);
});

// CHROME_PATH can name a script that starts Chrome and leaves another program running, which then holds the other ends
// of Chrome's pipes. A run waited for that program each time: as Chrome was asked its version, and after its files were
// in place and its summary printed, before its process ended.
test("a run asks Chrome its version, draws and exits, or says why Chrome did not start and exits, though a program that Chrome's wrapper left running holds its pipes", { skip: skip || (process.platform === "win32" && "the wrapper is a shell script"), timeout: 400_000 }, async () => {
  const folder = path.join(h.dir, "leftover");
  fs.mkdirSync(folder);
  const pids = path.join(folder, "pids");
  const clip = h.video({ width: 360, height: 640, seconds: 1 });
  const words = h.write("leftover.json", { words: h.evenWords("left") });
  const wrapper = (name, then) => {
    const file = path.join(folder, name);
    fs.writeFileSync(file, `#!/bin/sh\nsleep 600 &\necho $! >> ${h.sq(pids)}\n${then}\n`, { mode: 0o755 });
    return file;
  };
  const chrome = `exec ${h.sq(findChrome())} "$@"`;
  // The run's end, or `held` where its JSON was out and its process still there 20 s later.
  const run = (name, file) =>
    new Promise((resolve) => {
      const child = require("node:child_process").spawn(process.execPath, [h.CLI, clip, "--words", words, "--out", path.join(folder, name), "--json"], { env: { ...process.env, CHROME_PATH: file } });
      let stdout = "";
      let stderr = "";
      let timer = null;
      child.stdout.on("data", (d) => {
        stdout += d;
        if (timer || !/\n\}\n$/.test(stdout)) return;
        timer = setTimeout(() => {
          resolve({ stdout, stderr, held: true });
          child.kill("SIGKILL");
        }, 20_000);
      });
      child.stderr.on("data", (d) => (stderr += d));
      child.on("close", (status) => {
        clearTimeout(timer);
        resolve({ status, stdout, stderr });
      });
    });
  try {
    const drawn = await run("drawn", wrapper("chrome", chrome));
    assert.equal(drawn.held, undefined, `the run printed its JSON and had not exited 20 s later\n${drawn.stderr}`);
    assert.equal(drawn.status, 0, drawn.stderr);
    assert.ok(fs.existsSync(path.join(folder, "drawn", "captioned.mp4")));
    // One that answers its version and stops before it draws, with what it said.
    const stopped = await run("stopped", wrapper("chrome-stops", `[ "$1" = --version ] && ${chrome}\necho "no display to draw on" >&2\nexit 3`));
    assert.equal(stopped.held, undefined, `the run said why it failed and had not exited 20 s later\n${stopped.stderr}`);
    assert.equal(stopped.status, 1, stopped.stderr);
    assert.match(stopped.stderr, /Chrome stopped \(exit 3\): no display to draw on/);
    // The programs left behind are the wrapper's own, and still there: none was waited for.
    const left = fs.readFileSync(pids, "utf8").split("\n").filter(Boolean).map(Number);
    assert.ok(left.length >= 4, `${left.length} left`);
    for (const pid of left) assert.doesNotThrow(() => process.kill(pid, 0), `${pid} ended`);
  } finally {
    for (const pid of fs.existsSync(pids) ? fs.readFileSync(pids, "utf8").split("\n").filter(Boolean) : []) {
      try {
        process.kill(Number(pid), "SIGKILL");
      } catch {
        // Ended already.
      }
    }
  }
});

// What such a program says as Chrome stops is waited for half a second. The run is kept busy here from just after the
// script's end until that is over, in an immediate, as the timers that fell due come before the pipes then.
test("why Chrome stopped is told by what came in while the run was busy as its wait for Chrome's last words ended", { skip: process.platform === "win32" && "the stand-in is a shell script" }, () => {
  const folder = path.join(h.dir, "last-words");
  fs.mkdirSync(folder);
  const [chrome, pid, gone, begun, told] = ["chrome", "pid", "gone", "begun", "told"].map((name) => path.join(folder, name));
  fs.writeFileSync(chrome, `#!/bin/sh
[ "$1" = --version ] && { echo "Google Chrome 999.0.0.0"; exit 0; }
{ while [ ! -e ${h.sq(begun)} ]; do sleep 0.05; done; echo "no display to draw on" >&2; : > ${h.sq(told)}; exec sleep 600; } &
echo $! > ${h.sq(pid)}
: > ${h.sq(gone)}
exit 3
`, { mode: 0o755 });
  const script = `const fs = require("node:fs");
const nap = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
require(${JSON.stringify(path.resolve(__dirname, "../skills/easycaptionkit/scripts/lib/chrome.js"))}).launch({ width: 320, height: 240 }).then(() => console.log("started"), (err) => console.log(err.message));
const look = setInterval(() => {
  if (!fs.existsSync(${JSON.stringify(gone)})) return;
  clearInterval(look);
  setTimeout(() => setImmediate(() => {
    fs.writeFileSync(${JSON.stringify(begun)}, "");
    for (const since = Date.now(); !fs.existsSync(${JSON.stringify(told)}) && Date.now() - since < 30_000; ) nap(20);
    nap(700);
  }), 200);
}, 10);`;
  try {
    const r = spawnSync(process.execPath, ["-e", script], { encoding: "utf8", timeout: 60_000, env: { ...process.env, CHROME_PATH: chrome } });
    assert.equal(r.stdout, "Chrome stopped (exit 3): no display to draw on\n", r.stderr);
  } finally {
    try {
      process.kill(Number(fs.readFileSync(pid, "utf8")), "SIGKILL");
    } catch {
      // It was not started, or has ended.
    }
  }
});

test("a run stopped while the same Ctrl-C ends its ffmpeg first says it was stopped, as JSON on stdout too with --json, and ends by the signal", { skip: (!h.hasFfmpeg && "needs ffmpeg") || (process.platform === "win32" && "needs a shell script for ffmpeg") }, async function () {
  if (!/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  const video = blackVideo("black-group-int.mp4", { width: 360, height: 640, seconds: 2 });
  const words = h.write("group-int.json", { words: h.evenWords("stopped by the same key", { start: 0.2 }) });
  const real = spawnSync("sh", ["-c", "command -v ffmpeg"], { encoding: "utf8" }).stdout.trim();
  const fake = path.join(h.dir, "group-int-bin", "ffmpeg");
  fs.mkdirSync(path.dirname(fake), { recursive: true });
  // The encode stops the whole process group, as Ctrl-C in a terminal does, and goes at once.
  fs.writeFileSync(fake, `#!/bin/sh\nfor a in "$@"; do\n  if [ "$a" = "-filter_complex" ]; then kill -INT 0; exit 1; fi\ndone\nexec ${h.sq(real)} "$@"\n`, { mode: 0o755 });
  for (const json of [false, true]) {
    const folder = out(`stopped-group${json ? "-json" : ""}`);
    const r = await new Promise((resolve) => {
      const child = require("node:child_process").spawn(process.execPath, [h.CLI, video, "--words", words, "--libass", "--out", folder, ...(json ? ["--json"] : [])], { env: { ...process.env, FFMPEG_PATH: fake }, detached: true, stdio: ["ignore", "pipe", "pipe"] });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (d) => (stdout += d));
      child.stderr.on("data", (d) => (stderr += d));
      child.on("close", (code, signal) => resolve({ code, signal, stdout, stderr }));
    });
    assert.equal(r.signal, "SIGINT", `exit ${r.code}: ${r.stderr}`);
    assert.equal(r.stderr.trim().split("\n").pop(), `easycaptionkit: stopped, so ${folder} is as it was`);
    assert.doesNotMatch(r.stderr, /could not write/);
    if (json) assert.deepEqual(JSON.parse(r.stdout), { ok: false, error: `stopped, so ${folder} is as it was` });
    assert.equal(fs.existsSync(folder), false);
  }
});

test("a run that fails while ffmpeg takes the sheet's frames ends the others before it goes", { skip: (skip || (process.platform === "win32" && "needs a shell script for ffmpeg")) }, () => {
  const video = blackVideo("black-pool.mp4", { width: 360, height: 640, seconds: 6 });
  const words = h.write("pool.json", { words: Array.from({ length: 10 }, (_, i) => ({ word: `w${i}.`, start: 0.1 + i * 0.5, end: 0.4 + i * 0.5 })) });
  const real = spawnSync("sh", ["-c", "command -v ffmpeg"], { encoding: "utf8" }).stdout.trim();
  const fake = path.join(h.dir, "pool-bin", "ffmpeg");
  const pids = path.join(h.dir, "pool-bin", "pids");
  fs.mkdirSync(path.dirname(fake), { recursive: true });
  // The second frame fails at once; the others wait 4 s first.
  fs.writeFileSync(fake, `#!/bin/sh\nfor a in "$@"; do last="$a"; done\ncase "$last" in\n  *sheet-002.png) echo "no frame, as a test" >&2; exit 1 ;;\n  *sheet-0*.png) echo $$ >> ${h.sq(pids)}; sleep 4 ;;\nesac\nexec ${h.sq(real)} "$@"\n`, { mode: 0o755 });
  const r = h.run([video, "--words", words, "--lines", "1", "--max-chars", "8", "--out", out("pool")], { env: { ...process.env, FFMPEG_PATH: fake } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /no frame, as a test/);
  const started = fs.readFileSync(pids, "utf8").trim().split("\n").map(Number);
  assert.ok(started.length > 0, "frames were being taken");
  // A process the kit killed still answers until the system reaps it, which
  // a busy machine can take a moment to do: one that has exited and waits
  // to be reaped (state Z) is gone, and the others get two seconds.
  const going = (pid) => {
    try {
      process.kill(pid, 0);
    } catch {
      return false;
    }
    try {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
      return stat.slice(stat.lastIndexOf(")") + 2, stat.lastIndexOf(")") + 3) !== "Z";
    } catch {
      return process.platform !== "linux";
    }
  };
  let alive = started.filter(going);
  for (const until = Date.now() + 2000; alive.length && Date.now() < until; alive = alive.filter(going)) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
  assert.deepEqual(alive, [], "an ffmpeg is still taking a frame");
  assert.equal(fs.existsSync(out("pool")), false);
});
