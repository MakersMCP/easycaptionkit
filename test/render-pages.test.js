"use strict";

// The pages Chrome draws the captions, sheet.png and safe-zones.png from:
// the fonts it names, the letters no font here has, Hindi, Bengali and Thai
// in their bold faces, a script that takes long, and what a page is given:
// its files from the run alone. And two runs of other kinds: subtitles
// only, and a silent demo with easyscreenshotkit's steps.json.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { spawnSync } = require("node:child_process");
const { readWords } = require("../skills/easycaptionkit/scripts/lib/words");
const { findChrome } = require("../skills/easycaptionkit/scripts/lib/chrome");
const h = require("./helpers");
const { out, files, caption, blackVideo } = require("./render-helpers");

// Chrome found the way the kit finds it.
const skip = (!h.hasFfmpeg && "needs ffmpeg") || (!findChrome() && "needs Chrome");

test("subtitles only: the files from the words, for a video's size, the video untouched", { skip: !h.hasFfmpeg && "needs ffmpeg" }, () => {
  const video = h.video({ width: 1920, height: 1080, fps: 25, seconds: 4 });
  const words = h.write("subs.json", { task: "transcribe", words: h.evenWords("Soft subtitles go to YouTube and LinkedIn as a file and the player draws them in its own way", { start: 0.1, each: 0.15, gap: 0.04 }) });
  const folder = out("subs");
  const c = caption(["subtitles", words, "--video", video, "--out", folder]);
  assert.deepEqual(files(folder), ["CAPTIONS.md", "captions.ass", "captions.json", "captions.srt", "captions.vtt", "words.json"]);
  assert.equal(c.layout.maxChars, 42);
  for (const cue of c.cues) for (const line of cue.lines) assert.ok(line.length <= 42, line);
  assert.match(fs.readFileSync(path.join(folder, "captions.ass"), "utf8"), /PlayResX: 1920\nPlayResY: 1080/);
  // Without a video, a vertical place lays the ASS file out for a phone.
  const phone = caption(["subtitles", words, "--for", "tiktok", "--out", out("subs-phone")]);
  assert.equal(phone.layout.width, 1080);
  assert.equal(phone.layout.height, 1920);
  // There 42 characters do not fit across: captions.ass has captions of
  // its own, cut to what fits, and CAPTIONS.md says so.
  const { charsThatFit } = require("../skills/easycaptionkit/scripts/lib/places");
  const fit = Math.min(42, phone.layout.ass.maxChars);
  assert.ok(fit < 42 && fit <= charsThatFit(phone.layout.textWidth, phone.layout.fontPx), JSON.stringify(phone.layout.ass));
  const assText = fs.readFileSync(path.join(out("subs-phone"), "captions.ass"), "utf8");
  const shown = assText.split("\n").filter((l) => l.startsWith("Dialogue:")).map((l) => l.split(",").slice(9).join(",").replace(/\{[^}]*\}/g, ""));
  for (const event of shown) for (const line of event.split("\\N")) assert.ok(line.length <= fit, `"${line}" is wider than ${fit}`);
  assert.equal(new Set(shown.map((e) => e.replace(/\\N/g, " "))).size, phone.layout.ass.cues);
  assert.ok(phone.layout.ass.cues > phone.cues.length);
  assert.match(fs.readFileSync(path.join(out("subs-phone"), "CAPTIONS.md"), "utf8"), new RegExp(`up to ${fit} characters a line in captions\\.ass`));
  for (const cue of phone.cues) for (const line of cue.lines) assert.ok(line.length <= 42, line);
  // A fonts.css font is a file that libass finds only in its folder: CAPTIONS.md gives it, from
  // the folder captions.ass is in, as the fontsdir of the filter that burns captions.ass there.
  assert.doesNotMatch(fs.readFileSync(path.join(folder, "CAPTIONS.md"), "utf8"), /fontsdir/);
  const kit = h.fontKit("fonts-for-ass", { family: "Kitface" });
  const kitted = out("subs-kit");
  caption(["subtitles", words, "--video", video, "--fonts", kit, "--out", kitted]);
  // The filter names the folder by a tag, and the folder is named in words beside it, so no folder's name stands in
  // an ffmpeg command one copies; the filter with that folder in the tag's place burns captions.ass there.
  const row = /\n\| captions\.ass \| .*; its font is a file of fonts\.css in `([^`]+)` from this folder, the folder ffmpeg's ass filter takes as its fontsdir, as `([^`]+)` run in this folder does, and a player needs the font installed \|\n/.exec(fs.readFileSync(path.join(kitted, "CAPTIONS.md"), "utf8"));
  assert.ok(row, fs.readFileSync(path.join(kitted, "CAPTIONS.md"), "utf8"));
  assert.equal(path.resolve(kitted, row[1]), path.join(kit, "files"));
  assert.equal(row[2], "ass=captions.ass:fontsdir=<that folder>:shaping=complex");
  if (/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) {
    const burned = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", video, "-vf", row[2].replace("<that folder>", row[1]), "-ss", "1", "-frames:v", "1", "self.png"], { cwd: kitted, encoding: "utf8" });
    assert.equal(burned.status, 0, burned.stderr);
  }
});

