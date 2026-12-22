"use strict";

// The paths a run takes, held as whole paths from the folder it starts in
// to what leaves room for what it makes or reads in them, and every name
// given in them to 255 characters and to what its own disk takes, before
// any work (lib/paths.js): --out to 3792 bytes, as a run makes files up to 303 bytes deeper in it; the folder it
// makes by default to 3789, for -2 to -99 after its name; --brand to 4078
// and --fonts to 4084, as a run reads brand/brand.json and fonts.json in
// them; the video and the words to 4095. Past a bound a value is refused
// as the parameters are taken, in the kit's own words, through the flags
// and through --params-once, whose file is left as it was, and a dry run
// says so too; at the bound a run goes ahead and leaves nothing behind.
// The names are made of é, of two bytes, 🎬, of four, and letters. Chrome,
// and a program it starts by its name, never starts in the folder the user
// runs the kit from or from a relative entry of PATH (lib/chrome.js).

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { spawnSync } = require("node:child_process");
const h = require("./helpers");
const { findChrome } = require("../skills/easycaptionkit/scripts/lib/chrome");
const { OUT_MOST, BRAND_MOST, FONTS_MOST, PATH_MOST, DEFAULT_ROOM, OUT_ROOM, OWN_ROOM } = require("../skills/easycaptionkit/scripts/lib/paths");

const posix = process.platform !== "win32";
const bytes = (text) => Buffer.byteLength(text);

// A name of `n` bytes, with é and 🎬 where it is long enough.
const nameOf = (n) => (n >= 6 ? `é🎬${"x".repeat(n - 6)}` : "x".repeat(n));

// A path under `from` whose whole path is `most` bytes, of names of at most
// 200 bytes, ending in `last` where given.
function deep(from, most, last = "") {
  let at = from;
  let need = most - bytes(at) - (last ? 1 + bytes(last) : 0);
  while (need > 0) {
    let take = Math.min(201, need);
    if (need - take > 0 && need - take < 8) take -= 8;
    at = path.join(at, nameOf(take - 1));
    need -= take;
  }
  const whole = last ? path.join(at, last) : at;
  assert.equal(bytes(whole), most, whole);
  return whole;
}

// A value as a refusal shows it: its first 100 characters.
const cutOf = (text) => (Array.from(text).length > 100 ? `${Array.from(text).slice(0, 100).join("")}...` : text);
const FILE = "a file whose whole path is at most 4095 bytes, the most a system takes";
const past = (label, what, value) => `${label} takes ${what}; give one with a shorter path, as this one has ${bytes(value)}: ${cutOf(value)}`;
const longName = (label, name) => `${label} holds a name of ${name.length} characters, longer than the 255 a disk takes for a name; give one with shorter names: ${cutOf(name)}`;
const pastDisk = (label, name) => `${label} holds a name of ${bytes(name)} bytes, longer than its disk takes; give one with shorter names: ${cutOf(name)}`;

// Whether the disk of `folder` takes `name`, asked as the kit asks it.
const takes = (folder, name) => {
  try {
    fs.lstatSync(path.join(folder, name));
  } catch (err) {
    return err.code === "ENOENT";
  }
  return true;
};
const NO_NTFS = ["mkntfs", "ntfs-3g", "fusermount"].some((tool) => spawnSync("sh", ["-c", `command -v ${tool}`]).status !== 0) && "mkntfs, ntfs-3g or fusermount is not on this system";
// An NTFS disk of 24 MB mounted at a folder under `root`, or null.
function ntfs(root) {
  const [image, mount] = [path.join(root, "names.img"), path.join(root, "disk")];
  fs.mkdirSync(mount, { recursive: true });
  fs.closeSync(fs.openSync(image, "w"));
  fs.truncateSync(image, 24 * 1048576);
  const formatted = spawnSync("mkntfs", ["-F", "-f", "-Q", image], { encoding: "utf8" });
  assert.equal(formatted.status, 0, formatted.stderr);
  const mounted = spawnSync("ntfs-3g", ["-o", `uid=${process.getuid()},gid=${process.getgid()}`, image, mount], { encoding: "utf8" });
  return mounted.status === 0 ? mount : null;
}

// A run's flags for `params`, a caption's or a subtitles'.
function flagsOf(params) {
  const argv = params.command === "subtitles" ? ["subtitles", params.words] : [params.video];
  for (const [key, value] of Object.entries(params)) {
    if (key === "command" || (params.command === "subtitles" ? key === "words" : key === "video")) continue;
    argv.push(`--${key}`, String(value));
  }
  return [...argv, "--dry-run", "--json"];
}

