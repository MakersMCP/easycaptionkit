"use strict";

// The train's escape rule (the lead, 2026-12-16; kit lessons 3.18): every
// text from outside that easycaptionkit prints or writes into a report has
// its C0, C1 and DEL control characters and the bidi and invisible
// characters 3.18 lists escaped or dropped where it is printed or
// reported, each format in its own way: on a terminal as ?, in JSON as
// \u escapes, in CAPTIONS.md as a space or ?, in the subtitle files left
// out of the words and their names. CSI, OSC 52 (a clipboard write), OSC
// 0 (a window title), the 8-bit C1 forms, DEL, NEL and U+202E go through
// every field the kit prints from outside: the words' text, the names of
// the video, the words file, the out folders, the brand and font kits, a
// font file and launch-film's timeline next to the video, the fonts'
// families and license facts in brand.json, fonts.css and fonts.json, a
// font asked for by name and the one this machine gives for it, a style,
// a place and an option of the command line or the parameters. None of
// them is found raw in stdout, stderr or any file a run writes.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { spawnSync } = require("node:child_process");
const h = require("./helpers");
const { findChrome } = require("../skills/easycaptionkit/scripts/lib/chrome");

// The hostile set, each piece between letters of its own, so a leak is
// found in any file, a picture's or a video's bytes too. A piece is four
// bytes or more: three of them stood by chance in the sheet.png that Ubuntu
// 24.04's ffmpeg draws (GitHub, 2026-12-22).
const H = "Q\u{1b}[31mR\u{1b}[2JS\u{1b}]52;c;cHduZWQ=\u{7}T\u{1b}]0;title\u{7}U\u{9b}31mV\u{9d}0;t\u{9c}WD\u{7f}LX\u{85}Y\u{202e}Z";
// The same without C0, DEL, ; and angle brackets, for the names of fonts,
// which take none of them.
const H2 = "U\u{9b}31mV\u{9d}0t\u{9c}W\u{85}Y\u{202e}Z";
const PIECES = ["Q\u{1b}[31mR", "R\u{1b}[2JS", "S\u{1b}]52;c;cHduZWQ=\u{7}T", "T\u{1b}]0;title\u{7}U", "U\u{9b}31mV", "V\u{9d}0", "t\u{9c}W", "D\u{7f}LX", "X\u{85}Y", "Y\u{202e}Z"].map((piece) => Buffer.from(piece, "utf8"));
// What no text the kit writes holds: C0 but the tab and the line feed, DEL,
// C1, and the bidi and invisible characters of 3.18.
const RAW = /[\u{0}-\u{8}\u{b}-\u{1f}\u{7f}-\u{9f}\u{ad}\u{61c}\u{200b}\u{200e}\u{200f}\u{2028}-\u{202e}\u{2060}-\u{2069}\u{feff}\u{e0000}-\u{e007f}]/u;
const TEXT = /\.(?:md|json|srt|vtt|ass|txt|css|html)$/i;

// Where text holds a character of RAW, with the code point and the letters around it escaped, so a leak's place
// is named without sending it to the log.
function rawIn(text) {
  const m = RAW.exec(text);
  if (!m) return "";
  const at = m.index;
  const around = JSON.stringify(text.slice(Math.max(0, at - 20), at + 20)).replace(/[^\x20-\x7e]/g, (c) => `\\u{${c.codePointAt(0).toString(16)}}`);
  return `U+${m[0].codePointAt(0).toString(16).padStart(4, "0")} at ${at}: ${around}`;
}