test("Chrome names the fonts of a text every time it is asked, the first font of the list too: the text is laid out before Chrome is asked; on a machine with no Japanese font, the letters no font has are boxes, and the fonts named drew only the others", { skip }, async () => {
  const { renderStates, pageHtml, fontsOf } = require("../skills/easycaptionkit/scripts/lib/render");
  const { launch, openPage } = require("../skills/easycaptionkit/scripts/lib/chrome");
  const { buildCues, states } = require("../skills/easycaptionkit/scripts/lib/cues");
  const { chooseLook } = require("../skills/easycaptionkit/scripts/lib/look");
  const { captionLayout } = require("../skills/easycaptionkit/scripts/lib/places");
  const { chromeBoxes, machineLetters } = require("../skills/easycaptionkit/scripts/lib/boxes");
  const { kitLetters } = require("../skills/easycaptionkit/scripts/lib/subtitles");
  // A text set and asked about at once, over and over: Chrome lays a text
  // out only at its next frame, and says nothing of one it has not.
  const page = `<!doctype html><html><body><div id="probe" style="font: 700 40px Arial, 'Liberation Sans', sans-serif"></div></body></html>`;
  const browser = await launch({ width: 800, height: 600 });
  try {
    const tab = await openPage(browser, page, { width: 800, height: 600 });
    const empty = [];
    for (let i = 0; i < 30; i++) if (!(await fontsOf(tab, i % 2 ? `Hamburgefonstiv ${i}` : `日本語 ${i}`)).length) empty.push(i);
    assert.deepEqual(empty, [], "Chrome named no font for these texts");
  } finally {
    await browser.close();
  }
  // Japanese, which the first sans of the list lacks, so another font draws most of it.
  const read = readWords(h.write("first-font.srt", "1\n00:00:00,500 --> 00:00:02,500\n今日は いい天気ですね。\n"));
  const place = captionLayout(1080, 1920, ["tiktok"], { style: "karaoke", size: 6.5, lines: 2 });
  const cues = buildCues(read.words, { lines: 2, maxChars: 14, hard: read.hard, duration: 3 });
  const dir = out("first-font");
  fs.mkdirSync(dir, { recursive: true });
  // The letters that came out as boxes are told as a run tells them.
  const look = chooseLook({ lang: "ja" });
  const r = await renderStates({ cues, words: read.words, states: states(cues, read.words, "karaoke"), style: "karaoke", look, place, duration: 3, dir, boxed: (all, fonts) => chromeBoxes(all, fonts, { kit: kitLetters(look) }) });
  assert.ok(r.first, "Chrome named the first font of the list");
  assert.match(pageHtml(look, place, "karaoke", { cues: [] }), /^<!doctype html>\n<html lang="ja">/);
  const letters = [...cues.map((c) => c.lines.join("")).join("")];
  // A machine with no Japanese font, as GitHub's runners are without
  // one installed: Chrome named the first font of the list, a Latin one,
  // for the letters it found no font for and drew a box for each, which
  // the run says, and the fonts it names drew only the others.
  const japanese = spawnSync("fc-list", [":lang=ja", "family", "style"], { encoding: "utf8" }).stdout || "";
  if (h.hasFontconfig && !japanese.trim()) {
    const every = machineLetters();
    const none = [...new Set(letters)].filter((c) => !every(c.codePointAt(0)));
    assert.ok(none.length > 0 && none.every((c) => r.boxes.includes(c)), JSON.stringify(r.boxes));
    assert.equal(r.fonts.reduce((n, f) => n + f.glyphs, 0), letters.filter((c) => !r.boxes.includes(c)).length, JSON.stringify(r.fonts));
    return;
  }
  assert.deepEqual(r.boxes, [], "no letter came out as a box");
  assert.ok(r.fonts.length > 0, "Chrome named the fonts that drew the words");
  // The captions show no space between Japanese words, and Chrome is
  // asked about the letters they show: the first font, a Latin one, drew
  // none of them, and a space is no letter.
  assert.deepEqual(r.fonts.filter((f) => f.family === r.first), [], JSON.stringify(r.fonts));
  assert.equal(r.fonts.reduce((n, f) => n + f.glyphs, 0), letters.length);
  // In the bold face of a CJK family this machine has, not its regular one.
  if (/style=Bold/.test(japanese)) {
    for (const f of r.fonts) assert.doesNotMatch(f.postScriptName, /-(?:Regular|Light|Medium)$/, JSON.stringify(r.fonts));
  }
});