let made = 0;
// A dry run of `params` through the flags and through --params-once, from
// the folder `cwd`: taken, or refused with `said`, the --params-once file
// left as it was.
function both(params, said, cwd = h.dir) {
  const flags = h.run(flagsOf(params), { cwd });
  const file = path.join(h.dir, `paths-${made++}.json`);
  fs.writeFileSync(file, JSON.stringify({ ...params, "dry-run": true, json: true }));
  const once = h.run(["--params-once", file], { cwd });
  if (!said) {
    for (const r of [flags, once]) {
      assert.equal(r.status, 0, r.stderr);
      assert.equal(JSON.parse(r.stdout).dryRun, true);
    }
    assert.equal(fs.existsSync(file), false, "the --params-once file is taken");
    return;
  }
  assert.equal(flags.status, 2, flags.stdout);
  assert.equal(flags.stderr.split("\n")[0], `easycaptionkit: ${said}`);
  assert.equal(once.status, 2, once.stdout);
  assert.ok(once.stderr.startsWith(`easycaptionkit: ${said}`) && once.stderr.includes(`${file} was left as it was`), once.stderr);
  assert.equal(fs.existsSync(file), true, "the --params-once file is left");
}

test("each path is taken at its bound and refused one byte past it, as a whole path, through the flags and --params-once, a dry run too: --out, the video and --words, --brand, --fonts, and subtitles' words file and --video", { skip: !posix && "the paths here are Linux's" }, () => {
  const root = path.join(h.dir, "edges");
  const video = deep(root, PATH_MOST, "vidéo🎬.mp4");
  const words = deep(path.join(root, "w"), PATH_MOST, "mots🎬.json");
  const short = { video: path.join(h.dir, "v.mp4"), words: path.join(h.dir, "w.json") };
  // --out: 3792, as a run makes files up to 303 bytes deeper in it.
  assert.equal([OUT_MOST, OUT_ROOM].join(), "3792,303");
  const outWhat = "a folder whose whole path is at most 3792 bytes, as a run makes files up to 303 bytes deeper in it";
  both({ ...short, out: deep(root, OUT_MOST) }, "");
  const outPast = deep(root, OUT_MOST + 1);
  both({ ...short, out: outPast }, past("--out", outWhat, outPast));
  // The video and the words: 4095, the most a system takes.
  both({ video, words: short.words }, "");
  both({ video: short.video, words }, "");
  const videoPast = deep(root, PATH_MOST + 1, "vidéo🎬.mp4");
  const wordsPast = deep(path.join(root, "w"), PATH_MOST + 1, "mots🎬.json");
  both({ video: videoPast, words: short.words }, past("The video", FILE, videoPast));
  both({ video: short.video, words: wordsPast }, past("--words", FILE, wordsPast));
  both({ command: "subtitles", words, video }, "");
  both({ command: "subtitles", words: wordsPast }, past("The words file", FILE, wordsPast));
  both({ command: "subtitles", words: short.words, video: videoPast }, past("--video", FILE, videoPast));
  // --brand and --fonts: 4078 and 4084, as a run reads brand/brand.json
  // and fonts.json in them.
  assert.equal([BRAND_MOST, FONTS_MOST].join(), "4078,4084");
  both({ ...short, brand: deep(root, BRAND_MOST) }, "");
  both({ ...short, fonts: deep(root, FONTS_MOST) }, "");
  const brandPast = deep(root, BRAND_MOST + 1);
  const fontsPast = deep(root, FONTS_MOST + 1);
  both({ ...short, brand: brandPast }, past("--brand", "a brand kit whose whole path is at most 4078 bytes, as a run reads brand/brand.json in it", brandPast));
  both({ ...short, fonts: fontsPast }, past("--fonts", "a font kit whose whole path is at most 4084 bytes, as a run reads fonts.json in it", fontsPast));
  // A path given from the folder the run starts in counts as a whole path.
  const fromHere = path.relative(h.dir, outPast);
  assert.ok(bytes(fromHere) < OUT_MOST, "the path as given is within the bound");
  both({ ...short, out: fromHere }, past("--out", outWhat, fromHere).replace(`as this one has ${bytes(fromHere)}`, `as this one has ${OUT_MOST + 1}`));
});

// The files of a finished run, and nothing else, under `base`.
const filesUnder = (base) =>
  fs
    .readdirSync(base, { recursive: true })
    .map((name) => path.join(base, name))
    .filter((file) => fs.lstatSync(file).isFile())
    .sort();
const OUTPUT_NAMES = ["CAPTIONS.md", "captioned.mp4", "captions.ass", "captions.json", "captions.srt", "captions.vtt", "safe-zones.png", "sheet.png", "words.json"];

