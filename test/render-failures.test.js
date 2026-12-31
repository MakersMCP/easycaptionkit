"use strict";

// What a run says and leaves when ffmpeg or Chrome fails, stalls, is
// stopped or is not there, when its process ends early, and when a file
// comes into its folder while it goes; and --libass, which draws the
// captions and the pictures without Chrome.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { spawnSync } = require("node:child_process");
const { findChrome } = require("../skills/easycaptionkit/scripts/lib/chrome");
const h = require("./helpers");
const { out, files, caption, blackVideo } = require("./render-helpers");

// Chrome found the way the kit finds it.
const skip = (!h.hasFfmpeg && "needs ffmpeg") || (!findChrome() && "needs Chrome");

test("why ffmpeg 6.1 failed: the line that names the option a filter refused, not Error initializing a simple filtergraph, which it prints after that line", () => {
  const { whyFailed } = require("../skills/easycaptionkit/scripts/lib/ffmpeg");
  // What ffmpeg 6.1, Ubuntu 24.04's and ubuntu-latest's, printed when the
  // loudness meter in musicfit's -af refused a framelog value, copied from
  // musicfit's tests.
  const said = fs.readFileSync(path.join(h.FIXTURES, "stderr", "framelog-6.1.txt"), "utf8");
  assert.match(said, /\] Error initializing a simple filtergraph\n/);
  assert.equal(whyFailed({ code: 234, signal: null, stderr: said }), "Error applying option 'framelog' to filter 'ebur128': Invalid argument");
});

test("why ffmpeg refused its arguments: the option it does not know, not the line after it that says it could not split them, on 4.4, 8.0 and 9.0", () => {
  const { whyFailed } = require("../skills/easycaptionkit/scripts/lib/ffmpeg");
  // What each printed at -loglevel error: Ubuntu 22.04's 4.4.2 of -fps_mode, which came in 5.1, this machine's 8.0.1 of
  // an option no ffmpeg has, and the hosted worker's 9.0.2 of -vsync, which 9.0 took out. 4.4.2 exits with 1, the
  // others with 8.
  for (const [version, option, code] of [["4.4", "fps_mode:v", 1], ["8.0", "no_such_option", 8], ["9.0", "vsync", 8]]) {
    const said = fs.readFileSync(path.join(h.FIXTURES, "stderr", `unrecognized-option-${version}.txt`), "utf8");
    assert.match(said, /\nError splitting the argument list: Option not found\n$/, version);
    assert.equal(whyFailed({ code, signal: null, stderr: said }), `Unrecognized option '${option}'.`, version);
  }
});

test("which font files libass could not use, in what 4.4, 8.0 and 9.0 printed: each by the words after the name of the filter, once however often it says so, one it could not open or whose names it could not read, and the WOFF2 file only on the static 9.0.2", () => {
  const { unopenedOf } = require("../skills/easycaptionkit/scripts/lib/ffmpeg");
  // libass asked as a run asks it at -loglevel warning, of a fonts folder with Inter's WOFF2, a file that starts as
  // WOFF2 and is no font, and Inter as a TrueType file with no names: Ubuntu 22.04's 4.4.2 starts the filter once, this
  // machine's 8.0.1 and the hosted worker's 9.0.2 twice, and 9.0.2 opens neither WOFF2 file.
  const names = ["inter-latin-400.woff2", "broken.woff2", "noname.ttf"];
  const opening = (name) => ({ name, line: `Error opening memory font '${name}'` });
  const metadata = (name) => ({ name, line: `Error getting metadata for embedded font '${name}'` });
  for (const [version, unopened] of [
    ["4.4", [opening("broken.woff2"), metadata("noname.ttf")]],
    ["8.0", [opening("broken.woff2"), metadata("noname.ttf")]],
    ["9.0", [opening("inter-latin-400.woff2"), opening("broken.woff2"), metadata("noname.ttf")]],
  ]) {
    const said = fs.readFileSync(path.join(h.FIXTURES, "stderr", `libass-fonts-${version}.txt`), "utf8");
    assert.match(said, /^\[Parsed_ass_0 @ 0x[0-9a-f]+\] Error opening memory font 'broken\.woff2'$/m, version);
    assert.match(said, /^\[Parsed_ass_0 @ 0x[0-9a-f]+\] Error getting metadata for embedded font 'noname\.ttf'$/m, version);
    assert.deepEqual(unopenedOf(said, names), unopened, version);
  }
  // A file the run did not give libass, and a line that only starts as libass's, are none it could not use.
  assert.deepEqual(unopenedOf("[Parsed_ass_0 @ 0x1] Error opening memory font 'other.woff2'\n[Parsed_ass_0 @ 0x1] Error opening memory font 'broken.woff2' twice\n[Parsed_ass_0 @ 0x1] Error getting metadata for embedded font 'noname.ttf' again\n", names), []);
});