// Every file under a folder, and the leaks in each: a text file by RAW, any other by the pieces of the set.
function leaksUnder(folder, label) {
  const found = [];
  for (const name of fs.readdirSync(folder, { recursive: true })) {
    const file = path.join(folder, String(name));
    const stat = fs.lstatSync(file);
    const shown = `${label}/${rawIn(String(name)) ? `(a name holding ${rawIn(String(name))})` : name}`;
    if (rawIn(String(name)) && !String(name).includes(H) && !String(name).includes(H2)) found.push(`${label}: a name the run made holds ${rawIn(String(name))}`);
    if (!stat.isFile()) continue;
    const bytes = fs.readFileSync(file);
    if (TEXT.test(file)) {
      const leak = rawIn(bytes.toString("utf8"));
      if (leak) found.push(`${shown}: ${leak}`);
    } else {
      for (const piece of PIECES) if (bytes.includes(piece)) found.push(`${shown}: ${JSON.stringify(piece.toString("utf8")).replace(/[^\x20-\x7e]/g, "?")}`);
    }
  }
  return found;
}

const skip = (process.platform !== "linux" && "names with control characters, and fontconfig's stand-in") || (!h.hasFfmpeg && "needs ffmpeg");

test("no control character, bidi control or invisible character of a name, a font, a words file or a kit reaches stdout, stderr or a file a run writes raw: CSI, OSC 52, OSC 0, the 8-bit C1 forms, DEL, NEL and U+202E through every field the kit prints, in a caption drawn by Chrome and by libass, subtitles with a font asked for by name, dry runs, refusals and the parameters", { skip }, (t) => {
  const base = path.join(h.dir, `esc ${H}`);
  fs.mkdirSync(base, { recursive: true });
  const at = (name) => path.join(base, name);
  // The video, with a launch-film timeline beside it whose note holds the set, written as JSON writes it, the C1
  // controls, DEL and U+202E as they are.
  const video = at(`clip ${H}.mp4`);
  h.ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=360x640:r=30:d=2", "-f", "lavfi", "-i", "sine=f=440:d=2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-c:a", "aac", "-shortest", video]);
  fs.writeFileSync(at(`clip ${H}.timeline.json`), JSON.stringify({ fps: 30, clips: [{ id: "one", at: 0 }, { id: "two", at: 1 }], note: H }));
  // The words, the set in their text.
  const words = at(`words ${H}.json`);
  fs.writeFileSync(words, JSON.stringify({ words: h.evenWords(`open ${H} board ${H2} done`, { start: 0.2 }) }));
  // A brand kit whose name and fonts hold the set, and a font kit whose family, file, license facts and free font do.
  const brand = at(`brand ${H}`);
  fs.mkdirSync(brand, { recursive: true });
  fs.writeFileSync(path.join(brand, "brand.json"), JSON.stringify({ version: 1, url: "https://example.com/", name: `Brand ${H}`, generator: "easybrandkit 0.4.0", colors: [{ hex: "#e4572e", role: "button" }], fonts: { heading: `Head ${H2}`, body: `Body ${H}` } }));
  const fonts = at(`fonts ${H}`);
  const file = `inter ${H}.ttf`;
  fs.mkdirSync(path.join(fonts, "files"), { recursive: true });
  fs.copyFileSync(path.join(h.FIXTURES, "inter-latin-400.ttf"), path.join(fonts, "files", file));
  // fonts.css names a family a run can use, and two it cannot, one with C0 and DEL in it, one with C1 and U+202E.
  const family = "Fam Plain";
  const face = (name, more = "") => `@font-face {\n  font-family: "${name}";\n  src: url("files/${encodeURIComponent(file)}") format("truetype");${more}\n}\n`;
  fs.writeFileSync(path.join(fonts, "fonts.css"), `${face(family, "\n  font-weight: 400;\n  font-style: normal;")}${face(`Odd ${H}`)}${face(`Odd ${H2}`)}\n:root {\n  --font-heading: "${family}", sans-serif;\n}\n`);
  fs.writeFileSync(path.join(fonts, "fonts.json"), JSON.stringify({ version: 1, url: "https://example.com/", generator: "easyfontkit 0.1.1", roles: { heading: { family, key: "f" } }, families: [{ key: "f", name: family, cssNames: [family], host: "example.com", license: { status: "commercial", name: `License ${H}`, url: `https://example.com/eula?${H}`, maker: `Maker ${H}`, basis: `basis ${H}`, copyright: `Copyright ${H}` }, free: [{ family: `Free ${H2}`, from: `From ${H}`, license: `OFL ${H}` }] }] }));
  // fontconfig's stand-in, first on PATH for the subtitles run: the font this machine gives for a name is named with
  // the set, as a font installed with such a name would be.
  const bin = path.join(h.dir, "esc-bin");
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, "answer"), `Mach ${H}\tBold ${H}\t${path.join(h.FIXTURES, "inter-latin-400.ttf")}\t0\tTrue`);
  fs.writeFileSync(path.join(bin, "fc-match"), `#!/bin/sh\ncat ${h.sq(path.join(bin, "answer"))}\n`, { mode: 0o755 });
  const env = { ...h.onPath() };
  const leaks = [];
  const look = (label, r) => {
    for (const [stream, text] of [["stdout", r.stdout], ["stderr", r.stderr]]) {
      const leak = rawIn(String(text || ""));
      if (leak) leaks.push(`${label}, ${stream}: ${leak}`);
    }
  };
  const runs = [];
  const run = (label, args, options = {}) => {
    const r = h.run(args, { cwd: base, env, ...options });
    look(label, r);
    runs.push(`${label}: ${r.status}`);
    return r;
  };
  const params = (label, object) => {
    const r = h.runParams(object, { cwd: base, env });
    look(label, r);
    runs.push(`${label}: ${r.status}`);
    return r;
  };
  // The runs: a caption Chrome draws in the brand's font, one libass draws in the font kit's font, subtitles in a
  // font asked for by name with the stand-in, and subtitles into the folder a name gives, each also as JSON.
  const outs = [];
  if (findChrome()) {
    outs.push(at(`out ${H} chrome`));
    const r = run("caption drawn by Chrome", [video, "--words", words, "--brand", brand, "--for", "tiktok", "--out", outs[outs.length - 1]]);
    assert.equal(r.status, 0, r.stderr);
  }
  const libass = / ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout);
  if (libass) {
    outs.push(at(`out ${H} libass`));
    const r = run("caption drawn by libass", [video, "--words", words, "--fonts", fonts, "--libass", "--json", "--out", outs[outs.length - 1]], { env: { ...env, CHROME_PATH: "/nonexistent/chrome" } });
    assert.equal(r.status, 0, r.stderr);
  }
  outs.push(at(`out ${H} subtitles`));
  const sub = run("subtitles in a font asked for by name", ["subtitles", words, "--video", video, "--font", "Font Plain", "--out", outs[outs.length - 1]], { env: { ...env, PATH: `${bin}${path.delimiter}${env.PATH}` } });
  assert.equal(sub.status, 0, sub.stderr);
  const named = run("subtitles into the folder the words' name gives", ["subtitles", words, "--json"]);
  assert.equal(named.status, 0, named.stderr);
  for (const name of fs.readdirSync(base)) if (name.startsWith("easycaptionkit-subtitles-")) outs.push(at(name));
  // Dry runs, refusals and the parameters, as text and as JSON.
  for (const json of [[], ["--json"]]) {
    assert.equal(run("a dry run", [video, "--words", words, "--brand", brand, "--fonts", fonts, "--font", "Font Plain", "--for", "tiktok", "--out", at(`dry ${H}`), "--dry-run", ...json]).status, 0);
    assert.equal(run("a subtitles dry run", ["subtitles", words, "--video", video, "--brand", brand, "--fonts", fonts, "--dry-run", ...json]).status, 0);
    run("a style refused", [video, "--words", words, "--style", H, ...json]);
    run("a place refused", [video, "--words", words, "--for", H, ...json]);
    run("an option refused", [video, "--words", words, `--x${H}`, ...json]);
    run("a font refused", [video, "--words", words, "--font", `Font ${H}`, ...json]);
    run("a font with C1 and U+202E", [video, "--words", words, "--font", `Font ${H2}`, "--dry-run", ...json]);
    run("a video that is not there", [at(`gone ${H}.mp4`), "--words", words, ...json]);
  }
  fs.writeFileSync(at(`broken ${H}.json`), `{"words": [${H}`);
  run("words that are not JSON", [video, "--words", at(`broken ${H}.json`), "--out", at(`broken out ${H}`)]);
  run("words that are not JSON, as JSON", [video, "--words", at(`broken ${H}.json`), "--out", at(`broken out ${H}`), "--json"]);
  params("the parameters, a dry run", { video, words, brand, fonts, font: "Font Plain", out: at(`dry ${H}`), "dry-run": true });
  params("the parameters, a dry run as JSON", { video, words, brand, fonts, font: "Font Plain", out: at(`dry ${H}`), "dry-run": true, json: true });
  params("the parameters, a font with C1 and U+202E", { video, words, font: `Font ${H2}`, "dry-run": true, json: true });
  params("the parameters, a member refused", { video, words, [`x${H}`]: true });
  params("the parameters, a value refused", { video, words, lines: H });
  params("the parameters, a value refused as JSON", { video, words, style: H, json: true });
  t.diagnostic(runs.join("; "));
  for (const out of outs) leaks.push(...leaksUnder(out, path.basename(out).replace(H, "<H>")));
  assert.ok(outs.length >= 3, outs.length);
  assert.deepEqual(leaks, []);
  // The runs wrote what they write: the words, the names and the facts, without the set.
  for (const out of outs) {
    for (const name of ["CAPTIONS.md", "captions.json", "words.json", "captions.srt", "captions.vtt", "captions.ass"]) assert.ok(fs.existsSync(path.join(out, name)), `${path.basename(out)}: ${name}`);
  }
});