// A font kit whose fonts.css names Inter in each of `files`, its own names.
function kitOf(folder, files) {
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
    fs.copyFileSync(path.join(h.FIXTURES, "inter-latin-400.ttf"), path.join(folder, file));
  }
  const faces = files.map((file) => `@font-face {\n  font-family: "Inter";\n  src: url("${file}") format("truetype");\n  font-weight: 400;\n}\n`).join("\n");
  fs.writeFileSync(path.join(folder, "fonts.css"), `${faces}\n:root {\n  --font-heading: "Inter", sans-serif;\n  --font-body: "Inter", sans-serif;\n}\n`);
  return folder;
}

const libass = () => / subtitles /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout);

// A name of `n` characters of UTF-16, most of them of two bytes.
const lettersOf = (n) => `${"é".repeat(n - 3)}🎬x`;

test("a name of 256 characters in a path is refused as the parameters are taken, and one of 255 bytes taken, through the flags and --params-once", () => {
  const short = { video: path.join(h.dir, "v.mp4"), words: path.join(h.dir, "w.json") };
  for (const key of ["out", "brand", "fonts"]) {
    both({ ...short, [key]: path.join(h.dir, "names", nameOf(255)) }, "");
    both({ ...short, [key]: path.join(h.dir, "names", lettersOf(256), "x") }, longName(`--${key}`, lettersOf(256)));
  }
  both({ video: path.join(h.dir, nameOf(255)), words: short.words }, "");
  both({ video: path.join(h.dir, lettersOf(256)), words: short.words }, longName("The video's path", lettersOf(256)));
  both({ video: short.video, words: path.join(h.dir, lettersOf(256)) }, longName("--words", lettersOf(256)));
});

// A signed address holds a part longer than a disk takes in a name, and was
// told as such a name, where one with short parts was told as an address.
test("a web address given where a run reads a file is told as an address, however long a part of it, a dry run too, and one given as --out is a folder like any other", () => {
  const signed = `https://bucket.s3.amazonaws.com/demo.mp4?X-Amz-Signature=${"0123456789abcdef".repeat(16)}`;
  assert.ok(signed.length - "https://bucket.s3.amazonaws.com/".length > 255);
  const cwd = path.join(h.dir, "addresses");
  fs.mkdirSync(cwd);
  fs.writeFileSync(path.join(cwd, "v.mp4"), "");
  fs.writeFileSync(path.join(cwd, "w.json"), "{}");
  const caption = { video: "v.mp4", words: "w.json" };
  const first = `Cannot read ${signed}: easycaptionkit reads files, not addresses, so download it first`;
  const kit = (flag, what, name) => `Cannot read ${signed}: ${flag} takes ${what}, so make one from that site with ${name} first`;
  for (const [params, said] of [
    [{ ...caption, video: signed }, first],
    [{ ...caption, words: signed }, first],
    [{ ...caption, brand: signed }, kit("--brand", "an easybrandkit folder or its brand.json", "easybrandkit")],
    [{ ...caption, fonts: signed }, kit("--fonts", "an easyfontkit folder or its fonts.css", "easyfontkit")],
    [{ command: "subtitles", words: signed }, first],
    [{ command: "subtitles", words: "w.json", video: signed }, first],
  ]) {
    for (const dry of [true, false]) {
      const r = h.run(flagsOf(params).filter((arg) => dry || arg !== "--dry-run"), { cwd });
      assert.deepEqual([r.status, r.stderr], [1, `easycaptionkit: ${said}\n`], `${JSON.stringify(params).slice(0, 80)} ${dry}`);
    }
  }
  const name = signed.split("/").pop();
  both({ ...caption, out: signed }, longName("--out", name), cwd);
  assert.deepEqual(fs.readdirSync(cwd).sort(), ["v.mp4", "w.json"]);
});