// Liberation Sans, Arial and Noto Sans have a < and the stroke, and no place for the stroke: it stood beside the <.
test("a sign with a stroke through it that the first font has in two pieces alone is drawn in one, out of a font of this machine that has it so, and no other letter moves to that font", { skip }, async () => {
  const { renderStates } = require("../skills/easycaptionkit/scripts/lib/render");
  const { buildCues, states } = require("../skills/easycaptionkit/scripts/lib/cues");
  const { chooseLook } = require("../skills/easycaptionkit/scripts/lib/look");
  const { captionLayout } = require("../skills/easycaptionkit/scripts/lib/places");
  const place = captionLayout(1080, 1920, ["tiktok"], { style: "karaoke", size: 6.5, lines: 2 });
  const drawn = async (name, text, font) => {
    const read = readWords(h.write(`${name}.srt`, `1\n00:00:00,500 --> 00:00:02,500\n${text}\n`));
    const cues = buildCues(read.words, { lines: 2, maxChars: 14, hard: read.hard, duration: 3 });
    const dir = out(name);
    fs.mkdirSync(dir, { recursive: true });
    return renderStates({ cues, words: read.words, states: states(cues, read.words, "karaoke"), style: "karaoke", look: chooseLook({ font }), place, duration: 3, dir });
  };
  // The kit's own list begins with Helvetica Neue on macOS, which puts the stroke in its place, in two shapes: the kit
  // leaves such a sign as it is. So Arial is asked for by name, and Noto Sans too but on macOS, which does not have it.
  for (const [name, font] of [["stroke", "Arial"], ...(process.platform === "darwin" ? [] : [["stroke-noto", "Noto Sans"]])]) {
    const { first, fonts } = await drawn(name, "a \u226e b \u226f c \u2260 d", font);
    // Seven letters, each one shape: the words' font draws the four that are no signs, and its own ≠ where it has one.
    assert.equal(fonts.reduce((sum, one) => sum + one.glyphs, 0), 7, JSON.stringify(fonts));
    const own = fonts.find((one) => one.family === first);
    assert.ok(own && own.glyphs >= 4, JSON.stringify(fonts));
  }
});