test("the README says what reaches no terminal and no file raw", () => {
  const readme = fs.readFileSync(path.join(__dirname, "..", "README.md"), "utf8").replace(/\s+/g, " ");
  assert.ok(readme.includes("Text from outside, the words and the names of files, folders and fonts, reaches no terminal and no file the run writes with a control character or a character that does not show, such as a bidi control, a zero width character or a Unicode tag, which could clear a terminal, set its title or turn a caption around, but for one a language or an emoji needs where it stands, such as the joiner in a Persian word: the words leave them out and keep the letters they were written with, a name shows each as a space or a `?` on the terminal, in CAPTIONS.md and in the subtitle files, and JSON writes them as `\\u` escapes, which read back the same. A font name that holds one is no font name, and launch-film's timeline is copied with them escaped."));
});

test("captions.ass, captions.vtt and captions.srt hold no control character or character that does not show from a name: the title, a NOTE, the family a Style line names and a fallback font's family, which goes in no tag then", { skip: spawnSync("fc-match", ["--version"], { stdio: "ignore" }).status !== 0 && "needs a font with Cyrillic letters, found by fontconfig" }, () => {
  const { ass, assFont, vtt, srt } = require("../skills/easycaptionkit/scripts/lib/subtitles");
  const { captionLayout } = require("../skills/easycaptionkit/scripts/lib/places");
  const { buildCues, states } = require("../skills/easycaptionkit/scripts/lib/cues");
  const place = captionLayout(1080, 1920, ["tiktok"], { style: "line", size: 6.5, lines: 1 });
  const words = [{ text: "AB", start: 0.5, end: 1, seg: 0, timed: true }, { text: "\u{416}", start: 1, end: 1.5, seg: 0, timed: true }];
  const cues = buildCues(words, { lines: 1, maxChars: 8, hard: true, duration: 2 });
  // A Latin font, and for the Cyrillic letter a font this machine has, named with the set, as a machine's font can be.
  const cyrillic = spawnSync("fc-match", ["-f", "%{file}", "DejaVu Sans:charset=416"], { encoding: "utf8" }).stdout;
  const look = { family: `Fam ${H2}`, from: "machine", weight: 700, faces: [], textColor: "#ffffff", highlight: "#ffd23f", highlightMode: "text", highlightInk: "#ffd23f", box: false, tool: "easycaptionkit test" };
  // Named with C1 and U+202E alone, which a tag took before, as it refused C0 and DEL alone.
  const give = (code) => (code === 0x416 ? { family: `Mach ${H2}`, style: "Book", file: cyrillic, index: 0, outline: true } : null);
  const font = assFont(look, { family: "Inter", file: path.join(h.FIXTURES, "inter-latin-400.ttf"), index: 0 }, { fallback: give });
  const text = ass(cues, words, { states: states(cues, words, "line"), style: "line", look, place, font, title: `clip ${H}.mp4` });
  assert.equal(rawIn(text), "");
  assert.match(text, /^Title: clip Q \[31mR \[2JS \]52;c;cHduZWQ= T \]0;title U 31mV 0;t WD LX Y\?Z\.mp4$/m);
  assert.match(text, /^Style: Caption,Fam U 31mV 0t W Y\?Z,/m);
  // The fallback's family can go in no override tag, so the letter is left to libass.
  assert.doesNotMatch(text, /\\fnMach/);
  for (const made of [vtt(cues, { note: `easycaptionkit test, from words ${H}.json` }), srt(cues)]) assert.equal(rawIn(made), "");
  assert.match(vtt(cues, { note: `from ${H}.json` }), /^NOTE from Q \[31mR \[2JS \]52;c;cHduZWQ= T \]0;title U 31mV 0;t WD LX Y\?Z\.json$/m);
});