// A run names its files from the folder it was started in. With that folder
// gone, 0.1.7 said in a dry run that it would work, and ended in Node's
// words once its files were made, "ENOENT: no such file or directory, uv_cwd".
test("a run started in a folder that is not there any more, or whose own path is longer than the system names, is refused in words that say so, a dry run too, with whole paths and a --params-once file left as it was", { skip: !posix && "a folder a process runs in stays on Windows" }, () => {
  const inputs = { video: h.write("gone.mp4", ""), words: h.write("gone.json", "{}"), out: path.join(h.dir, "gone-out") };
  const said = "The folder easycaptionkit was started in is not there any more: run it from one that is there";
  const from = (argv) => {
    const folder = path.join(h.dir, "gone-start");
    fs.mkdirSync(folder);
    return spawnSync("/bin/sh", ["-c", 'cd "$1" && rmdir "$1" && shift && exec "$@"', "sh", folder, process.execPath, h.CLI, ...argv], { encoding: "utf8", timeout: 60_000 });
  };
  for (const dry of [true, false]) {
    const flags = from(flagsOf(inputs).filter((arg) => dry || arg !== "--dry-run"));
    assert.deepEqual([flags.status, flags.stderr.split("\n")[0], JSON.parse(flags.stdout)], [2, `easycaptionkit: ${said}`, { ok: false, error: said }]);
    const file = h.write("gone-params.json", { ...inputs, "dry-run": dry });
    const once = from(["--params-once", file]);
    assert.deepEqual([once.status, once.stderr, fs.existsSync(file)], [2, `easycaptionkit: ${said}, and ${file} was left as it was\n`, true]);
  }
  assert.equal(from(["styles"]).status, 0);
  // As macOS answers in a folder the terminal has no permission for.
  const kept = h.write("kept.js", 'process.cwd = () => { throw Object.assign(new Error("EPERM: operation not permitted, uv_cwd"), { code: "EPERM" }); };\n');
  const r = spawnSync(process.execPath, ["--require", kept, h.CLI, ...flagsOf(inputs)], { encoding: "utf8", timeout: 60_000 });
  assert.deepEqual([r.status, r.stderr.split("\n")[0]], [2, "easycaptionkit: The system does not give the path of the folder easycaptionkit was started in (EPERM): run it from another folder"]);
  // Folders entered one at a time, as no path names the last one, and
  // removed by rm, which walks down the same way.
  if (process.platform !== "linux") return;
  const root = path.join(h.dir, "past-start");
  fs.mkdirSync(root);
  const here = process.cwd();
  try {
    process.chdir(root);
    for (let at = 0; at < 20; at++) {
      fs.mkdirSync("d".repeat(250));
      process.chdir("d".repeat(250));
    }
    const r = spawnSync(process.execPath, [h.CLI, ...flagsOf(inputs)], { encoding: "utf8", timeout: 60_000 });
    assert.deepEqual([r.status, r.stderr.split("\n")[0]], [2, "easycaptionkit: The folder easycaptionkit was started in has a path longer than the system takes: run it from a folder nearer the root"]);
  } finally {
    process.chdir(here);
    spawnSync("rm", ["-rf", root]);
  }
  assert.equal(fs.existsSync(inputs.out), false);
});

test("a name its own disk does not take, here of 256 bytes, is told before any work, a dry run too, where the folder it goes in is there and where it is not, and no folder is made", { skip: takes(h.dir, nameOf(256)) && "the disk of the temp folder takes a name of 256 bytes" }, () => {
  const root = path.join(h.dir, "own-disk");
  fs.mkdirSync(root);
  const over = nameOf(256);
  const caption = { video: "v.mp4", words: "w.json" };
  for (const [label, params] of [
    ["The video's path", { ...caption, video: over }],
    ["--words", { ...caption, words: over }],
    ["--brand", { ...caption, brand: over }],
    ["--fonts", { ...caption, fonts: path.join(root, over, "kit") }],
    ["--out", { ...caption, out: over }],
    ["--out", { ...caption, out: path.join("new", "of it", over, "out") }],
    ["The words file's path", { command: "subtitles", words: over }],
    ["--video", { command: "subtitles", words: "w.json", video: over }],
  ]) {
    for (const dry of [true, false]) {
      const words = `easycaptionkit: ${pastDisk(label, over)}`;
      const flags = h.run(flagsOf(params).filter((arg) => dry || arg !== "--dry-run"), { cwd: root });
      assert.deepEqual([flags.status, flags.stderr, JSON.parse(flags.stdout)], [1, `${words}\n`, { ok: false, error: pastDisk(label, over) }]);
      const file = path.join(h.dir, `own-disk-${made++}.json`);
      fs.writeFileSync(file, JSON.stringify({ ...params, "dry-run": dry }));
      const once = h.run(["--params-once", file], { cwd: root });
      assert.deepEqual([once.status, once.stderr, fs.existsSync(file)], [1, `${words}, and ${file} was removed\n`, false]);
    }
  }
  assert.deepEqual(fs.readdirSync(root), []);
});