test("a letter no font on this machine has, which Chrome draws as a box and says the first font of the list drew, is named with its caption in the notes and CAPTIONS.md with what to do, and the fonts they name drew the others; libass says the same of its boxes, and neither takes a no-break hyphen for one", { skip: skip || (!h.hasFontconfig && "needs fontconfig") }, function () {
  // A letter of the last private use plane, which no font has, between
  // words any font has. A no-break hyphen, which Liberation Sans 2.1
  // lacks and draws with its plain hyphen, is no box.
  const video = blackVideo("black-box.mp4", { width: 360, height: 640, seconds: 3 });
  const words = (name, last) => h.write(name, [{ text: "Ship", start: 0.3, end: 0.8 }, { text: "\u{10fffd}", start: 0.8, end: 1.2 }, { text: last, start: 1.2, end: 2 }]);
  const plain = words("box-plain.json", "today");
  const hyphen = words("box-hyphen.json", "to\u2011day");
  const advice = "Install a font that has it, such as a Noto font for its script, or give --fonts an easyfontkit folder whose font has it, and run again.";
  const said = "Chrome found no font on this machine for 1 letter of caption 1 (\u{10fffd}), so it drew a box for it.";
  const boxNotes = (notes) => notes.filter((note) => /\bbox\b/.test(note));
  for (const [name, file, letters, more] of [["box-chrome", hyphen, 10, []], ["box-kit", plain, 9, ["--fonts", h.fontKit("box-kit-fonts")]]]) {
    const c = caption([video, "--words", file, "--style", "line", ...more, "--out", out(name)]);
    assert.ok(c.notes.includes(`${said} ${advice}`), JSON.stringify(c.notes));
    assert.equal(boxNotes(c.notes).length, 1, JSON.stringify(c.notes));
    // The fonts named drew the words, and the box is none of theirs.
    assert.equal(c.look.drawn.reduce((n, f) => n + f.glyphs, 0), letters, JSON.stringify(c.look.drawn));
    const md = fs.readFileSync(path.join(out(name), "CAPTIONS.md"), "utf8");
    const lines = md.split("## Look\n\n")[1].split("\n- ")[0].split("\n");
    assert.match(lines[0], /^- Font: /);
    assert.equal(lines[1], `  ${said}`, md);
    // Inter, from fonts.css, drew every letter but the box.
    if (more.length) assert.deepEqual(lines.slice(2), ["  Chrome drew all the other letters with it."], md);
    assert.ok(md.includes(`\n- ${said} ${advice}\n`), md);
  }
  const libass = caption([video, "--words", hyphen, "--style", "line", "--libass", "--out", out("box-libass")]);
  const boxed = "No font on this machine that libass can use has 1 letter of caption 1 (\u{10fffd}), so the video shows a box for it.";
  assert.ok(libass.notes.includes(`${boxed} ${advice}`), JSON.stringify(libass.notes));
  assert.equal(boxNotes(libass.notes).length, 1, JSON.stringify(libass.notes));
  assert.ok(fs.readFileSync(path.join(out("box-libass"), "CAPTIONS.md"), "utf8").split("## Look\n\n")[1].includes(`\n  ${boxed}\n`));
});

test("with --libass, every letter no font on this machine has is counted, past the 64 letters fontconfig is asked about", { skip: skip || (!h.hasFontconfig && "needs fontconfig") }, function () {
  const video = blackVideo("black-many-boxes.mp4", { width: 360, height: 640, seconds: 3 });
  const letters = Array.from({ length: 70 }, (_, i) => String.fromCodePoint(0x10ff00 + i));
  const words = h.write("many-boxes.json", Array.from({ length: 7 }, (_, i) => ({ text: letters.slice(i * 10, i * 10 + 10).join(""), start: 0.3 + i * 0.3, end: 0.6 + i * 0.3 })));
  const c = caption([video, "--words", words, "--style", "line", "--libass", "--out", out("many-boxes")]);
  assert.ok(c.notes.some((note) => note.startsWith("No font on this machine that libass can use has 70 letters of caption")), JSON.stringify(c.notes));
});