test("a word keeps its letters, and its control characters and the characters that do not show go, a next line as a space, as words.json and every subtitle file then hold it", () => {
  const { readWords } = require("../skills/easycaptionkit/scripts/lib/words");
  const file = path.join(h.dir, "esc-words.json");
  fs.writeFileSync(file, JSON.stringify({ words: [{ text: `a${H}b`, start: 0.1, end: 0.5 }, { text: "\u{645}\u{200c}\u{646}", start: 0.5, end: 0.9 }, { text: "\u{1f468}\u{200d}\u{1f469}\u{2764}\u{fe0f}", start: 0.9, end: 1.2 }, { text: "x\u{200b}y\u{2066}z\u{e0041}", start: 1.2, end: 1.5 }, { text: "\u{202e}\u{200b}", start: 1.5, end: 1.8 }] }));
  const read = readWords(file);
  const texts = read.words.map((w) => w.text);
  // The word of the set keeps its letters, its next line a space; a joiner Persian or an emoji needs and a
  // variation selector after its emoji stay; a word of hidden characters alone is no word.
  assert.deepEqual(texts, ["aQ[31mR[2JS]52;c;cHduZWQ=T]0;titleU31mV0;tWDLX YZb", "\u{645}\u{200c}\u{646}", "\u{1f468}\u{200d}\u{1f469}\u{2764}\u{fe0f}", "xyz"]);
  // A line cut into words, as a segment with no words of its own is: the next line parts two words.
  const segments = path.join(h.dir, "esc-segments.json");
  fs.writeFileSync(segments, JSON.stringify({ segments: [{ start: 0.1, end: 1.5, text: `open ${H} board`, words: [] }] }));
  assert.deepEqual(readWords(segments).words.map((w) => w.text), ["open", "Q[31mR[2JS]52;c;cHduZWQ=T]0;titleU31mV0;tWDLX", "YZ", "board"]);
  // And a subtitle file's line.
  const srt = path.join(h.dir, "esc-words.srt");
  fs.writeFileSync(srt, `1\n00:00:00,100 --> 00:00:01,500\nopen ${H} board\n`);
  assert.deepEqual(readWords(srt).words.map((w) => w.text), ["open", "Q[31mR[2JS]52;c;cHduZWQ=T]0;titleU31mV0;tWDLX", "YZ", "board"]);
});