// macOS takes no path of 1024 bytes, however short its names. Below a folder
// so deep that a name of 250 bytes, which its disk takes, makes the path
// longer, that name was told as longer than its disk takes, and a folder that
// left no room for what a run makes in it failed once the work was under way.
test("a path longer than the system takes as a whole one, with what a run makes in a folder, as macOS takes none of 1024 bytes, is told as that and never as a name in it, before any work", () => {
  const root = path.join(h.dir, "mac-paths");
  const mac = path.join(root, "mac.js");
  const folder = deep(root, 800);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(mac, `"use strict";
const fs = require("node:fs");
const real = { lstatSync: fs.lstatSync, statSync: fs.statSync, mkdirSync: fs.mkdirSync };
for (const name of Object.keys(real)) fs[name] = (file, ...rest) => {
  if (Buffer.byteLength(String(file)) > 1023) throw Object.assign(new Error("ENAMETOOLONG: name too long"), { code: "ENAMETOOLONG", syscall: name });
  return real[name](file, ...rest);
};
`);
  const run = (argv) => spawnSync(process.execPath, ["--require", mac, h.CLI, ...argv], { cwd: root, env: { ...process.env, FFMPEG_PATH: path.join(root, "no-ffmpeg") }, encoding: "utf8", timeout: 60_000 });
  const at = (size, end = "") => path.join(folder, `${"n".repeat(size - 801 - end.length)}${end}`);
  const told = (label, value, size, room = "") => `easycaptionkit: ${label} is ${size} bytes as a whole path${room}, longer than the system takes; give one with a shorter path: ${cutOf(value)}`;
  assert.equal(OWN_ROOM, 73);
  for (const size of [1051, 1024]) {
    const video = run([at(size, ".mp4"), "--words", "words.json"]);
    assert.deepEqual([video.status, video.stderr.split("\n")[0]], [1, told("The video's path", at(size, ".mp4"), size)]);
    const past = size - OWN_ROOM;
    const out = run(["film.mp4", "--words", "words.json", "--out", at(past)]);
    assert.deepEqual([out.status, out.stderr.split("\n")[0]], [1, told("--out", at(past), past, `, ${size} with what a run makes in it`)]);
  }
  const fits = run([at(1023, ".mp4"), "--words", "words.json"]);
  assert.equal(fits.status, 1, fits.stderr);
  assert.doesNotMatch(fits.stderr, /longer than|ENAMETOOLONG/);
  assert.deepEqual(fs.readdirSync(folder), []);
});

test("on an NTFS disk, which takes 255 characters in a name on Linux too, a run started in a folder named in 99 Japanese letters takes names of 255 characters in every path, as with 0.1.7", { skip: NO_NTFS }, (t) => {
  const root = path.join(h.dir, "ntfs-names");
  const mount = ntfs(root);
  if (!mount) return t.skip("ntfs-3g could not mount the image here");
  try {
    const start = path.join(mount, "日".repeat(99));
    fs.mkdirSync(start);
    const long = (end = "") => `${"日".repeat(255 - end.length)}${end}`;
    both({ video: "v.mp4", words: "w.json" }, "", start);
    both({ video: long(".mp4"), words: long(".json"), brand: long(), fonts: path.join(mount, long()), out: path.join(long(), "é".repeat(255)) }, "", start);
    both({ command: "subtitles", words: long(".json"), video: long(".mp4") }, "", start);
  } finally {
    spawnSync("fusermount", ["-u", "-z", mount]);
  }
});

test("a font file of a kit on an NTFS disk, by a name of 99 Japanese letters there, is the look's font, and goes to libass under a name the disk of the work folder takes", { skip: NO_NTFS || (!h.hasFfmpeg && "needs ffmpeg") }, (t) => {
  if (!libass()) return t.skip("this ffmpeg has no libass");
  const root = path.join(h.dir, "ntfs-fonts");
  const mount = ntfs(root);
  if (!mount) return t.skip("ntfs-3g could not mount the image here");
  try {
    const font = `files/${"日".repeat(99)}.ttf`;
    const kit = kitOf(path.join(mount, "kit"), [font]);
    // Its file is there, by the name the disk of the kit has it under.
    const { readFontsCss } = require("../skills/easycaptionkit/scripts/lib/look");
    assert.ok(JSON.stringify(readFontsCss(kit)).includes(path.basename(font)));
    const video = h.video({ width: 360, height: 640, seconds: 1 });
    const words = h.write("ntfs-fonts.json", { words: h.evenWords("long font name", { start: 0.1, each: 0.3, gap: 0.05 }) });
    const out = path.join(root, "out");
    const r = h.run([video, "--words", words, "--libass", "--fonts", kit, "--out", out, "--json"], { env: { ...process.env, CHROME_PATH: "/nonexistent/chrome" } });
    assert.equal(r.status, 0, r.stderr);
    const done = JSON.parse(r.stdout);
    assert.ok(!JSON.stringify(done).includes("ENAMETOOLONG"), r.stdout);
    // The look's font is the kit's, which has its 400 weight alone, and
    // libass took its file.
    assert.ok(done.notes.includes("Inter has no bold file in fonts.css, so the captions use its 400 weight."), done.notes.join(" | "));
    assert.ok(!done.notes.some((note) => /libass can/.test(note)), done.notes.join(" | "));
    assert.deepEqual(fs.readdirSync(out).sort(), OUTPUT_NAMES);
  } finally {
    spawnSync("fusermount", ["-u", "-z", mount]);
  }
});