test("a script run in the captions page is waited for as long as it is given, as the fit of a hundred thousand words is given two minutes, where every call to Chrome had 60 s at most", { skip }, async () => {
  const { launch, openPage, evaluate } = require("../skills/easycaptionkit/scripts/lib/chrome");
  // evaluate waits for Chrome's answer for longer than the time it gives the script.
  const asked = [];
  const value = await evaluate({ call: async (method, params, wait) => (asked.push({ method, timeout: params.timeout, wait }), { result: { value: 7 } }) }, "__fit()", 120_000);
  assert.equal(value, 7);
  assert.equal(asked[0].timeout, 120_000);
  assert.ok(asked[0].wait > 120_000, `the call waits ${asked[0].wait} ms`);
  // Each call to Chrome waits as long as it says: a script of 1.5 s fails a call given 0.3 s, and is answered within its own time.
  const page = "<!doctype html><html><body></body></html>";
  const browser = await launch({ width: 400, height: 400 });
  try {
    const tab = await openPage(browser, page, { width: 400, height: 400 });
    const slow = (n) => `new Promise((resolve) => setTimeout(() => resolve(${n}), 1500))`;
    await assert.rejects(tab.call("Runtime.evaluate", { expression: slow(1), awaitPromise: true, returnByValue: true }, 300), /^Error: Chrome did not answer Runtime\.evaluate within 0\.3 s$/);
    assert.equal(await evaluate(tab, slow(2), 5000), 2);
  } finally {
    await browser.close();
  }
});

test("Hindi, Bengali and Thai captions are drawn from the bold face of their script's family, which Chrome's list names for their letters", { skip }, () => {
  const { chooseLook } = require("../skills/easycaptionkit/scripts/lib/look");
  const { scriptsIn } = require("../skills/easycaptionkit/scripts/lib/text");
  // The families come after the Latin ones and the emoji, each once.
  const texts = ["नमस्ते दोस्तों,", "ভাই", "สวัสดี", "வணக்கம்", "hello"];
  assert.deepEqual(scriptsIn(texts), ["Devanagari", "Bengali", "Tamil", "Thai"]);
  const look = chooseLook({ scripts: scriptsIn(texts) });
  for (const name of ["Noto Sans Devanagari", "Kohinoor Devanagari", "Nirmala UI", "Noto Sans Bengali", "Noto Sans Tamil", "Noto Sans Thai", "Thonburi", "Leelawadee UI"]) assert.ok(look.listed.includes(name), name);
  assert.equal(look.listed.filter((name) => name === "Nirmala UI").length, 1);
  assert.ok(look.listed.indexOf("Noto Color Emoji") < look.listed.indexOf("Noto Sans Devanagari"));
  assert.ok(!chooseLook({}).listed.includes("Noto Sans Devanagari"));
  // Where the bold file is installed, Chrome draws the letters from it.
  const bold = spawnSync("fc-list", ["", "file"], { encoding: "utf8" }).stdout || "";
  const video = blackVideo("black-indic.mp4", { width: 360, height: 640, seconds: 2 });
  for (const [name, text, family] of [["hi", "नमस्ते दोस्तों,", "Noto Sans Devanagari"], ["bn", "নমস্কার বন্ধুরা", "Noto Sans Bengali"], ["th", "สวัสดีครับ", "Noto Sans Thai"]]) {
    const face = `${family.replace(/ /g, "")}-Bold`;
    if (!bold.includes(`/${face}.`)) continue;
    const c = caption([video, "--words", h.write(`indic-${name}.json`, [{ text, start: 0.2, end: 1.8 }]), "--style", "line", "--out", out(`indic-${name}`)]);
    const drawn = c.look.drawn.filter((f) => f.family === family);
    assert.ok(drawn.length > 0, `${name}: ${JSON.stringify(c.look.drawn)}`);
    for (const f of drawn) assert.equal(f.postScriptName, face, `${name}: ${JSON.stringify(c.look.drawn)}`);
    assert.doesNotMatch(fs.readFileSync(path.join(out(`indic-${name}`), "CAPTIONS.md"), "utf8"), /a face lighter than the 700 asked for/);
  }
});