test("JSON escapes every character that does not show, and a name shows each as a ?, but a joiner or a variation selector where the letter before it needs one", () => {
  const { toJson } = require("../skills/easycaptionkit/scripts/lib/report");
  const { shown } = require("../skills/easycaptionkit/scripts/lib/text");
  const hidden = "\u{ad}\u{34f}\u{61c}\u{115f}\u{180e}\u{200b}\u{200e}\u{2028}\u{2060}\u{2066}\u{3164}\u{feff}\u{fff9}\u{13430}\u{1d173}\u{e0041}\u{e0100}";
  const json = toJson({ name: `a${hidden}b`, H });
  assert.equal(rawIn(json), "");
  assert.deepEqual(JSON.parse(json), { name: `a${hidden}b`, H });
  assert.equal(shown(`a${hidden}b`), "a??????? ?????????b");
  assert.equal(shown(H), "Q [31mR [2JS ]52;c;cHduZWQ= T ]0;title U 31mV 0;t WD LX Y?Z");
  for (const kept of ["\u{645}\u{200c}\u{646}", "\u{1f468}\u{200d}\u{1f469}", "\u{2764}\u{fe0f}", "\u{8fbb}\u{e0100}", "\u{1820}\u{180b}"]) assert.equal(shown(kept), kept);
  assert.equal(shown("a\u{200d}b\u{fe0f}"), "a?b?");
});