test("the folder a run makes by default is held to 3789 bytes as a whole path, for -2 to -99 after its name, and is refused one byte past it", { skip: !posix && "the paths here are Linux's" }, () => {
  assert.equal(PATH_MOST - DEFAULT_ROOM, 3789);
  const params = { video: path.join(h.dir, "v.mp4"), words: path.join(h.dir, "w.json") };
  const name = "easycaptionkit-v";
  const at = deep(path.join(h.dir, "default"), 3789 - 1 - bytes(name));
  fs.mkdirSync(at, { recursive: true });
  both(params, "", at);
  const over = deep(path.join(h.dir, "default-past"), 3790 - 1 - bytes(name));
  fs.mkdirSync(over, { recursive: true });
  const whole = path.join(over, name);
  both(params, `The folder a run makes here by default has a whole path of 3790 bytes, and a run takes one of 3789 at most, as it makes files up to 303 bytes deeper in it and -2 to -99 after its name where an earlier one holds another file's captions; give --out a folder with a shorter path: ${cutOf(whole)}`, over);
});

test("a run into a folder of exactly 3792 bytes makes its deepest file there, a font file of a 255-byte name, twice by one name, and leaves its files alone", { skip: (!h.hasFfmpeg && "needs ffmpeg") || (!posix && "the paths here are Linux's") }, function () {
  if (!libass()) return this.skip("this ffmpeg has no libass");
  const base = path.join(h.dir, "deepest");
  const out = deep(base, OUT_MOST);
  const font = `${nameOf(251)}.ttf`;
  assert.equal(bytes(font), 255);
  // Two files of one name in two folders: the second goes in as 2- and its
  // name cut to 255 bytes, where it failed in Node's words.
  const kit = kitOf(path.join(h.dir, "deepest-kit"), [`a/${font}`, `b/${font}`]);
  const video = h.video({ width: 360, height: 640, seconds: 1 });
  const words = h.write("deepest.json", { words: h.evenWords("deep enough", { start: 0.1, each: 0.3, gap: 0.05 }) });
  const r = h.run([video, "--words", words, "--libass", "--fonts", kit, "--out", out, "--json"], { env: { ...process.env, CHROME_PATH: "/nonexistent/chrome" } });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(filesUnder(base), OUTPUT_NAMES.map((name) => path.join(out, name)));
});

test("a run of a video and words at paths of exactly 4095 bytes goes ahead, and a launch-film timeline beside the video that no disk could hold is none", { skip: (!h.hasFfmpeg && "needs ffmpeg") || (!posix && "the paths here are Linux's") }, function () {
  if (!libass()) return this.skip("this ffmpeg has no libass");
  const root = path.join(h.dir, "longest-inputs");
  const video = deep(root, PATH_MOST, "vidéo🎬.mp4");
  const words = deep(path.join(root, "w"), PATH_MOST, "mots🎬.json");
  for (const file of [video, words]) fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.copyFileSync(h.video({ width: 360, height: 640, seconds: 1 }), video);
  fs.writeFileSync(words, JSON.stringify({ words: h.evenWords("long way here", { start: 0.1, each: 0.25, gap: 0.05 }) }));
  const out = path.join(h.dir, "longest-inputs-out");
  const r = h.run([video, "--words", words, "--libass", "--out", out, "--json"], { env: { ...process.env, CHROME_PATH: "/nonexistent/chrome" } });
  assert.equal(r.status, 0, r.stderr);
  const done = JSON.parse(r.stdout);
  assert.ok(!JSON.stringify(done).includes("ENAMETOOLONG") && !done.notes.some((note) => /timeline/.test(note)), done.notes.join(" | "));
  assert.deepEqual(fs.readdirSync(out).sort(), OUTPUT_NAMES);
});