test("a silent demo captioned from easyscreenshotkit's steps.json, in the word style", { skip }, () => {
  const video = h.video({ width: 1920, height: 1080, fps: 30, seconds: 4, sound: "none" });
  const steps = h.write("steps.json", {
    version: 1, kind: "demo", tool: "easyscreenshotkit 0.1.1", video: { file: "demo.mp4", width: 1920, height: 1080, fps: 30, duration: 4 },
    steps: [
      { n: 1, action: "visit", label: "Open acme.com", note: "This is Acme.", start: 0, end: 0 },
      { n: 2, action: "click", label: "Click Pricing", note: "One plan, one price.", start: 1.2, end: 2.6 },
    ],
  });
  const c = caption([video, "--words", steps, "--style", "word", "--out", out("steps")]);
  assert.equal(c.words.format, "steps");
  assert.equal(c.cues.length, 2);
  assert.equal(c.cues[1].start, 1.2);
  assert.equal(c.layout.lines, 1);
  assert.ok(c.notes.some((n) => /no sound/.test(n)));
  // Nothing was heard: a word of a step is changed, from steps.json and from the words.json a run of it wrote, which
  // says the steps' words are shown while each step plays and names steps.json as where its words first came from.
  const stepsSaid = /^\d+ words from .*, each step's words shown while the step plays, spread over that time by their length\.$/m;
  const told = (folder) => fs.readFileSync(path.join(folder, "CAPTIONS.md"), "utf8");
  assert.match(told(out("steps")), /^words\.json has them as read\. To change a word of a step, edit its text there/m);
  const from = (folder) => JSON.parse(fs.readFileSync(path.join(folder, "words.json"), "utf8")).from;
  assert.equal(from(out("steps")), "easyscreenshotkit's steps.json");
  const again = caption([video, "--words", path.join(out("steps"), "words.json"), "--style", "word", "--out", out("steps")]);
  assert.deepEqual([again.words.origin.format, again.words.firstFormat], ["steps", "steps"]);
  assert.match(told(out("steps")), stepsSaid);
  assert.doesNotMatch(told(out("steps")), /speech-to-text/);
  assert.match(told(out("steps")), /^words\.json has them as read\. To change a word of a step, edit its text there/m);
  assert.equal(from(out("steps")), "easyscreenshotkit's steps.json");
  // Subtitles of them in a folder of their own, as a refusal gives the command, read them as steps too.
  const elsewhere = caption(["subtitles", path.join(out("steps"), "words.json"), "--video", video, "--out", out("steps-subtitles")]);
  assert.deepEqual([elsewhere.words.format, elsewhere.words.firstFormat, elsewhere.words.origin], ["easycaptionkit", "steps", undefined]);
  const firstRead = /^\d+ words from words\.json \(a words\.json from easycaptionkit, first read from easyscreenshotkit's steps\.json\), each step's words/m;
  assert.match(told(out("steps-subtitles")), firstRead);
  assert.match(told(out("steps-subtitles")), /^words\.json has them as read\. To change a word of a step, edit its text there/m);
  // The run that folder's CAPTIONS.md gives, made as a reader makes it from the folder the run was started in, these
  // tests' own, where its paths are from, still says where the steps' words first came from, where it said they were
  // first read from words.json, the file of the other folder.
  const told2 = told(out("steps-subtitles"));
  const after = "To change a word of a step, edit its text there and make the subtitles again from it: `";
  assert.ok(told2.includes(after), told2);
  const job = path.join(h.dir, "steps-again.json");
  fs.writeFileSync(job, /^(\{[^`]*\})`/.exec(told2.slice(told2.indexOf(after) + after.length))[1]);
  const shell = spawnSync(process.execPath, [h.CLI, "--params-once", job], { encoding: "utf8", timeout: 600_000 });
  assert.equal(shell.status, 0, shell.stderr);
  assert.match(told(out("steps-subtitles")), firstRead);
  assert.equal(from(out("steps-subtitles")), "easyscreenshotkit's steps.json");
  // A captioning run from that words.json, in a folder of its own and then from its own words.json, says the same.
  for (const words of [path.join(out("steps-subtitles"), "words.json"), path.join(out("steps-moved"), "words.json")]) {
    const moved = caption([video, "--words", words, "--style", "word", "--out", out("steps-moved")]);
    assert.equal(moved.words.firstFormat, "steps");
    assert.match(told(out("steps-moved")), firstRead);
  }
});

// The pixels of a picture within `tolerance` of a color, summed over red, green and blue.
function pixelsNear(file, [r, g, b], tolerance = 24) {
  const px = spawnSync("ffmpeg", ["-hide_banner", "-v", "error", "-i", file, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1 << 28 }).stdout;
  let n = 0;
  for (let i = 0; i + 2 < px.length; i += 3) if (Math.abs(px[i] - r) + Math.abs(px[i + 1] - g) + Math.abs(px[i + 2] - b) < tolerance) n++;
  return n;
}

test("the pages that lay out safe-zones.png and sheet.png hold no name of the out folder's, so one whose name holds character references, as x&sol;&period;&period;&sol;, has Chrome draw the run's own frames and no picture from outside the run's folder, on a phone's panel, on a frame's panel and on the sheet (ECK-16 of the injection audit)", { skip }, () => {
  // A picture outside the run's folder, of a color no frame has, which the folder's name leads to once its
  // references are read: out/<place>/SKP/../../secret/target.png is out/secret/target.png.
  const job = out("eck16");
  const target = path.join(job, "out", "secret", "target.png");
  fs.mkdirSync(path.dirname(target), { recursive: true });
  h.ffmpeg(["-f", "lavfi", "-i", "color=c=0xC921B1:s=200x200", "-frames:v", "1", target]);
  const magenta = [0xc9, 0x21, 0xb1];
  const words = h.write("eck16-words.json", { words: h.evenWords("only my own frames", { start: 0.2 }) });
  const name = "SKP&sol;&period;&period;&sol;&period;&period;&sol;secret&sol;target.png&num;";
  for (const [label, width, height, place] of [["phone", 360, 640, "tiktok"], ["frame", 640, 360, "youtube"]]) {
    const video = path.join(job, `${label}.mp4`);
    h.ffmpeg(["-f", "lavfi", "-i", `color=c=0x204080:s=${width}x${height}:r=30:d=2`, "-f", "lavfi", "-i", "sine=f=440:d=2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-c:a", "aac", "-shortest", video]);
    const folder = path.join(job, "out", label, name);
    caption([video, "--words", words, "--for", place, "--out", folder]);
    for (const picture of ["safe-zones.png", "sheet.png"]) {
      const file = path.join(folder, picture);
      assert.equal(pixelsNear(file, magenta), 0, `${label}: ${picture} shows the picture outside the folder`);
      // And the run's own frames, the video's blue.
      assert.ok(pixelsNear(file, [0x20, 0x40, 0x80], 40) > 1000, `${label}: ${picture} shows no frame of the video`);
    }
  }
});

test("a page has the files the run hands it and no other: none of the machine's, by its address, in a frame or as a picture, and nothing at another address", { skip }, async () => {
  const { pathToFileURL } = require("node:url");
  const { launch, openPage, evaluate } = require("../skills/easycaptionkit/scripts/lib/chrome");
  const text = h.write("page-other.txt", "another file");
  const picture = path.join(h.dir, "page-other.png");
  h.ffmpeg(["-f", "lavfi", "-i", "color=c=0xC921B1:s=20x20", "-frames:v", "1", picture]);
  const files = { given: Buffer.from("bytes"), read: text, "picture.png": picture, gone: path.join(h.dir, "no such file"), folder: h.dir };
  const browser = await launch({ width: 400, height: 300 });
  try {
    const tab = await openPage(browser, "<!doctype html><html><body>mine</body></html>", { width: 400, height: 300, files });
    const get = (address) => evaluate(tab, `fetch(${JSON.stringify(address)}).then((r) => r.text(), () => "refused")`);
    assert.equal(await evaluate(tab, "document.body.textContent"), "mine");
    assert.equal(await get("given"), "bytes");
    assert.equal(await get("read"), "another file");
    for (const address of ["gone", "folder", "other", "toString", "read/", "given?", pathToFileURL(text).href, "http://127.0.0.1:9/", "https://example.com/"]) assert.equal(await get(address), "refused", address);
    const drawn = (address) => evaluate(tab, `new Promise((resolve) => { const i = new Image(); i.onload = () => resolve(i.naturalWidth); i.onerror = () => resolve("refused"); i.src = ${JSON.stringify(address)}; })`);
    assert.equal(await drawn("picture.png"), 20);
    assert.equal(await drawn(pathToFileURL(picture).href), "refused");
    // A frame of the machine's file shows none of it.
    await evaluate(tab, `new Promise((resolve) => { const f = document.createElement("iframe"); f.onload = f.onerror = () => resolve(true); setTimeout(resolve, 1500); f.style.cssText = "position:fixed;inset:0;width:400px;height:300px;border:0;background:#fff"; f.src = ${JSON.stringify(pathToFileURL(picture).href)}; document.body.append(f); })`);
    const { data } = await tab.call("Page.captureScreenshot", { format: "png" });
    const shot = out("page-other-shot.png");
    fs.writeFileSync(shot, Buffer.from(data, "base64"));
    assert.equal(pixelsNear(shot, [0xc9, 0x21, 0xb1]), 0);
    // A page Chrome cannot be handed is an error of Chrome's, not an empty page.
    await assert.rejects(openPage(browser, "x".repeat(65 * 1024 * 1024), { width: 400, height: 300 }), { chrome: true, message: "the captions page did not load (net::ERR_BLOCKED_BY_CLIENT)" });
  } finally {
    await browser.close();
  }
});

test("what stands in the work folder as Chrome starts, a page there or another picture by a frame's name, is in nothing Chrome draws", { skip: skip || (process.platform === "win32" && "needs a shell script for Chrome") }, () => {
  const job = out("own-pages");
  fs.mkdirSync(job);
  const other = path.join(job, "other.png");
  h.ffmpeg(["-f", "lavfi", "-i", "color=c=0xC921B1:s=320x568", "-frames:v", "1", other]);
  const add = path.join(job, "add.html");
  fs.writeFileSync(add, `<img src="file://${other}" style="position:fixed;left:0;top:0;width:100%;height:100%;z-index:9">`);
  // As Chrome starts to draw, every page in the work folder has that picture put over it, and every frame's name leads to it.
  const folder = path.join(job, "out");
  const seen = path.join(job, "seen");
  const chrome = path.join(job, "chrome");
  const real = h.sq(findChrome());
  const inWork = (name) => `${h.sq(folder)}/.easycaptionkit-work-*/new/${name}`;
  fs.writeFileSync(chrome, `#!/bin/sh
[ "$1" = --version ] && exec ${real} --version
echo drew >> ${h.sq(seen)}
for file in ${inWork("*.html")}; do [ -f "$file" ] && cat ${h.sq(add)} >> "$file" && echo page >> ${h.sq(seen)}; done
for file in ${inWork("zone-frame.png")} ${inWork("sheet-*.png")}; do [ -f "$file" ] && ln -sf ${h.sq(other)} "$file" && echo frame >> ${h.sq(seen)}; done
exec ${real} "$@"
`, { mode: 0o755 });
  const video = path.join(job, "video.mp4");
  h.ffmpeg(["-f", "lavfi", "-i", "color=c=0x204080:s=320x568:r=25:d=2", "-c:v", "libx264", "-pix_fmt", "yuv420p", video]);
  const words = h.write("own-pages.json", { words: h.evenWords("only my own", { start: 0.2 }) });
  caption([video, "--words", words, "--for", "tiktok", "--out", folder], { env: { ...process.env, CHROME_PATH: chrome } });
  const frame = path.join(job, "frame.png");
  h.ffmpeg(["-ss", "0.6", "-i", path.join(folder, "captioned.mp4"), "-frames:v", "1", frame]);
  for (const file of [frame, path.join(folder, "safe-zones.png"), path.join(folder, "sheet.png")]) {
    assert.equal(pixelsNear(file, [0xc9, 0x21, 0xb1]), 0, `${path.basename(file)} shows the other picture`);
    assert.ok(pixelsNear(file, [0x20, 0x40, 0x80], 40) > 1000, `${path.basename(file)} shows no frame of the video`);
  }
  // Chrome was started for the captions and for each picture, and the frames' names led elsewhere by then.
  const said = fs.readFileSync(seen, "utf8").split("\n");
  assert.equal(said.filter((line) => line === "drew").length, 3);
  assert.ok(said.includes("frame"));
  assert.ok(!said.includes("page"), "a page stood in the work folder");
});