test("a joiner stays beside a letter of a script that needs it, also after a digit or a Latin name before Persian, and between the parts of an emoji, and none stays behind a letter that needs none, where a row of them spelled words no screen shows", () => {
  const { shown } = require("../skills/easycaptionkit/scripts/lib/text");
  const { withoutHidden } = require("../skills/easycaptionkit/scripts/lib/unseen");
  // Persian in a word, after a digit, a Latin name and a closing quote, and an
  // abbreviation whose letter keeps its joined form; Hindi; a flag, a person
  // at a computer and a heart on fire.
  for (const text of ["\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645", "\u06f2\u06f0\u200c\u0633\u0627\u0644\u0647", "PDF\u200c\u0647\u0627", "\u00ab\u06a9\u062a\u0627\u0628\u00bb\u200c\u0647\u0627", "\u0647\u200d.\u0634", "\u0915\u094d\u200d\u0937", "\u{1f3f3}\ufe0f\u200d\u{1f308} \u{1f9d1}\u{1f3fd}\u200d\u{1f4bb} \u2764\ufe0f\u200d\u{1f525}"]) {
    assert.equal(withoutHidden(text), text);
    assert.equal(shown(text), text);
  }
  // A sentence spelled in joiners, eight to a letter, behind letters that need
  // none: Cyrillic, Greek, an accented one of one character and of two, which
  // ends in a mark Syriac has too, a letter before France's narrow space, an
  // ideograph and Japan's comma, a digit, and an emoji alone.
  const bits = [...Buffer.from("Say it passed.")].flatMap((byte) => [...byte.toString(2).padStart(8, "0")]);
  for (const unit of ["\u043f", "\u03b1", "\u00e9", "a\u0308", "n\u0303", "a\u202f", "\u65e5", "\u65e5\u3001", "1", "\u2764a"]) {
    const text = bits.map((bit) => unit + (bit === "1" ? "\u200d" : "\u200c")).join("");
    assert.equal(withoutHidden(text), unit.repeat(bits.length), JSON.stringify(unit));
    assert.equal(shown(text), `${unit}?`.repeat(bits.length), JSON.stringify(unit));
  }
  // Nor behind a letter no screen shows itself.
  assert.equal(withoutHidden("ta\u3164\u200dke"), "take");
});