test("what ffmpeg says is read from its own lines, which its colors tell, without the colors: a line break in a file's name or words starts none, where one had a picture that was made refused and a font called one libass cannot use", { skip: process.platform === "win32" && "needs a shell script for ffmpeg" }, async () => {
  const { run, runToFile, libassUnopened, whyFailed } = require("../skills/easycaptionkit/scripts/lib/ffmpeg");
  const folder = out("own-lines");
  fs.mkdirSync(path.join(folder, "fonts"), { recursive: true });
  // A program in ffmpeg's place that prints `said`.
  const program = path.join(folder, "ffmpeg");
  const says = (said, code = 0) => {
    fs.writeFileSync(path.join(folder, "said"), said);
    fs.writeFileSync(program, `#!/bin/sh\ncat ${h.sq(path.join(folder, "said"))} >&2\nexit ${code}\n`, { mode: 0o755 });
  };
  // As ffmpeg 8.0.1 prints an error of its own, and what libass says in its filter, in a terminal of 16 colors.
  const error = (text) => `\x1b[1;31m${text}\n\x1b[0m`;
  const filter = (text) => `\x1b[1;32m[Parsed_ass_0 @ 0x5a330611c540] \x1b[0m\x1b[0;33m${text}\x1b[0m\x1b[0;33m\n\x1b[0m`;
  const there = "File './x.png' already exists. Exiting.";
  for (const [said, code] of [[error(there), 1], [`${there}\n`, 1], [error(`Bad title a\n${there}\nb`), 0], [error(`Bad title a\r${there}\rb`), 0], [error(`Bad title a\u2028${there}\u2028b`), 0]]) {
    says(said);
    assert.equal((await runToFile(program, ["x.png"], { cwd: folder })).code, code, JSON.stringify(said));
  }
  const line = "Error opening memory font 'inter.woff2'";
  for (const [said, unopened] of [[filter(line), [{ name: "inter.woff2", line }]], [filter(`Bad title a\n${line}\nb`), []]]) {
    says(said);
    assert.deepEqual(await libassUnopened({ ffmpeg: program }, folder, path.join(folder, "fonts"), ["inter.woff2"]), unopened, JSON.stringify(said));
  }
  // Why it failed: in a line of its own, with a file's name on one, and else in one of a library's.
  for (const [said, why] of [
    [error("Bad title a\nand no such file is b"), "Bad title a"],
    [error("/takes/a\nb?.mp4: Invalid data found when processing input"), "/takes/a?b?.mp4: Invalid data found when processing input"],
    [`a library: cannot open its display\n${error("Conversion failed!")}`, "a library: cannot open its display"],
  ]) {
    says(said, 1);
    assert.equal(whyFailed(await run(program, ["-i", "/takes/a\nb\x07.mp4"])), why, JSON.stringify(said));
  }
  if (!h.hasFfmpeg) return;
  // The real one, whatever the environment asks for.
  const was = Object.fromEntries(["NO_COLOR", "AV_LOG_FORCE_NOCOLOR", "AV_LOG_FORCE_256COLOR"].map((name) => [name, process.env[name]]));
  try {
    for (const name of Object.keys(was)) process.env[name] = "1";
    const said = async (...args) => (await run("ffprobe", ["-v", "error", ...args])).own;
    assert.equal(await said("-f", "mov", "-i", path.join(folder, "none\nmoov atom not found\n.mp4")), `${path.join(folder, "none?moov atom not found?.mp4")}: No such file or directory`);
    const unknown = await said("-f", "none\nmoov atom not found", "-i", "x.mp4");
    assert.match(unknown, /^Unknown input format/m);
    assert.doesNotMatch(unknown, /^moov/m);
  } finally {
    for (const [name, value] of Object.entries(was)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test("an ffmpeg that cannot be started when libass is to be asked which font files it opens stops the run there with what the system said, where the run went on as if libass had opened them all, and the file it was to read goes", async () => {
  const { libassUnopened } = require("../skills/easycaptionkit/scripts/lib/ffmpeg");
  const work = out("unopened-unstarted");
  fs.mkdirSync(path.join(work, "fonts"), { recursive: true });
  fs.copyFileSync(path.join(h.FIXTURES, "inter-latin-400.woff2"), path.join(work, "fonts", "inter-latin-400.woff2"));
  // An ffmpeg taken away after the run checked it.
  const gone = path.join(work, "gone", "ffmpeg");
  await assert.rejects(libassUnopened({ ffmpeg: gone }, work, path.join(work, "fonts"), ["inter-latin-400.woff2"]), { message: `easycaptionkit could not start ffmpeg, ${gone}, again: no such file or directory. Check that it is still there and may be run, and run easycaptionkit again.` });
  assert.deepEqual(fs.readdirSync(work), ["fonts"]);
});

test("why ffmpeg failed: the line that names the filter or option, not the closing lines after it, and the signal that stopped it, as SIGKILL when memory runs out, or the SIGTERM it took itself and ended with 255 for", { skip: (!h.hasFfmpeg && "needs ffmpeg") || (process.platform === "win32" && "needs a shell script for ffmpeg") }, function () {
  const { whyFailed } = require("../skills/easycaptionkit/scripts/lib/ffmpeg");
  // ffmpeg 8 and 4.4 on a color tag setparams does not take.
  const eight = "[Parsed_setparams_1 @ 0x6357] [Eval @ 0x7ffe] Undefined constant or missing '(' in 'reserved'\n[Parsed_setparams_1 @ 0x6357] Unable to parse option value \"reserved\"\n[fc#0 @ 0x6357] Error applying option 'color_primaries' to filter 'setparams': Invalid argument\nError : Invalid argument\n";
  assert.equal(whyFailed({ code: 234, signal: null, stderr: eight }), "Error applying option 'color_primaries' to filter 'setparams': Invalid argument");
  const four = "[setparams @ 0x560d] Unable to parse option value \"reserved\"\n[setparams @ 0x560d] Error setting option color_primaries to value reserved.\n[Parsed_setparams_1 @ 0x560d] Error applying options to the filter.\n[AVFilterGraph @ 0x560d] Error initializing filter 'setparams' with args 'color_primaries=reserved:range=tv'\nError initializing complex filters.\nInvalid argument\n";
  assert.equal(whyFailed({ code: 1, signal: null, stderr: four }), "Error initializing filter 'setparams' with args 'color_primaries=reserved:range=tv'");
  assert.equal(whyFailed({ code: 254, signal: null, stderr: "[out#0/mp4 @ 0x64df] Error opening output /proc/x.mp4: No such file or directory\nError opening output file /proc/x.mp4.\nError opening output files: No such file or directory\n" }), "Error opening output /proc/x.mp4: No such file or directory");
  // ffmpeg 8 on a frame its filters do not take, which ends with its encoder never opened.
  const refused = "[graph -1 input from stream 0:0 @ 0x7c53] Invalid color space\n[vf#0:0 @ 0x593c] Error reinitializing filters!\n[vf#0:0 @ 0x593c] Task finished with error code: -22 (Invalid argument)\n[vf#0:0 @ 0x593c] Terminating thread with return code -22 (Invalid argument)\n[vost#0:0/libx264 @ 0x5939] [enc:libx264 @ 0x593a] Could not open encoder before EOF\n[vost#0:0/libx264 @ 0x5939] Task finished with error code: -22 (Invalid argument)\n[vost#0:0/libx264 @ 0x5939] Terminating thread with return code -22 (Invalid argument)\n[out#0/mp4 @ 0x593b] Nothing was written into output file, because at least one of its streams received no packets.\n";
  assert.equal(whyFailed({ code: 234, signal: null, stderr: refused }), "Invalid color space");
  assert.equal(whyFailed({ code: 1, signal: null, stderr: "Invalid argument\n" }), "Invalid argument");
  assert.equal(whyFailed({ code: 1, signal: null, stderr: "" }), "it ended with code 1 and said nothing");
  // Killed, as the system kills a program when memory runs out, it says nothing. A call that reads no video, as the one
  // that asks libass about the font files, gets no advice of a smaller video.
  assert.equal(whyFailed({ code: null, signal: "SIGKILL", stderr: "" }), "it was stopped by SIGKILL, as the system stops a program when memory runs out. Run again with fewer jobs at once, or with a smaller video");
  assert.equal(whyFailed({ code: null, signal: "SIGKILL", stderr: "" }, "it", { video: false }), "it was stopped by SIGKILL, as the system stops a program when memory runs out. Run again with fewer jobs at once");
  assert.equal(whyFailed({ code: null, signal: "SIGSEGV", stderr: "" }, "ffprobe"), "ffprobe crashed (SIGSEGV)");
  // ffmpeg takes SIGTERM and SIGINT itself, and ends with 255, saying so only at a level -loglevel error leaves out.
  assert.equal(whyFailed({ code: 255, signal: null, stderr: "" }), "it ended with code 255, as ffmpeg does when a signal such as SIGTERM or SIGINT stops it");
  assert.equal(whyFailed({ code: 255, signal: null, stderr: "[out#0/mp4 @ 0x5] Error opening output x.mp4: Operation not permitted\n" }), "Error opening output x.mp4: Operation not permitted");
  if (!/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  const real = spawnSync("sh", ["-c", "command -v ffmpeg"], { encoding: "utf8" }).stdout.trim();
  const fake = path.join(h.dir, "killed-bin", "ffmpeg");
  fs.mkdirSync(path.dirname(fake), { recursive: true });
  fs.writeFileSync(fake, `#!/bin/sh\ncase " $* " in\n  *" -progress "*) kill -KILL $$ ;;\nesac\nexec ${h.sq(real)} "$@"\n`, { mode: 0o755 });
  const words = h.write("killed-words.json", { words: h.evenWords("the encode is stopped", { start: 0.2 }) });
  const r = h.run([h.video({ width: 360, height: 640, seconds: 2 }), "--words", words, "--libass", "--out", out("killed-encode")], { env: { ...process.env, CHROME_PATH: "/nonexistent/chrome", FFMPEG_PATH: fake } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /\neasycaptionkit: ffmpeg could not write captioned\.mp4: it was stopped by SIGKILL, as the system stops a program when memory runs out\. Run again with fewer jobs at once, or with a smaller video\n$/);
  assert.equal(fs.existsSync(out("killed-encode")), false);
  // The real ffmpeg sent SIGTERM alone a second into an encode it reads at the video's own pace, as a task manager or pkill sends it.
  const termed = path.join(h.dir, "termed-bin", "ffmpeg");
  fs.mkdirSync(path.dirname(termed), { recursive: true });
  fs.writeFileSync(termed, `#!/bin/sh\ncase " $* " in\n  *" -progress "*) ${h.sq(real)} -re "$@" & p=$!; sleep 1; kill -TERM $p; wait $p; exit $? ;;\nesac\nexec ${h.sq(real)} "$@"\n`, { mode: 0o755 });
  const t = h.run([h.video({ width: 360, height: 640, seconds: 2 }), "--words", words, "--libass", "--out", out("termed-encode")], { env: { ...process.env, CHROME_PATH: "/nonexistent/chrome", FFMPEG_PATH: termed } });
  assert.equal(t.status, 1);
  assert.match(t.stderr, /\neasycaptionkit: ffmpeg could not write captioned\.mp4: it ended with code 255, as ffmpeg does when a signal such as SIGTERM or SIGINT stops it\n$/);
  assert.equal(fs.existsSync(out("termed-encode")), false);
});

test("the encode is let go on while it prints nothing and writes its file, as +faststart writes a whole MP4 again after the last frame, and stopped when it neither prints nor writes", { skip: process.platform === "win32" && "needs a shell script for ffmpeg" }, async () => {
  const { burn } = require("../skills/easycaptionkit/scripts/lib/ffmpeg");
  const caps = { encoder: { name: "libx264", args: ["-c:v", "libx264"] }, colorNames: {}, setparams: true, noTurn: [], fpsMode: true, aac: true, libass: true, overlay: true };
  const video = { file: out("quiet-in.mp4"), format: "mov", skip: 0, index: 0, color: { range: "tv", space: "", transfer: "", primaries: "" }, hdr: false, sar: 1, width: 360, height: 640, out: { width: 360, height: 640 }, audio: [], timeBase: "1:15360", duration: 2 };
  // In ffmpeg's place: progress to the end, then silence of more than twice
  // the 3 s the encode is given here, writing or not. With 600 ms given, a
  // machine under load took longer to start one `sleep 0.1`, and the encode
  // that writes was stopped (2 of 5 runs at a load of 94 on 24 cores). The
  // two progress lines come 1 s apart, as two that are read as one are one
  // step of the progress (1 of 6 runs with 0.1 s between them).
  const fake = (name, write) => {
    const file = path.join(h.dir, "quiet-bin", name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `#!/bin/sh\nfor a in "$@"; do out="$a"; done\nprintf 'out_time_us=1000000\\nprogress=continue\\n'\nsleep 1\nprintf 'out_time_us=2000000\\nprogress=continue\\n'\ni=0\nwhile [ $i -lt 65 ]; do\n  ${write ? 'printf x >> "$out"' : ":"}\n  sleep 0.1\n  i=$((i + 1))\ndone\nprintf 'progress=end\\n'\nexit 0\n`, { mode: 0o755 });
    return file;
  };
  const shares = [];
  const made = await burn({ bins: { ffmpeg: fake("writing", true) }, caps, video, output: out("quiet-out.mp4"), ass: out("quiet.ass"), onProgress: (share) => shares.push(share), quiet: 3000 });
  assert.deepEqual(made.tracks, []);
  assert.deepEqual(shares, [0.5, 1]);
  assert.equal(fs.statSync(out("quiet-out.mp4")).size, 65);
  await assert.rejects(burn({ bins: { ffmpeg: fake("stuck", false) }, caps, video, output: out("quiet-stuck.mp4"), ass: out("quiet.ass"), quiet: 3000 }), /^Error: stuck stopped answering for 3 s and was stopped$/);
});

test("a file written in the folder by one of the kit's names while the encode runs stays there, and the run's files go in a folder of their own",{ skip: (skip || (process.platform === "win32" && "needs a shell script for ffmpeg")) }, () => {
  const video = blackVideo("black-race.mp4", { width: 360, height: 640, seconds: 2 });
  const words = h.write("race.json", { words: h.evenWords("made while it ran", { start: 0.2 }) });
  const folder = out("race-run");
  caption([video, "--words", words, "--out", folder]);
  const real = spawnSync("sh", ["-c", "command -v ffmpeg"], { encoding: "utf8" }).stdout.trim();
  const fake = path.join(h.dir, "race-bin", "ffmpeg");
  fs.mkdirSync(path.dirname(fake), { recursive: true });
  // The encode writes someone's own sheet.png and notes into the folder before it starts.
  fs.writeFileSync(fake, `#!/bin/sh\nfor a in "$@"; do\n  if [ "$a" = "-filter_complex" ]; then printf 'my own sheet' > "$RACE_DIR/sheet.png"; printf 'my notes' > "$RACE_DIR/CAPTIONS.md"; fi\ndone\nexec ${h.sq(real)} "$@"\n`, { mode: 0o755 });
  const r = h.run([video, "--words", words, "--style", "line", "--out", folder], { env: { ...process.env, FFMPEG_PATH: fake, RACE_DIR: folder } });
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stderr, /sheet\.png and CAPTIONS\.md changed in .*race-run while this run was going, so the run left the folder as it was\. Its files are in `\.[^`]*race-run\/easycaptionkit-new`: move them where you want them, or run again/);
  assert.equal(fs.readFileSync(path.join(folder, "sheet.png"), "utf8"), "my own sheet");
  assert.equal(fs.readFileSync(path.join(folder, "CAPTIONS.md"), "utf8"), "my notes");
  assert.deepEqual(files(path.join(folder, "easycaptionkit-new")), ["CAPTIONS.md", "captioned.mp4", "captions.ass", "captions.json", "captions.srt", "captions.vtt", "safe-zones.png", "sheet.png", "words.json"]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(folder, "easycaptionkit-new", "captions.json"), "utf8")).style, "line");
  assert.equal(JSON.parse(fs.readFileSync(path.join(folder, "captions.json"), "utf8")).style, "karaoke");
  assert.deepEqual(fs.readdirSync(folder).filter((n) => n.startsWith(".easycaptionkit-work-")), []);
});

test("a video written over while ffprobe or the encode reads it stops the run with that said and leaves no folder, where the captions of one video went on the picture of another; one written over before the encode is not opened by it", { skip: (skip || (process.platform === "win32" && "needs a shell script for ffmpeg")) }, async () => {
  const { captionVideo } = require("../skills/easycaptionkit/scripts/lib/caption");
  const { parse } = require("../skills/easycaptionkit/scripts/easycaptionkit");
  const video = out("exported.mp4");
  const first = blackVideo("exported-first.mp4", { width: 360, height: 640, seconds: 2 });
  const next = blackVideo("exported-next.mp4", { width: 360, height: 640, seconds: 3 });
  const words = h.write("exported.json", { words: h.evenWords("made of the first", { start: 0.2 }) });
  // In a program's place: `then` where it is started with the argument `at`, and the program itself. Each has a folder of its own, as
  // the kit looks for ffprobe next to an ffmpeg it is given.
  const fake = (name, at, then) => {
    const file = path.join(h.dir, `exported-${name}`, name);
    const real = spawnSync("sh", ["-c", `command -v ${name}`], { encoding: "utf8" }).stdout.trim();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `#!/bin/sh\nfor a in "$@"; do\n  case "$a" in ${at}) ${then} ;; esac\ndone\nexec ${h.sq(real)} "$@"\n`, { mode: 0o755 });
    return { [`${name.toUpperCase()}_PATH`]: file };
  };
  const refused = `Cannot read ${video}: it changed while the run worked. Run it again once nothing writes to it`;
  // The next export comes to the video's name as a program that reads it starts.
  for (const [name, at] of [["ffprobe", "-show_format"], ["ffprobe", "packet=*"], ["ffmpeg", "-filter_complex"]]) {
    fs.copyFileSync(first, video);
    const r = h.run([video, "--words", words, "--out", out("exported")], { env: { ...process.env, ...fake(name, at, `cat ${h.sq(next)} > ${h.sq(video)}`) } });
    assert.equal(r.status, 1, r.stdout);
    assert.equal(r.stderr.trim().split("\n").pop(), `easycaptionkit: ${refused}`, `${name} ${at}`);
    assert.equal(/^Encoding /m.test(r.stderr), name === "ffmpeg", r.stderr);
    assert.equal(fs.existsSync(out("exported")), false);
  }
  fs.copyFileSync(first, video);
  const before = process.env.FFMPEG_PATH;
  process.env.FFMPEG_PATH = fake("ffmpeg", "-filter_complex", `touch ${h.sq(out("exported-opened"))}`).FFMPEG_PATH;
  try {
    const log = (line) => /^Encoding exported\.mp4 with /.test(line) && fs.copyFileSync(next, video);
    await assert.rejects(captionVideo(video, { ...parse([video, "--words", words, "--out", out("exported")]), program: "easycaptionkit", log }), { message: refused });
  } finally {
    if (before === undefined) delete process.env.FFMPEG_PATH;
    else process.env.FFMPEG_PATH = before;
  }
  assert.deepEqual([out("exported"), out("exported-opened")].filter((file) => fs.existsSync(file)), []);
});

test("without Chrome, --libass draws the captions with ffmpeg, and the pictures too", { skip: !h.hasFfmpeg && "needs ffmpeg" }, function () {
  const caps = spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout;
  if (!/ subtitles /.test(caps)) return this.skip("this ffmpeg has no libass");
  const video = h.video({ width: 1280, height: 720, fps: 25, seconds: 3, rate: 44100, channels: 1 });
  const words = h.write("libass.srt", "1\n00:00:00,500 --> 00:00:02,500\nDrawn by libass, no browser at all.\n");
  const folder = out("libass");
  const c = caption([video, "--words", words, "--libass", "--style", "line", "--box", "--out", folder], { env: { ...process.env, CHROME_PATH: "/nonexistent/chrome" } });
  assert.equal(c.drawnWith, "libass");
  assert.deepEqual(c.places.map((p) => p.place), ["youtube", "x", "linkedin"]);
  for (const name of ["captioned.mp4", "sheet.png", "safe-zones.png", "captions.ass"]) assert.ok(fs.statSync(path.join(folder, name)).size > 0, name);
  // An out folder given from the folder the run starts in, whose name holds a %, which ffmpeg's image2 demuxer reads as
  // a numbered sequence: ffmpeg made sheet.png and safe-zones.png there too, where the run had stopped at the end with
  // "ffmpeg could not make safe-zones.png: Option pattern_type not found."
  const pct = caption([video, "--words", words, "--libass", "--style", "line", "--out", "libass 100%x"], { cwd: h.dir, env: { ...process.env, CHROME_PATH: "/nonexistent/chrome" } });
  assert.equal(pct.drawnWith, "libass");
  for (const name of ["sheet.png", "safe-zones.png"]) assert.ok(fs.statSync(path.join(h.dir, "libass 100%x", name)).size > 0, name);
  // A TMPDIR that names no folder, where Chrome would keep its profile: ffmpeg makes the pictures, and says why. No
  // Chrome is started for that, so a program that is there stands in for one.
  if (process.platform !== "win32") {
    const nowhere = out("no-such-tmp");
    const t = caption([video, "--words", words, "--libass", "--style", "line", "--out", out("libass-no-tmp")], { env: { ...process.env, TMPDIR: nowhere, CHROME_PATH: process.execPath } });
    assert.ok(t.notes.includes(`ffmpeg made sheet.png and safe-zones.png, plainer than Chrome lays them out, since TMPDIR is ${nowhere}, and there is no folder there. The frames have no caption numbers or times on them, and the margins no app buttons or names.`), t.notes.join(" | "));
    assert.equal(fs.existsSync(nowhere), false);
  }
  // White letters on the dark box, low in the frame.
  const px = h.region(path.join(folder, "captioned.mp4"), 1.5, { x: 0, y: 540, w: 1280, h: 180 });
  let white = 0;
  for (let i = 0; i < px.length; i += 3) if (px[i] > 220 && px[i + 1] > 220 && px[i + 2] > 220) white++;
  assert.ok(white > 500, `${white} white pixels where the caption is`);
});

test("a Chrome that cannot start its sandbox stops the run before the encode and points to --libass, which draws the captions and plainer pictures without it, and one the system stops with SIGKILL says to run fewer jobs at once too", { skip: (!h.hasFfmpeg && "needs ffmpeg") || (process.platform === "win32" && "needs a shell script for Chrome") }, () => {
  const broken = path.join(h.dir, "broken-chrome", "chrome");
  fs.mkdirSync(path.dirname(broken), { recursive: true });
  // It answers --version, which a run asks before any work, as Chrome does without its sandbox.
  fs.writeFileSync(broken, "#!/bin/sh\n[ \"$1\" = --version ] && { echo 'Chromium 140.0.0.0, a stand-in'; exit 0; }\necho '[0101/000000.000000:FATAL:zygote_host_impl_linux.cc(127)] No usable sandbox! Update your kernel or see the docs.' >&2\nexit 1\n", { mode: 0o755 });
  const env = { env: { ...process.env, CHROME_PATH: broken } };
  const video = h.video({ width: 360, height: 640, seconds: 2 });
  const words = h.write("broken-chrome.json", { words: h.evenWords("drawn without a sandbox", { start: 0.2 }) });
  const stopped = h.run([video, "--words", words, "--out", out("broken-chrome-run")], env);
  assert.equal(stopped.status, 1);
  assert.match(stopped.stderr, /Chrome stopped \(exit 1\): Chrome could not start its sandbox here \(No usable sandbox! Update your kernel or see the docs\.\)\. Pass --libass to have ffmpeg draw the captions without Chrome where this ffmpeg's libass can use the font files of fonts\.css\n/);
  assert.doesNotMatch(stopped.stderr, /Encoding/);
  assert.equal(fs.existsSync(out("broken-chrome-run")), false);
  // A Chrome with no #! line, which Linux has /bin/sh run, that answered when asked its version, stopped for its
  // sandbox too, not for what its file is.
  const sandboxNote = /^ffmpeg made sheet\.png and safe-zones\.png, plainer than Chrome lays them out, since Chrome could not draw them: Chrome stopped \(exit 1\): Chrome could not start its sandbox here/;
  if (process.platform === "linux") {
    const unmarked = path.join(h.dir, "unmarked-chrome", "chrome");
    fs.mkdirSync(path.dirname(unmarked), { recursive: true });
    fs.writeFileSync(unmarked, fs.readFileSync(broken, "utf8").replace(/^#!.*\n/, ""), { mode: 0o755 });
    const unmarkedEnv = { env: { ...process.env, CHROME_PATH: unmarked } };
    const plain = h.run([video, "--words", words, "--out", out("unmarked-chrome-run")], unmarkedEnv);
    assert.equal(plain.status, 1);
    assert.match(plain.stderr, /\neasycaptionkit: Chrome stopped \(exit 1\): Chrome could not start its sandbox here \(No usable sandbox! Update your kernel or see the docs\.\)\. Pass --libass to have ffmpeg draw the captions without Chrome where this ffmpeg's libass can use the font files of fonts\.css\n$/);
    if (/ subtitles /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) {
      const drawn = caption([video, "--words", words, "--libass", "--out", out("unmarked-chrome-libass")], unmarkedEnv);
      assert.ok(drawn.notes.some((n) => sandboxNote.test(n)), drawn.notes.join(" | "));
    }
  }
  // A Chrome the system stops with SIGKILL, as when memory runs out on a busy machine, gets what ffmpeg's SIGKILL gets.
  const killed = path.join(h.dir, "killed-chrome", "chrome");
  fs.mkdirSync(path.dirname(killed), { recursive: true });
  fs.writeFileSync(killed, "#!/bin/sh\n[ \"$1\" = --version ] && { echo 'Chromium 140.0.0.0, a stand-in'; exit 0; }\nkill -KILL $$\n", { mode: 0o755 });
  const oom = h.run([video, "--words", words, "--out", out("killed-chrome-run")], { env: { ...process.env, CHROME_PATH: killed } });
  assert.equal(oom.status, 1);
  assert.match(oom.stderr, /\neasycaptionkit: Chrome was stopped by SIGKILL, as the system stops a program when memory runs out\. Run again with fewer jobs at once or with a smaller video, or pass --libass to have ffmpeg draw the captions without Chrome where this ffmpeg's libass can use the font files of fonts\.css\n$/);
  assert.equal(fs.existsSync(out("killed-chrome-run")), false);
  if (!/ subtitles /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return;
  const c = caption([video, "--words", words, "--libass", "--out", out("broken-chrome-libass")], env);
  assert.equal(c.drawnWith, "libass");
  for (const name of ["captioned.mp4", "sheet.png", "safe-zones.png"]) assert.ok(fs.statSync(path.join(out("broken-chrome-libass"), name)).size > 0, name);
  assert.ok(c.notes.some((n) => sandboxNote.test(n)), c.notes.join(" | "));
  // With CHROME_PATH naming nothing, the note says so.
  const none = caption([video, "--words", words, "--libass", "--out", out("no-chrome-libass")], { env: { ...process.env, CHROME_PATH: "/nonexistent/chrome" } });
  assert.ok(none.notes.some((n) => /plainer than Chrome lays them out, since CHROME_PATH points to \/nonexistent\/chrome, where there is none\./.test(n)), none.notes.join(" | "));
});

test("a Chrome the system stops while a page loads fails the run with what SIGKILL gets where Chrome draws the captions, and leaves the pictures to ffmpeg where it draws them, where the process ended with code 0 and said nothing", { skip: skip || (process.platform === "win32" && "needs a shell script for Chrome") }, () => {
  // Passes the DevTools pipe on to the real Chrome, and on the launch KILL_AT kills it with SIGKILL, and itself, once
  // Chrome has answered Page.navigate, before the page's load event.
  const proxy = path.join(h.dir, "dying-chrome", "proxy.js");
  fs.mkdirSync(path.dirname(proxy), { recursive: true });
  fs.writeFileSync(
    proxy,
    `const fs = require("node:fs");
const { spawn } = require("node:child_process");
const n = (Number(fs.existsSync(process.env.COUNT_FILE) ? fs.readFileSync(process.env.COUNT_FILE, "utf8") : 0) || 0) + 1;
fs.writeFileSync(process.env.COUNT_FILE, String(n));
const chrome = spawn(process.env.REAL_CHROME, process.argv.slice(2), { stdio: ["ignore", "ignore", "inherit", "pipe", "pipe"] });
const navigations = new Set();
let asked = Buffer.alloc(0);
fs.createReadStream(null, { fd: 3 }).on("data", (chunk) => {
  asked = Buffer.concat([asked, chunk]);
  for (let end; (end = asked.indexOf(0)) >= 0; asked = asked.subarray(end + 1)) {
    const message = JSON.parse(asked.subarray(0, end).toString());
    if (message.method === "Page.navigate") navigations.add(message.id);
  }
  chrome.stdio[3].write(chunk);
});
const toKit = fs.createWriteStream(null, { fd: 4 });
let told = Buffer.alloc(0);
chrome.stdio[4].on("data", (chunk) => {
  told = Buffer.concat([told, chunk]);
  for (let end; (end = told.indexOf(0)) >= 0; told = told.subarray(end + 1)) {
    const message = JSON.parse(told.subarray(0, end).toString());
    toKit.write(Buffer.from(told.subarray(0, end + 1)), () => {
      if (n !== Number(process.env.KILL_AT) || !navigations.has(message.id)) return;
      process.kill(chrome.pid, "SIGKILL");
      process.kill(process.pid, "SIGKILL");
    });
  }
});
chrome.stdio[3].on("error", () => {});
chrome.on("exit", () => process.kill(process.pid, "SIGKILL"));
`,
  );
  const wrapper = path.join(path.dirname(proxy), "chrome");
  // The version a run asks before any work comes from the real Chrome, and counts as no launch.
  fs.writeFileSync(wrapper, `#!/bin/sh\n[ "$1" = --version ] && exec "$REAL_CHROME" --version\nexec ${h.sq(process.execPath)} ${h.sq(proxy)} "$@"\n`, { mode: 0o755 });
  const video = h.video({ width: 360, height: 640, seconds: 2 });
  const words = h.write("dying-chrome.json", { words: h.evenWords("drawn while Chrome goes", { start: 0.2 }) });
  const count = path.join(path.dirname(proxy), "count");
  const envAt = (at) => ({ env: { ...process.env, CHROME_PATH: wrapper, REAL_CHROME: findChrome(), COUNT_FILE: count, KILL_AT: String(at) } });
  // The captions page: the run fails, as when Chrome is stopped at any other moment.
  for (const json of [false, true]) {
    fs.rmSync(count, { force: true });
    const r = h.run([video, "--words", words, "--out", out(`dying-chrome-${json}`), ...(json ? ["--json"] : [])], envAt(1));
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, /easycaptionkit: Chrome was stopped by SIGKILL, as the system stops a program when memory runs out\. Run again with fewer jobs at once or with a smaller video, or pass --libass to have ffmpeg draw the captions without Chrome where this ffmpeg's libass can use the font files of fonts\.css\n$/);
    if (json) assert.equal(JSON.parse(r.stdout).ok, false);
    assert.equal(fs.existsSync(out(`dying-chrome-${json}`)), false);
  }
  // The page of safe-zones.png, once the video is captioned: ffmpeg makes the pictures.
  fs.rmSync(count, { force: true });
  const c = caption([video, "--words", words, "--out", out("dying-chrome-zones")], envAt(2));
  assert.ok(fs.statSync(path.join(out("dying-chrome-zones"), "captioned.mp4")).size > 0);
  assert.ok(c.notes.some((n) => /^ffmpeg made sheet\.png and safe-zones\.png, plainer than Chrome lays them out, since Chrome could not draw them: Chrome was stopped by SIGKILL/.test(n)), c.notes.join(" | "));
});

test("a process that ends with code 0 while a run is going, with nothing left to wait for, ends with code 1 and says the run ended before it was done, as JSON on stdout too with --json, and the folder is as it was", { skip: process.platform === "win32" && "needs a POSIX exit" }, () => {
  const caption = path.resolve(__dirname, "../skills/easycaptionkit/scripts/lib/caption.js");
  for (const json of [false, true]) {
    const folder = out(`ended-early-${json}`);
    // A run that begins and then waits on a promise nothing settles, so the process has nothing left to do.
    const script = `const c = require(${JSON.stringify(caption)}); c.stopOnSignals({ json: ${json} }); c.begin(${JSON.stringify(folder)}); new Promise(() => {}).then(() => {});`;
    const r = spawnSync(process.execPath, ["-e", script], { encoding: "utf8", timeout: 60_000 });
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stderr, `easycaptionkit: the run ended before it was done, so ${folder} is as it was\n`);
    assert.equal(r.stdout, json ? `${JSON.stringify({ ok: false, error: `the run ended before it was done, so ${folder} is as it was` })}\n` : "");
    assert.equal(fs.existsSync(folder), false);
  }
});