test("a font file fonts.css names by a path no disk takes, a name of 300 characters or a path past 4095 bytes, or by a name its own disk does not take, here one of 200 letters and 400 bytes, is no file there, where its lookup ended the run in Node's words", { skip: (!h.hasFfmpeg && "needs ffmpeg") || (!posix && "the paths here are Linux's") }, function () {
  if (!libass()) return this.skip("this ffmpeg has no libass");
  const kit = kitOf(path.join(h.dir, "far-fonts"), ["files/inter.ttf"]);
  const far = `files/${nameOf(300)}.ttf`;
  const wide = `files/${"é".repeat(200)}.ttf`;
  const deeper = `files/${Array(25).fill(nameOf(200)).join("/")}/x.ttf`;
  fs.appendFileSync(path.join(kit, "fonts.css"), `\n@font-face {\n  font-family: "Far";\n  src: url("${far}");\n}\n@font-face {\n  font-family: "Far";\n  src: url("${deeper}");\n}\n@font-face {\n  font-family: "Far";\n  src: url("${wide}");\n}\n`);
  const video = h.video({ width: 360, height: 640, seconds: 1 });
  const words = h.write("far.json", { words: h.evenWords("no such font", { start: 0.1, each: 0.25, gap: 0.05 }) });
  const r = h.run([video, "--words", words, "--libass", "--fonts", kit, "--out", path.join(h.dir, "far-out"), "--json"], { env: { ...process.env, CHROME_PATH: "/nonexistent/chrome" } });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!`${r.stdout}${r.stderr}`.includes("ENAMETOOLONG"), r.stdout);
});

test("a run whose work folder cannot be made takes away the folders it made for it, where they stayed behind", () => {
  const { begin } = require("../skills/easycaptionkit/scripts/lib/caption");
  const base = path.join(h.dir, "begin-fails");
  fs.mkdirSync(base);
  const { mkdirSync } = fs;
  fs.mkdirSync = function (target, ...rest) {
    if (/\.easycaptionkit-work-/.test(String(target))) throw Object.assign(new Error("EDQUOT: disk quota exceeded, mkdir"), { code: "EDQUOT" });
    return mkdirSync.call(this, target, ...rest);
  };
  try {
    assert.throws(() => begin(path.join(base, "a", "b", "c")), /EDQUOT/);
  } finally {
    fs.mkdirSync = mkdirSync;
  }
  assert.deepEqual(fs.readdirSync(base), []);
});

// Chrome, and a wrapper in its place such as Ubuntu's google-chrome, which
// starts readlink, dirname, mkdir and cat by their names, looks a program
// up on the PATH it is given: a program of that name in the folder it
// starts in ran, with "." or an empty entry on PATH. The stand-in for
// Chrome here starts kitprobe by its name and notes where it started.
test("Chrome is asked its version and started with only PATH's whole folders, in a folder of the run's own, so a program put in the folder the user runs the kit from never runs", { skip: (!h.hasFfmpeg && "needs ffmpeg") || (!posix && "the stand-ins are shell scripts") }, () => {
  // ".", an empty entry, and a relative one that leads from a folder of the
  // temp folder, where Chrome is asked and starts, to the folder the user
  // runs the kit from: only the whole folders of PATH keep that one out.
  const leads = [".", "", (start) => path.join("..", path.relative(os.tmpdir(), start))];
  for (const [n, lead] of leads.entries()) {
    const at = path.join(h.dir, `browser-path-${n}`);
    const start = path.join(at, "start");
    const bin = path.join(at, "bin");
    fs.mkdirSync(start, { recursive: true });
    fs.mkdirSync(bin, { recursive: true });
    const log = path.join(at, "ran.log");
    for (const folder of [start, bin]) fs.writeFileSync(path.join(folder, "kitprobe"), `#!/bin/sh\necho "kitprobe ${folder}" >> ${h.sq(log)}\n`, { mode: 0o755 });
    const chrome = path.join(at, "chrome");
    fs.writeFileSync(chrome, `#!/bin/sh\necho "chrome $(pwd -P)" >> ${h.sq(log)}\nkitprobe\ncase " $* " in *" --version "*) echo "Google Chrome 999.0.0.0"; exit 0;; esac\nexit 1\n`, { mode: 0o755 });
    const ffmpeg = spawnSync("sh", ["-c", "command -v ffmpeg"], { encoding: "utf8" }).stdout.trim();
    const video = h.video({ width: 360, height: 640, seconds: 1 });
    const words = h.write("browser-path.json", { words: h.evenWords("whole folders only", { start: 0.1, each: 0.25, gap: 0.05 }) });
    const first = typeof lead === "function" ? lead(start) : lead;
    const r = h.run([video, "--words", words, "--out", path.join(at, "out")], { cwd: start, env: { ...process.env, PATH: `${first}${path.delimiter}${bin}${path.delimiter}/usr/bin${path.delimiter}/bin`, CHROME_PATH: chrome, FFMPEG_PATH: ffmpeg } });
    assert.equal(r.status, 1, r.stdout);
    const ran = fs.readFileSync(log, "utf8").trim().split("\n");
    // Asked its version and started once each, each time in a folder of
    // the run's own, and each kitprobe it started was the one in PATH's
    // whole folder.
    const starts = ran.filter((line) => line.startsWith("chrome "));
    assert.equal(starts.length, 2, ran.join("\n"));
    for (const line of starts) assert.match(path.basename(line.slice(7)), /^easycaptionkit-(ask|chrome)-/, line);
    assert.deepEqual(ran.filter((line) => line.startsWith("kitprobe ")), [`kitprobe ${bin}`, `kitprobe ${bin}`], ran.join("\n"));
    // Nothing of the run is left: no out folder, no folder of its own.
    assert.deepEqual(fs.readdirSync(at).sort(), ["bin", "chrome", "ran.log", "start"]);
  }
});

