"use strict";

// The letters whole runs draw: libass is given the look's own font files
// alone, one it cannot use stops the run before it draws, and the notes say
// where a variable file's letters come out thin; a line of Arabic runs from
// right to left; and descenders, accents and their outline, whose corners
// are round, stay inside the safe space.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { spawnSync } = require("node:child_process");
const { findChrome } = require("../skills/easycaptionkit/scripts/lib/chrome");
const { inkOf } = require("../skills/easycaptionkit/scripts/lib/places");
const h = require("./helpers");
const { out, caption, blackVideo } = require("./render-helpers");

// Chrome found the way the kit finds it.
const skip = (!h.hasFfmpeg && "needs ffmpeg") || (!findChrome() && "needs Chrome");

// The first and last rows of one frame that differ from a flat gray.
function rowsAt(file, t, width) {
  const run = spawnSync("ffmpeg", ["-hide_banner", "-v", "error", "-ss", t.toFixed(3), "-i", file, "-frames:v", "1", "-vf", "format=rgb24", "-f", "rawvideo", "-"], { maxBuffer: 1 << 28 });
  const px = run.stdout;
  let top = -1;
  let bottom = -1;
  for (let i = 0; i + 2 < px.length; i += 3) {
    if (Math.abs(px[i] - 128) + Math.abs(px[i + 1] - 128) + Math.abs(px[i + 2] - 128) < 40) continue;
    const y = Math.floor(i / 3 / width);
    if (top < 0) top = y;
    bottom = y;
  }
  return { top, bottom };
}

test("libass burns a fonts.css font that fonts.css calls otherwise than its file does, found by the name in the file, and where this ffmpeg's libass cannot open the file, the run stops before it draws and says so", { skip }, function () {
  if (!/ subtitles /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  // easyfontkit names a family as people write it, so InterVariable's file is Inter in fonts.css; here Inter's file is Kit Inter.
  const video = blackVideo("black-renamed.mp4", { width: 360, height: 640, seconds: 2 });
  const words = h.write("renamed.json", { words: h.evenWords("found by its own name", { start: 0.2 }) });
  const env = { env: h.onPath() };
  const takes = h.libassTakesWoff2();
  let kit = h.fontKit("kit-renamed", { family: "Kit Inter" });
  let folder = out("renamed-libass");
  let r = h.run([video, "--words", words, "--fonts", kit, "--libass", "--style", "line", "--out", folder], env);
  if (!takes) {
    // As on the hosted worker's static 9.0.2, whose libass drew Noto Sans in its place while the run named Inter.
    assert.equal(r.status, 1, r.stdout);
    assert.equal(r.stderr.split("\n").filter(Boolean).pop(), "easycaptionkit: This ffmpeg's libass cannot use files/inter-latin-400.woff2, a font file fonts.css gives for Kit Inter: it said \"Error opening memory font 'inter-latin-400.woff2'\". Give fonts.css the font as a TTF or OTF file, or, where this ffmpeg's FreeType reads no WOFF2, as in the static builds of BtbN's FFmpeg-Builds, set FFMPEG_PATH to an ffmpeg whose FreeType does. Where Chrome starts here, leave out --libass to have Chrome draw the captions");
    assert.doesNotMatch(r.stderr, /Drawing/);
    assert.equal(r.stdout, "");
    assert.equal(fs.existsSync(folder), false);
    // The same font as a TrueType file, which that libass opens, is burned.
    kit = h.fontKit("kit-renamed-ttf", { family: "Kit Inter", ttf: true });
    folder = out("renamed-libass-ttf");
    r = h.run([video, "--words", words, "--fonts", kit, "--libass", "--style", "line", "--out", folder], env);
  }
  const file = takes ? "inter-latin-400.woff2" : "inter-latin-400.ttf";
  assert.equal(r.status, 0, r.stderr);
  const ass = path.join(folder, "captions.ass");
  assert.match(fs.readFileSync(ass, "utf8"), /^Style: Caption,Inter,/m);
  assert.match(r.stdout, /Font {6}Kit Inter 400 from fonts\.css, which captions\.ass names Inter, as its file does\n/);
  assert.match(fs.readFileSync(path.join(folder, "CAPTIONS.md"), "utf8"), new RegExp(`- Font: Kit Inter 400, from fonts\\.css \\(files/${file.replace(/\./g, "\\.")}\\)\\.\\n {2}captions\\.ass names it Inter, the family name in its file, which libass and the players that read ASS find a font by\\.\\n`));
  // libass, given the kit's folder, takes the kit's file for that name, not a font of this machine's. The paths go into
  // the filter graph escaped as the kit escapes them, whatever the temporary folder's name holds.
  const { filterPath } = require("../skills/easycaptionkit/scripts/lib/ffmpeg");
  const log = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "debug", "-f", "lavfi", "-i", "color=c=black:s=360x640:r=4:d=2", "-vf", `subtitles=filename=${filterPath(ass)}:fontsdir=${filterPath(path.join(kit, "files"))}`, "-f", "null", "-"], { encoding: "utf8" }).stderr;
  const picked = /fontselect: \(([^)]*)\) -> ([^,]*),/.exec(log);
  assert.ok(picked, "libass chose a font");
  assert.deepEqual([picked[1], picked[2]], ["Inter, 400, 0", "Inter-Regular"]);
});