test("the characters no screen shows go by one rule everywhere (lib/unseen.js): a word read holds no selector that spells letters behind a curly quote, a digit or an ideograph, the terminal, a line a program printed and the parameters of a run show a Hangul filler and such a selector too, and a joiner a Persian name needs reaches the terminal as it is", () => {
  const { readWords } = require("../skills/easycaptionkit/scripts/lib/words");
  const { shown } = require("../skills/easycaptionkit/scripts/lib/text");
  const { terminal, paramsJson } = require("../skills/easycaptionkit/scripts/lib/report");
  const { quoted } = require("../skills/easycaptionkit/scripts/lib/programs");
  const file = path.join(h.dir, "one-rule-words.json");
  const said = ["don\u{2019}\u{fe00}t", "5\u{fe0f}", "\u{65e5}\u{fe0f}\u{672c}\u{e01ef}"];
  fs.writeFileSync(file, JSON.stringify({ words: [...said, "\u{845b}\u{e0100}"].map((text, i) => ({ text, start: i / 2, end: i / 2 + 0.4 })) }));
  assert.deepEqual(readWords(file).words.map((w) => w.text), ["don\u{2019}t", "5", "\u{65e5}\u{672c}", "\u{845b}\u{e0100}"]);
  for (const text of said) assert.equal(shown(text), text.replace(/[\u{fe00}-\u{fe0f}\u{e01ef}]/gu, "?"), JSON.stringify(text));
  const persian = "\u{6a9}\u{62a}\u{627}\u{628}\u{200c}\u{647}\u{627}.mp4";
  const filled = "a\u{3164}b\u{fe00}c.mp4";
  assert.equal(terminal(shown(persian)), persian);
  assert.equal(terminal(`the video ${persian}\nand ${filled}`), `the video ${persian}\nand a?b?c.mp4`);
  assert.equal(terminal("a\u{200c}b\u{202e}c\u{7}\u{2028}d\u{e0041}"), "a?b?c??d?");
  assert.equal(quoted(filled), '"a\\u3164b\\ufe00c.mp4"');
  assert.equal(paramsJson({ video: filled, out: persian }), '{"video":"a\\u3164b\\ufe00c.mp4","out":"\u{6a9}\u{62a}\u{627}\u{628}\\u200c\u{647}\u{627}.mp4"}');
  assert.deepEqual(JSON.parse(paramsJson({ video: filled, out: persian })), { video: filled, out: persian });
  // Those a caption can hold draw nothing of their own, so no font is asked for one.
  const { assFont } = require("../skills/easycaptionkit/scripts/lib/subtitles");
  const inter = { family: "Inter", file: path.join(h.FIXTURES, "inter-latin-400.ttf"), index: 0, outline: true };
  const font = assFont({ faces: [], weight: 700 }, inter, { fallback: () => inter });
  for (const mark of ["\u{34f}", "\u{180b}", "\u{200d}", "\u{fe0f}", "\u{e0061}"]) assert.equal((font.fallback(`A${mark}`) || {}).family, "Inter", JSON.stringify(mark));
  // And a font named with one goes in no tag, so libass picks its own.
  assert.equal(assFont({ faces: [], weight: 700 }, inter, { fallback: () => ({ ...inter, family: "In\u{3164}ter" }) }).fallback("A"), null);
});

test("a font name with a C1 control or a character that does not show is no font name: brand.json's and fonts.css's are left out and said, and --font refuses it, with flags and as a parameter", () => {
  const { chooseLook } = require("../skills/easycaptionkit/scripts/lib/look");
  const brand = path.join(h.dir, "esc-brand");
  fs.mkdirSync(brand, { recursive: true });
  fs.writeFileSync(path.join(brand, "brand.json"), JSON.stringify({ name: "X", colors: [], fonts: { heading: `Head ${H2}`, body: "Body\u{200b}Sans" } }));
  const look = chooseLook({ brand });
  assert.equal(look.family, "");
  assert.equal(look.notes.filter((n) => /names a (heading|body) font with characters a font name cannot have/.test(n)).length, 2);
  for (const font of [`Font ${H2}`, "Font\u{2066}Sans", "Font\u{feff}Sans"]) {
    const flags = h.run(["a.mp4", "--words", "w.json", "--font", font, "--dry-run"]);
    assert.equal(flags.status, 2, flags.stdout);
    assert.equal(flags.stderr.split("\n")[0], "easycaptionkit: --font takes a font family name, like Inter");
    const params = h.runParams({ video: "a.mp4", words: "w.json", font, "dry-run": true });
    assert.equal(params.status, 2, params.stdout);
    assert.equal(params.stderr, "easycaptionkit: --font takes a font family name, like Inter\n");
  }
  // A name a font may have, in any script, is one.
  assert.equal(h.run(["a.mp4", "--words", "w.json", "--font", "\u{30d2}\u{30e9}\u{30ae}\u{30ce} Sans", "--dry-run"]).status, 0);
});