test("a web address given where a run reads a file is told as an address from a start folder that would make its whole path too long, and a file that is read below a folder that is not there is told as not there, whatever its own name", { skip: !posix && "the paths here are Linux's" }, () => {
  const start = deep(path.join(h.dir, "address-start"), 3700);
  fs.mkdirSync(start, { recursive: true });
  const signed = `https://bucket.s3.amazonaws.com/${"part/".repeat(80)}demo.mp4?X-Amz-Signature=0123456789abcdef`;
  assert.ok(bytes(path.join(start, signed)) > PATH_MOST);
  for (const dry of [[], ["--dry-run"]]) {
    const r = h.run([signed, "--words", "w.json", "--out", path.join(h.dir, "address-out"), ...dry], { cwd: start });
    assert.deepEqual([r.status, r.stderr], [1, `easycaptionkit: Cannot read ${signed}: easycaptionkit reads files, not addresses, so download it first\n`]);
  }
  // A file that is there is a file, though a folder on its way is called
  // https:, and is held to what the system takes as any other is. It is made
  // and removed from there, as no whole path leads to it.
  const name = `https://example.com/${"d".repeat(190)}/${"d".repeat(190)}/demo.mp4`;
  const at = path.join(start, name);
  assert.ok(bytes(at) > PATH_MOST);
  const here = process.cwd();
  process.chdir(start);
  try {
    fs.mkdirSync(path.dirname(name), { recursive: true });
    fs.writeFileSync(name, "");
    for (const dry of [[], ["--dry-run"]]) {
      const r = h.run([name, "--words", "w.json", "--out", path.join(h.dir, "address-out"), ...dry], { cwd: start });
      assert.deepEqual([r.status, r.stderr.split("\n")[0]], [2, `easycaptionkit: ${past("The video", FILE, name).replace(`has ${bytes(name)}`, `has ${bytes(at)}`)}`]);
    }
  } finally {
    fs.rmSync("https:", { recursive: true, force: true });
    process.chdir(here);
  }
  // 256 bytes in 129 characters: past what this disk takes in a name, and no
  // name another disk could not take.
  if (takes(h.dir, nameOf(256))) return;
  const gone = path.join(h.dir, "not-mounted", nameOf(256));
  const words = h.write("not-mounted.json", { words: h.evenWords("one two") });
  for (const [args, said] of [[[gone, "--words", words], `Cannot read ${gone}: no such file`], [["subtitles", gone], `Cannot read ${gone}: no such file`]]) {
    const r = h.run([...args, "--out", path.join(h.dir, "not-mounted-out")]);
    assert.deepEqual([r.status, r.stderr], [1, `easycaptionkit: ${said}\n`]);
  }
  // The folder a run makes is made on that disk, with every name in it.
  const r = h.run(["subtitles", words, "--out", path.join(h.dir, "not-mounted", nameOf(256))]);
  assert.deepEqual([r.status, r.stderr], [1, `easycaptionkit: ${pastDisk("--out", nameOf(256))}\n`]);
});

// Chrome looks at the mode of the folder it makes for its socket, and ends as
// it starts where that is not the 700 it asked for.
test("a caption is drawn by Chrome with TMPDIR on an NTFS disk, which gives every folder the same mode, and nothing of the run stays there", { skip: NO_NTFS || (!h.hasFfmpeg && "needs ffmpeg") || (!findChrome() && "needs Chrome") }, (t) => {
  const root = path.join(h.dir, "ntfs-temp");
  const mount = ntfs(root);
  if (!mount) return t.skip("ntfs-3g could not mount the image here");
  try {
    const video = h.video({ width: 360, height: 640, seconds: 1 });
    const words = h.write("ntfs-temp.json", { words: h.evenWords("drawn there", { start: 0.1, each: 0.3, gap: 0.05 }) });
    const out = path.join(root, "out");
    const r = h.run([video, "--words", words, "--out", out, "--json"], { env: { ...process.env, TMPDIR: mount } });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(fs.readdirSync(out).sort(), OUTPUT_NAMES);
    assert.deepEqual(fs.readdirSync(mount), []);
  } finally {
    spawnSync("fusermount", ["-u", "-z", mount]);
  }
});