test("libass is given a fonts folder of the look's own font files alone, not the folder of fonts.css, whose every other file it would read into memory", { skip: !h.hasFfmpeg ? "needs ffmpeg" : process.platform === "win32" && "needs a shell script for ffmpeg" }, function () {
  if (!/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  // A fonts.css made elsewhere, next to its font and another big file. Its font is the WOFF2 file a site serves, or the
  // same font as a TrueType file where this ffmpeg's libass opens no WOFF2 file, as on the hosted worker's 9.0.2.
  const ttf = !h.libassTakesWoff2();
  const file = ttf ? "inter-latin-400.ttf" : "inter-latin-400.woff2";
  const kit = h.fontKit("kit-crowded", { ttf });
  fs.writeFileSync(path.join(kit, "files", "recording.mov"), Buffer.alloc(1 << 20));
  // An ffmpeg that lists the folder each ass filter is given as its fonts folder, as the burn runs, and notes each run
  // at -loglevel warning, the one that asks libass which font files it opens. The folder is read from the filter as
  // ffmpeg reads it, one level of backslashes off for the graph and one for the filter's options, so a temporary
  // folder whose name holds a space, a quote or a colon is read whole; every path goes into the script in single quotes.
  const real = spawnSync("sh", ["-c", "command -v ffmpeg"], { encoding: "utf8" }).stdout.trim();
  const fake = path.join(h.dir, "fontsdir-bin", "ffmpeg");
  const lister = path.join(h.dir, "fontsdir-bin", "list.js");
  const listed = path.join(h.dir, "fontsdir-bin", "listed");
  const asked = path.join(h.dir, "fontsdir-bin", "asked");
  const { sq } = h;
  fs.mkdirSync(path.dirname(fake), { recursive: true });
  fs.writeFileSync(lister, `"use strict";\nconst fs = require("node:fs");\nconst token = (s, stops) => {\n  let out = "";\n  let i = 0;\n  for (; i < s.length && !stops.includes(s[i]); i++) out += s[i] === "\\\\" && i + 1 < s.length ? s[++i] : s[i];\n  return [out, s.slice(i)];\n};\nfor (const a of process.argv.slice(2)) {\n  const at = a.indexOf("ass=filename=");\n  if (at < 0) continue;\n  let [rest] = token(a.slice(at + 4), "[],;");\n  while (rest) {\n    const [pair, after] = token(rest, ":");\n    if (pair.startsWith("fontsdir=")) for (const name of fs.readdirSync(pair.slice(9)).sort()) console.log(name);\n    rest = after.slice(1);\n  }\n}\n`);
  fs.writeFileSync(fake, `#!/bin/sh\n${sq(process.execPath)} ${sq(lister)} "$@" >> ${sq(listed)}\nfor a in "$@"; do\n  if [ "$a" = warning ]; then echo asked >> ${sq(asked)}; fi\ndone\nexec ${sq(real)} "$@"\n`, { mode: 0o755 });
  const words = h.write("crowded.json", { words: h.evenWords("only the fonts", { start: 0.2 }) });
  const env = { env: h.onPath({ FFMPEG_PATH: fake, CHROME_PATH: "/nonexistent/chrome" }) };
  // libass is asked once whether it opens them, then given the same folder for the burn.
  caption([blackVideo("black-crowded.mp4", { width: 360, height: 640, seconds: 2 }), "--words", words, "--fonts", kit, "--libass", "--out", out("crowded")], env);
  assert.equal(fs.readFileSync(listed, "utf8"), `${file}\n`.repeat(2));
  assert.equal(fs.readFileSync(asked, "utf8"), "asked\n");
  // CAPTIONS.md still gives the kit's own folder, where the font stays.
  assert.match(fs.readFileSync(path.join(out("crowded"), "CAPTIONS.md"), "utf8"), /fontsdir=/);
  // A run whose font is the machine's gives libass no folder, and asks it nothing.
  caption([blackVideo("black-crowded.mp4", { width: 360, height: 640, seconds: 2 }), "--words", words, "--libass", "--out", out("crowded-machine")], env);
  assert.equal(fs.readFileSync(asked, "utf8"), "asked\n");
  // A fonts.css that names that recording for one face, and for another a file past 64 MB that starts as a WOFF2 file
  // does: neither is a font the kit's measuring takes, and neither goes in the folder libass reads whole.
  const named = h.fontKit("kit-named", { ttf });
  fs.writeFileSync(path.join(named, "files", "recording.mov"), Buffer.alloc(1 << 20));
  const huge = path.join(named, "files", "huge.woff2");
  fs.writeFileSync(huge, "wOF2");
  fs.truncateSync(huge, 65 * 1024 * 1024);
  fs.appendFileSync(path.join(named, "fonts.css"), `@font-face {\n  font-family: "Inter";\n  src: url("files/recording.mov") format("woff2");\n  font-weight: 400;\n  font-style: italic;\n}\n\n@font-face {\n  font-family: "Inter";\n  src: url("files/huge.woff2") format("woff2");\n  font-weight: 700;\n  font-style: italic;\n}\n`);
  fs.rmSync(listed, { force: true });
  const c = caption([blackVideo("black-crowded.mp4", { width: 360, height: 640, seconds: 2 }), "--words", words, "--fonts", named, "--libass", "--out", out("named")], env);
  assert.deepEqual(c.look.files, [`files/${file}`, "files/recording.mov", "files/huge.woff2"]);
  assert.equal(fs.readFileSync(listed, "utf8"), `${file}\n`.repeat(2));
});

test("a font file of fonts.css that libass cannot open, of the weight and style captions.ass sets its letters in, stops a --libass run before it draws, whatever letters its unicode-range holds, with each such file as fonts.css names it, a name that starts with a dot or holds a line break too, what libass said and what to do, and one of another weight or style stops nothing", { skip: !h.hasFfmpeg && "needs ffmpeg" }, function () {
  if (!/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  const video = blackVideo("black-unopened.mp4", { width: 360, height: 640, seconds: 2 });
  const words = h.write("unopened.json", { words: h.evenWords("not in that font", { start: 0.2 }) });
  const env = { env: h.onPath({ CHROME_PATH: "/nonexistent/chrome" }) };
  const noFont = (head) => Buffer.concat([Buffer.from(head), Buffer.alloc(60)]);
  const face = (file, weight, style, range = "") => `@font-face {\n  font-family: "Inter";\n  src: url("files/${file}") format("woff2");\n  font-weight: ${weight};\n  font-style: ${style};\n${range ? `  unicode-range: ${range};\n` : ""}}\n`;
  // Next to Inter's 400, the bold the captions are drawn in, as two files that split the letters between them and are
  // no fonts: one that starts as WOFF2, by a name libass passes over in a folder, and one that starts as TrueType, by a
  // name with a line break, which would cut libass's line in two; and an italic that is no font either.
  const kit = h.fontKit("kit-unopened");
  fs.writeFileSync(path.join(kit, "files", ".bold.woff2"), noFont("wOF2"));
  fs.writeFileSync(path.join(kit, "files", "cut\nshort.ttf"), noFont([0, 1, 0, 0]));
  fs.writeFileSync(path.join(kit, "files", "cut-italic.ttf"), noFont([0, 1, 0, 0]));
  fs.appendFileSync(path.join(kit, "fonts.css"), face(".bold.woff2", 700, "normal", "U+0000-00FF") + face("cut%0Ashort.ttf", 700, "normal", "U+0100-024F") + face("cut-italic.ttf", 400, "italic"));
  const r = h.run([video, "--words", words, "--fonts", kit, "--libass", "--out", out("unopened"), "--json"], env);
  assert.equal(r.status, 1, r.stdout);
  // The bold's two files, on every ffmpeg: not Inter's 400, which a libass that opens no WOFF2 file cannot open either,
  // nor the italic. libass named them by the names the run gave them in its folder, font.woff2 and font.ttf, which are
  // no files of the user's, so its words are not given.
  const message = "This ffmpeg's libass cannot use files/.bold.woff2 and files/cut short.ttf, font files fonts.css gives for Inter. Give fonts.css the font as a TTF or OTF file, or, where this ffmpeg's FreeType reads no WOFF2, as in the static builds of BtbN's FFmpeg-Builds, set FFMPEG_PATH to an ffmpeg whose FreeType does. Where Chrome starts here, leave out --libass to have Chrome draw the captions";
  assert.deepEqual(JSON.parse(r.stdout), { ok: false, error: message });
  assert.equal(r.stderr, `easycaptionkit: ${message}\n`);
  assert.equal(fs.existsSync(out("unopened")), false);
  // A file libass cannot open that is no WOFF2 file is no question of which files ffmpeg's FreeType reads.
  const cut = h.fontKit("kit-cut");
  fs.writeFileSync(path.join(cut, "files", "cut.ttf"), noFont([0, 1, 0, 0]));
  fs.writeFileSync(path.join(cut, "fonts.css"), face("cut.ttf", 700, "normal"));
  const c = h.run([video, "--words", words, "--fonts", cut, "--libass", "--out", out("cut-font")], env);
  assert.equal(c.status, 1, c.stdout);
  assert.equal(c.stderr.split("\n").filter(Boolean).pop(), "easycaptionkit: This ffmpeg's libass cannot use files/cut.ttf, a font file fonts.css gives for Inter: it said \"Error opening memory font 'cut.ttf'\". Give fonts.css a file of the font that libass can use. Where Chrome starts here, leave out --libass to have Chrome draw the captions");
  assert.equal(fs.existsSync(out("cut-font")), false);
  // Past three files, how many more, as for a family a site splits into a file for each set of letters; libass's words
  // for the first that went to it by its own name. Each of the four is named, though only the range of .a.woff2 holds
  // letters of these words.
  const many = h.fontKit("kit-many");
  const ranges = ["U+0000-007F", "U+0080-00FF", "U+0100-017F", "U+0180-024F"];
  ["files/.a.woff2", "files/b.woff2", "files/c.woff2", "files/d.woff2"].forEach((name, n) => {
    fs.writeFileSync(path.join(many, name), noFont("wOF2"));
    fs.appendFileSync(path.join(many, "fonts.css"), face(name.slice(6), 700, "normal", ranges[n]));
  });
  const m = h.run([video, "--words", words, "--fonts", many, "--libass", "--out", out("many-cut")], env);
  assert.equal(m.status, 1, m.stdout);
  assert.equal(m.stderr.split("\n").filter(Boolean).pop(), "easycaptionkit: This ffmpeg's libass cannot use files/.a.woff2, files/b.woff2, files/c.woff2 and 1 more, font files fonts.css gives for Inter: it said \"Error opening memory font 'b.woff2'\". Give fonts.css the font as a TTF or OTF file, or, where this ffmpeg's FreeType reads no WOFF2, as in the static builds of BtbN's FFmpeg-Builds, set FFMPEG_PATH to an ffmpeg whose FreeType does. Where Chrome starts here, leave out --libass to have Chrome draw the captions");
  assert.equal(fs.existsSync(out("many-cut")), false);
  // A family split by unicode-range as a site splits it: the Latin letters in the TrueType file, which every libass
  // opens, and the Cyrillic ones in a file cut short. The words hold no Cyrillic letter, and the run stops all the same.
  const split = h.fontKit("kit-split-cut", { ttf: true });
  fs.writeFileSync(path.join(split, "files", "cut-cyrillic.ttf"), noFont([0, 1, 0, 0]));
  fs.writeFileSync(path.join(split, "fonts.css"), face("cut-cyrillic.ttf", 400, "normal", "U+0400-045F") + face("inter-latin-400.ttf", 400, "normal", "U+0000-00FF"));
  const s = h.run([video, "--words", words, "--fonts", split, "--libass", "--style", "line", "--out", out("split-cut")], env);
  assert.equal(s.status, 1, s.stdout);
  assert.equal(s.stderr.split("\n").filter(Boolean).pop(), "easycaptionkit: This ffmpeg's libass cannot use files/cut-cyrillic.ttf, a font file fonts.css gives for Inter: it said \"Error opening memory font 'cut-cyrillic.ttf'\". Give fonts.css a file of the font that libass can use. Where Chrome starts here, leave out --libass to have Chrome draw the captions");
  assert.equal(fs.existsSync(out("split-cut")), false);
  // The italic alone beside Inter's 400, which draws the captions, stops nothing: the run burns that 400, the WOFF2 file
  // a site serves, or the same font as a TrueType file where this ffmpeg's libass opens no WOFF2 file.
  const italic = h.fontKit("kit-italic-cut", { ttf: !h.libassTakesWoff2() });
  fs.writeFileSync(path.join(italic, "files", "cut-italic.ttf"), noFont([0, 1, 0, 0]));
  fs.appendFileSync(path.join(italic, "fonts.css"), face("cut-italic.ttf", 400, "italic"));
  const i = h.run([video, "--words", words, "--fonts", italic, "--libass", "--style", "line", "--out", out("italic-cut")], env);
  assert.equal(i.status, 0, i.stderr);
  assert.match(i.stdout, /\n {2}Font {6}Inter 400 from fonts\.css\n/);
});

test("a font file of fonts.css that libass opens and cannot use, as one with no names, or that easycaptionkit does not give libass, as one past 64 MB or one that is no font, stops a --libass run before it draws, where the run named the fonts.css font while libass drew another", { skip: !h.hasFfmpeg && "needs ffmpeg" }, function () {
  if (!/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  const video = blackVideo("black-unusable.mp4", { width: 360, height: 640, seconds: 2 });
  const words = h.write("unusable.json", { words: h.evenWords("in no such font", { start: 0.2 }) });
  const env = { env: h.onPath({ CHROME_PATH: "/nonexistent/chrome" }) };
  const kitWith = (name, file, bytes) => {
    const kit = h.fontKit(name, { family: "Kitfont", ttf: true });
    fs.writeFileSync(path.join(kit, "files", file), bytes);
    fs.writeFileSync(path.join(kit, "fonts.css"), `@font-face {\n  font-family: "Kitfont";\n  src: url("files/${file}") format("truetype");\n  font-weight: 400;\n  font-style: normal;\n}\n`);
    return kit;
  };
  const stopped = (kit, folder) => {
    const r = h.run([video, "--words", words, "--fonts", kit, "--libass", "--style", "line", "--out", out(folder)], env);
    assert.equal(r.status, 1, r.stdout);
    assert.doesNotMatch(r.stderr, /Drawing/);
    assert.equal(fs.existsSync(out(folder)), false);
    return r.stderr.split("\n").filter(Boolean).pop();
  };
  // Inter's TrueType file with its name table emptied: every libass opens it, says it cannot read its names, and passes
  // over it, so it drew Noto Sans for Kitfont.
  const ttf = fs.readFileSync(path.join(h.FIXTURES, "inter-latin-400.ttf"));
  const nameless = Buffer.from(ttf);
  for (let i = 0; i < nameless.readUInt16BE(4); i++) if (nameless.toString("latin1", 12 + i * 16, 16 + i * 16) === "name") nameless.writeUInt16BE(0, nameless.readUInt32BE(20 + i * 16) + 2);
  assert.equal(stopped(kitWith("kit-nameless", "nameless.ttf", nameless), "nameless"), "easycaptionkit: This ffmpeg's libass cannot use files/nameless.ttf, a font file fonts.css gives for Kitfont: it said \"Error getting metadata for embedded font 'nameless.ttf'\". Give fonts.css a file of the font that libass can use. Where Chrome starts here, leave out --libass to have Chrome draw the captions");
  // The same file past 64 MB, which easycaptionkit reads no font from and does not give libass, and a file that does not
  // start as a font file does.
  const huge = kitWith("kit-huge", "huge.ttf", ttf);
  fs.truncateSync(path.join(huge, "files", "huge.ttf"), 65 * 1024 * 1024);
  assert.equal(stopped(huge, "huge"), "easycaptionkit: libass cannot be given files/huge.ttf, a font file fonts.css gives for Kitfont: it is past 64 MB, and easycaptionkit gives libass no such file. Give fonts.css another file of the font. Where Chrome starts here, leave out --libass to have Chrome draw the captions");
  assert.equal(stopped(kitWith("kit-movie", "movie.ttf", Buffer.alloc(4096)), "movie"), "easycaptionkit: libass cannot be given files/movie.ttf, a font file fonts.css gives for Kitfont: it does not start as a font file does, and easycaptionkit gives libass no such file. Give fonts.css another file of the font. Where Chrome starts here, leave out --libass to have Chrome draw the captions");
  // A font file this user may not read.
  if (process.getuid && process.getuid() !== 0) {
    const locked = kitWith("kit-locked", "locked.ttf", ttf);
    fs.chmodSync(path.join(locked, "files", "locked.ttf"), 0o000);
    try {
      assert.equal(stopped(locked, "locked"), "easycaptionkit: libass cannot be given files/locked.ttf, a font file fonts.css gives for Kitfont: it cannot be read, and easycaptionkit gives libass no such file. Give fonts.css another file of the font. Where Chrome starts here, leave out --libass to have Chrome draw the captions");
    } finally {
      fs.chmodSync(path.join(locked, "files", "locked.ttf"), 0o644);
    }
  }
});

test("a font file of fonts.css that cannot be copied into the run's own fonts folder for libass, as on a full disk, stops a --libass run with what the system said, and the out folder is as it was", { skip: !h.hasFfmpeg ? "needs ffmpeg" : process.platform !== "linux" && "needs unshare" }, function () {
  if (!/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  // The out folder on a file system of 600 KB of its own, mounted in a mount namespace of its own, where the run is root
  // of a user namespace. No link to the font file in the test's own folder can be made from there, so the run copies
  // it, and a copy of 2 MB does not fit.
  const mount = out("full-disk");
  fs.mkdirSync(mount, { recursive: true });
  const script = 'mount -t tmpfs -o size=600k tmpfs "$1" || exit 99; place=$1; list=$2; shift 2; "$@"; s=$?; ls -A "$place" > "$list"; exit $s';
  if (spawnSync("unshare", ["-rm", "sh", "-c", script, "sh", mount, out("full-disk.check"), "true"], { encoding: "utf8" }).status !== 0) return this.skip("needs unshare to mount a file system of its own");
  const video = blackVideo("black-full.mp4", { width: 360, height: 640, seconds: 2 });
  const words = h.write("full.json", { words: h.evenWords("no room for it", { start: 0.2 }) });
  // Inter's TrueType file with 2 MB of zeros after it, which is Inter all the same.
  const kit = h.fontKit("kit-full", { ttf: true });
  fs.writeFileSync(path.join(kit, "files", "inter-big.ttf"), Buffer.concat([fs.readFileSync(path.join(h.FIXTURES, "inter-latin-400.ttf")), Buffer.alloc(2 * 1024 * 1024)]));
  fs.writeFileSync(path.join(kit, "fonts.css"), '@font-face {\n  font-family: "Inter";\n  src: url("files/inter-big.ttf") format("truetype");\n  font-weight: 400;\n  font-style: normal;\n}\n');
  const list = out("full-disk.list");
  const r = spawnSync("unshare", ["-rm", "sh", "-c", script, "sh", mount, list, process.execPath, h.CLI, video, "--words", words, "--fonts", kit, "--libass", "--style", "line", "--out", path.join(mount, "out")], { encoding: "utf8", timeout: 600_000, env: h.onPath({ CHROME_PATH: "/nonexistent/chrome" }) });
  assert.equal(r.status, 1, r.stdout);
  const last = r.stderr.split("\n").filter(Boolean).pop();
  assert.ok(last.startsWith(`easycaptionkit: ENOSPC: no space left on device, copyfile '${path.resolve(kit, "files", "inter-big.ttf")}' -> '${path.resolve(mount, "out")}${path.sep}`), last);
  assert.doesNotMatch(r.stderr, /Drawing/);
  // Nothing of the run is left on that file system.
  assert.equal(fs.readFileSync(list, "utf8"), "");
});

test("an ffmpeg that fails or is stopped when libass is asked whether it can use the font files of fonts.css stops the run with how it ended, where the run burned and named the kit's font, and one stopped by SIGKILL is told to run fewer jobs at once alone, as that call reads no video", { skip: !h.hasFfmpeg ? "needs ffmpeg" : process.platform === "win32" && "needs a shell script for ffmpeg" }, function () {
  if (!/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  const video = blackVideo("black-asked.mp4", { width: 360, height: 640, seconds: 2 });
  const words = h.write("asked.json", { words: h.evenWords("asked and stopped", { start: 0.2 }) });
  const kit = h.fontKit("kit-asked");
  // ffmpeg as it is, but when libass is asked at -loglevel warning: one stopped by SIGKILL, as the system stops a program
  // when memory runs out, and one built without its lavfi device, which fails before its filter starts. Neither names a
  // font file libass could not open. The call reads a small color source and the font files, so a smaller video would
  // change nothing for it.
  const real = spawnSync("sh", ["-c", "command -v ffmpeg"], { encoding: "utf8" }).stdout.trim();
  const stand = (name, then) => {
    const file = path.join(h.dir, "asked-bin", name, "ffmpeg");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `#!/bin/sh\nfor a in "$@"; do\n  if [ "$a" = warning ]; then ${then}; fi\ndone\nexec ${h.sq(real)} "$@"\n`, { mode: 0o755 });
    return file;
  };
  for (const [ffmpeg, why] of [
    [stand("killed", "kill -KILL $$"), "it was stopped by SIGKILL, as the system stops a program when memory runs out. Run again with fewer jobs at once"],
    [stand("failed", "echo \"Unknown input format: 'lavfi'\" >&2; exit 1"), "Unknown input format: 'lavfi'"],
  ]) {
    const folder = out(`asked-${path.basename(path.dirname(ffmpeg))}`);
    const r = h.run([video, "--words", words, "--fonts", kit, "--libass", "--style", "line", "--out", folder], { env: h.onPath({ FFMPEG_PATH: ffmpeg, CHROME_PATH: "/nonexistent/chrome" }) });
    assert.equal(r.status, 1, r.stdout);
    assert.equal(r.stderr.split("\n").filter(Boolean).pop(), `easycaptionkit: ffmpeg failed when asked whether libass can use the font files of fonts.css: ${why}`);
    assert.doesNotMatch(r.stderr, /Drawing/);
    assert.equal(fs.existsSync(folder), false);
  }
});

test("libass says a variable file's letters are thin only where that file draws letters, and the summary names the fonts captions.ass sets the others in", { skip: !h.hasFfmpeg ? "needs ffmpeg" : process.platform !== "linux" && "needs fontconfig" }, function () {
  if (!/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  // Inter's file, given in fonts.css as one of the weights 100 to 900: the WOFF2 file a site serves, or the same font as a
  // TrueType file where this ffmpeg's libass opens no WOFF2 file, as on the hosted worker's 9.0.2.
  const ttf = !h.libassTakesWoff2();
  const kit = h.fontKit("kit-variable", { ttf });
  fs.writeFileSync(path.join(kit, "fonts.css"), fs.readFileSync(path.join(kit, "fonts.css"), "utf8").replace("font-weight: 400;", "font-weight: 100 900;"));
  const video = blackVideo("black-variable.mp4", { width: 360, height: 640, seconds: 2 });
  const env = { env: h.onPath({ CHROME_PATH: "/nonexistent/chrome" }) };
  const thin = /a file of the weights 100 to 900|default weight/;
  const latin = h.run([video, "--words", h.write("variable-latin.json", { words: h.evenWords("thin letters here", { start: 0.2 }) }), "--fonts", kit, "--libass", "--style", "line", "--out", out("variable-latin")], env);
  assert.equal(latin.status, 0, latin.stderr);
  assert.match(latin.stdout, new RegExp(`\\n {2}Note {6}libass draws Inter from files/inter-latin-400\\.${ttf ? "ttf" : "woff2"}, a file of the weights 100 to 900, at that file's default weight, not at 700`));
  // Japanese has no letter in Inter's file, so libass is not asked about it: the WOFF2 file a site serves is burned on
  // every ffmpeg, where a libass that opens no WOFF2 file stopped the run, which drew no letter with it.
  const woff2 = ttf ? h.fontKit("kit-variable-woff2") : kit;
  fs.writeFileSync(path.join(woff2, "fonts.css"), fs.readFileSync(path.join(woff2, "fonts.css"), "utf8").replace("font-weight: 400;", "font-weight: 100 900;"));
  const kana = h.run([video, "--words", h.write("variable-kana.json", [{ text: "こんにちは", start: 0.2, end: 1.5 }]), "--fonts", woff2, "--libass", "--style", "line", "--out", out("variable-kana")], env);
  assert.equal(kana.status, 0, kana.stderr);
  assert.doesNotMatch(kana.stdout + fs.readFileSync(path.join(out("variable-kana"), "CAPTIONS.md"), "utf8"), thin);
  const facts = JSON.parse(fs.readFileSync(path.join(out("variable-kana"), "captions.json"), "utf8"));
  assert.equal(facts.drawnWith, "libass");
  const set = /\n {2}Font {6}Inter 700 from fonts\.css(.*)\n/.exec(kana.stdout);
  assert.ok(set, kana.stdout);
  // Where this machine has a font for them, the summary names it.
  if (/\\fn/.test(fs.readFileSync(path.join(out("variable-kana"), "captions.ass"), "utf8"))) assert.match(set[1], /^, which has none of these letters: captions\.ass sets them in /);
});

test("libass lays out a line of Arabic from right to left, as Chrome does, so its full stop is at the left end", { skip: !h.hasFfmpeg && "needs ffmpeg" }, function () {
  if (!/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  const { libassFilter } = require("../skills/easycaptionkit/scripts/lib/ffmpeg");
  const video = blackVideo("black-rtl.mp4", { width: 1080, height: 1920, seconds: 2 });
  // The captions.ass of a subtitles run, burned on the black video as the kit burns it: the
  // Style line, and where the white of the letters is on the frame, from the left.
  const burned = (name, text) => {
    const folder = out(`rtl-${name}`);
    const r = h.run(["subtitles", h.write(`rtl-${name}.json`, [{ text, start: 0.2, end: 1.8 }]), "--video", video, "--style", "line", "--out", folder]);
    assert.equal(r.status, 0, r.stderr);
    const ass = path.join(folder, "captions.ass");
    const gray = spawnSync("ffmpeg", ["-hide_banner", "-v", "error", "-i", video, "-ss", "1", "-frames:v", "1", "-vf", `${libassFilter(ass)},format=gray`, "-f", "rawvideo", "-"], { maxBuffer: 1 << 24 }).stdout;
    let sum = 0;
    let count = 0;
    for (let i = 0; i < gray.length; i++) {
      if (gray[i] < 128) continue;
      sum += i % 1080;
      count++;
    }
    assert.ok(count > 0, `${name}: libass drew no letter`);
    return { style: /^Style: .*$/m.exec(fs.readFileSync(ass, "utf8"))[0], x: sum / count };
  };
  const stop = burned("stop", "منتجنا الجديد.");
  const none = burned("none", "منتجنا الجديد");
  // libass takes each line's direction from its first letter only with the Encoding -1.
  assert.match(stop.style, /,-1$/);
  // The line is centered: a full stop at its left end moves the letters to the right.
  assert.ok(stop.x - none.x > 2, `the letters moved ${(stop.x - none.x).toFixed(1)} px, so the full stop is at the ${stop.x > none.x ? "left" : "right"} end`);
  // Latin captions keep the Encoding VSFilter reads as the default character set.
  assert.match(burned("latin", "Launch day.").style, /,1$/);
});

test("descenders and accents, with the outline and its shadow or the box, stay inside the safe space at the bottom and at the top", { skip }, () => {
  const gray = out("gray-vertical.mp4");
  if (!fs.existsSync(gray)) h.ffmpeg(["-f", "lavfi", "-i", "color=c=0x808080:s=1080x1920:r=25:d=3", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", gray]);
  const low = h.write("descenders.json", { words: h.evenWords("Jumpy gypsy pugs jog quietly", { start: 0.2, each: 0.4, gap: 0.1 }) });
  const high = h.write("accents.json", { words: h.evenWords("ÉÅÖ ŻÓŁĆ Ñandú Ångström", { start: 0.2, each: 0.4, gap: 0.1 }) });
  const libass = / subtitles /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout);
  const runs = [
    ["low", low, []],
    ["low-12", low, ["--size", "12", "--style", "line"]],
    ["low-box", low, ["--size", "12", "--style", "line", "--box"]],
    ["high-top", high, ["--size", "12", "--style", "line", "--position", "top"]],
    ...(libass ? [["low-libass", low, ["--style", "line", "--libass"]], ["high-libass", high, ["--size", "12", "--style", "line", "--position", "top", "--libass"]]] : []),
  ];
  for (const [name, words, args] of runs) {
    const folder = out(`edges-${name}`);
    const c = caption([gray, "--words", words, "--out", folder, ...args]);
    const safe = c.layout.safe;
    for (const cue of c.cues) {
      const { top, bottom } = rowsAt(path.join(folder, "captioned.mp4"), (cue.start + cue.end) / 2, 1080);
      if (bottom < 0) continue;
      assert.ok(bottom <= 1920 - safe.bottom - 1, `${name}, "${cue.text}": caption pixels down to row ${bottom}, the safe space ends at row ${1920 - safe.bottom - 1}`);
      assert.ok(top >= safe.top, `${name}, "${cue.text}": caption pixels from row ${top}, the safe space starts at row ${safe.top}`);
    }
  }
});

test("the outline has round corners: no point sticks out under a V", { skip }, () => {
  const gray = out("gray-vertical.mp4");
  if (!fs.existsSync(gray)) h.ffmpeg(["-f", "lavfi", "-i", "color=c=0x808080:s=1080x1920:r=25:d=3", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", gray]);
  const folder = out("round-outline");
  const c = caption([gray, "--words", h.write("vee.json", { words: [{ word: "VVV", start: 0.5, end: 2.5 }] }), "--style", "word", "--size", "20", "--out", folder]);
  const stroke = inkOf(c.layout.fontPx, { style: "word" }).stroke;
  const run = spawnSync("ffmpeg", ["-hide_banner", "-v", "error", "-ss", "1.5", "-i", path.join(folder, "captioned.mp4"), "-frames:v", "1", "-vf", "format=rgb24", "-f", "rawvideo", "-"], { maxBuffer: 1 << 28 });
  // The lowest bright pixel (the letters, lit yellow) and the lowest near
  // black one (the outline).
  let white = -1;
  let black = -1;
  for (let i = 0; i + 2 < run.stdout.length; i += 3) {
    const y = Math.floor(i / 3 / 1080);
    const [r, g, b] = [run.stdout[i], run.stdout[i + 1], run.stdout[i + 2]];
    if (r > 200 && g > 170) white = Math.max(white, y);
    if (r < 25 && g < 25 && b < 25) black = Math.max(black, y);
  }
  assert.ok(white > 0 && black > white, `letters to ${white}, outline to ${black}`);
  assert.ok(black - white <= stroke * 1.4 + 2, `the outline reaches ${black - white} px under the letters, its stroke is ${stroke} px`);
});
