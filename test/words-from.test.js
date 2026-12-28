"use strict";

// --words-from: the words of a longer video, as the transcript of a whole
// talk, on a clip cut out of it. The talk here says each word at a second it
// is named for: 72a from 72.0 on and 72b from 72.5 on, so what a clip shows
// at a time can be read off the word.

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const h = require("./helpers");
const { caption, blackVideo, litFrames, out } = require("./render-helpers");
const { spawnSync } = require("node:child_process");
const { findChrome } = require("../skills/easycaptionkit/scripts/lib/chrome");
const { readWords, timeGiven, clockTime } = require("../skills/easycaptionkit/scripts/lib/words");
const { parse, dryRun } = require("../skills/easycaptionkit/scripts/easycaptionkit");

const { dir, run, write, hasFfmpeg } = h;
const skip = !hasFfmpeg && "needs ffmpeg";
const skipDrawn = skip || (!findChrome() && "needs Chrome");

const TALK = 180;
const SAID = Array.from({ length: TALK * 2 }, (_, i) => ({ word: `${Math.floor(i / 2)}${i % 2 ? "b" : "a"}`, start: i / 2, end: i / 2 + 0.45 }));
const LINES = Array.from({ length: TALK / 5 }, (_, i) => SAID.slice(i * 10, i * 10 + 10));
const textOf = (words) => words.map((w) => w.word).join(" ");
const stamp = (t) => new Date(t * 1000).toISOString().slice(11, 23).replace(".", ",");
const talks = {
  openai: write("talk/openai.json", { task: "transcribe", text: LINES.map(textOf).join(" "), words: SAID }),
  whisperx: write("talk/whisperx.json", { segments: LINES.map((words) => ({ start: words[0].start, end: words[9].end, text: textOf(words), words })) }),
  srt: write("talk/talk.srt", LINES.map((words, i) => `${i + 1}\n${stamp(i * 5)} --> ${stamp(i * 5 + 5)}\n${textOf(words)}\n`).join("\n")),
};
// The time of the talk a word is said at, and whether each word of a clip
// that begins at `from` stands where the talk says it.
const saidAt = (text) => parseInt(text, 10) + (text.endsWith("b") ? 0.5 : 0);
const inPlace = (words, from) => words.every((w) => Math.abs(w.start - Math.max(0, saidAt(w.text) - from)) < 0.0015);
const read = (folder, name) => fs.readFileSync(path.join(folder, name), "utf8");
const jsonOf = (folder, name) => JSON.parse(read(folder, name));
const texts = (words) => words.map((w) => w.text);

test("a time is taken as a player shows it or in seconds, to the millisecond, and written as a player shows it", () => {
  assert.deepEqual(["750", "30.5s", "12:30", "1:12.4", "1:02:05.5", "72.40049", "1e-7"].map((t) => timeGiven("--words-from", t)), [750, 30.5, 750, 72.4, 3725.5, 72.4, 0]);
  assert.deepEqual([12.5, 72.4, 59.9996, 750, 3725.5, 36000].map(clockTime), ["0:12.5", "1:12.4", "1:00", "12:30", "1:02:05.5", "10:00:00"]);
  assert.equal(parse(["a.mp4", "--words", "w.srt", "--words-from", "1:12.4"]).wordsFrom, 72.4);
});

test("a dry run says from which time the words are, and 0 is the words' own beginning and changes nothing", () => {
  const plan = (...more) => dryRun(parse(["clip.mp4", "--words", "talk.json", ...more]));
  assert.match(plan("--words-from", "12:30"), /^ {2}Words {5}from 12:30 on, where this video begins$/m);
  assert.equal(JSON.parse(plan("--words-from", "12:30", "--json")).wordsFrom, 750);
  assert.equal(plan("--words-from", "0"), plan());
  assert.equal(plan("--words-from", "0:00", "--json"), plan("--json"));
  assert.match(dryRun(parse(["subtitles", "talk.json", "--words-from", "90"])), /^ {2}Words {5}from 1:30 on, where the subtitles begin$/m);
  assert.equal(run(["styles", "--words-from", "soon"]).status, 2);
  assert.equal(run(["styles", "--words-from", "12:30"]).stdout, run(["styles"]).stdout);
});

test("the words of a clip stand at their place in it, from each form of a transcript: those before and behind it are left out, and one its beginning cuts stays by its middle", () => {
  for (const [form, file] of Object.entries(talks)) {
    const r = readWords(file, null, { from: 72.4, lasts: 18.6 });
    assert.deepEqual([r.words[0].text, r.words.at(-1).text, r.words.length], ["72b", "90b", 37], form);
    assert.ok(inPlace(r.words, 72.4), `${form}: ${JSON.stringify(r.words.slice(0, 3))}`);
    assert.deepEqual(r.notes, [], form);
  }
  // 43b is said from 43.5 to 43.95: its middle is 43.725.
  const from = (t) => readWords(talks.whisperx, null, { from: t, lasts: 10 }).words[0];
  assert.deepEqual([from(43.7).text, from(43.7).start, from(43.7).end], ["43b", 0, 0.25]);
  assert.equal(from(43.725).text, "43b");
  assert.equal(from(43.73).text, "44a");
  // A clip that begins in the middle of a line has the rest of the line, each word still in it.
  const line = readWords(talks.srt, null, { from: 122.5, lasts: 5 }).words;
  assert.deepEqual(texts(line), ["122b", "123a", "123b", "124a", "124b", "125a", "125b", "126a", "126b", "127a"]);
  assert.equal(new Set(line.slice(0, 5).map((w) => w.seg)).size, 1);
  assert.notEqual(line[4].seg, line[5].seg);
  // Without words-from a file reads as it did.
  assert.deepEqual(readWords(talks.srt), readWords(talks.srt, null, { from: 0, lasts: 5 }));
});

test("a line of a script written without spaces is cut between its words", () => {
  const file = write("talk/ja.srt", "1\n00:01:00,000 --> 00:01:06,000\n今日は新しい機能を紹介します\n\n2\n00:01:06,000 --> 00:01:08,000\n始めましょう\n");
  const all = readWords(file).words;
  const { words } = readWords(file, null, { from: 63, lasts: 10 });
  assert.ok(words.length > 1 && words.length < all.length, texts(words).join("|"));
  assert.deepEqual(texts(words), texts(all.slice(-words.length)));
  words.forEach((w, i) => assert.ok(Math.abs(w.start - Math.max(0, all[all.length - words.length + i].start - 63)) < 1e-5));
});

test("what a run says of its words is said of the clip's: a line without word times, a word without a time and a word before the recording elsewhere in the talk are none of it", () => {
  // The second half of the talk has times for whole lines alone, and one word of the first has none.
  const mixed = write("talk/mixed.json", { segments: LINES.map((words, i) => ({ start: words[0].start, end: words[9].end, text: textOf(words), ...(i >= 18 ? {} : { words: words.map((w) => (w.word === "3a" ? { word: w.word } : w)) }) })) });
  const whole = readWords(mixed);
  assert.deepEqual([whole.byWord, whole.byLine, whole.notes.length], [false, true, 1]);
  const clip = readWords(mixed, null, { from: 60, lasts: 20 });
  assert.deepEqual([clip.byWord, clip.byLine, clip.notes], [true, false, []]);
  assert.match(readWords(mixed, null, { from: 2, lasts: 20 }).notes.join(), /^1 word had no time of its own/);
  assert.equal(readWords(mixed, null, { from: 100, lasts: 20 }).byLine, true);
  const teams = write("talk/teams.srt", "1\n-00:00:03,000 --> -00:00:01,000\nHello\n\n2\n00:00:10,000 --> 00:00:12,000\nten eleven\n");
  assert.equal(readWords(teams).notes.length, 1);
  assert.deepEqual(readWords(teams, null, { from: 5 }).notes, []);
});

test("a transcript of ten hours gives the clip of its last half hour", () => {
  const words = Array.from({ length: 90_000 }, (_, i) => ({ word: `w${i}`, start: +(i * 0.4).toFixed(1), end: +(i * 0.4 + 0.3).toFixed(1) }));
  const { words: clip } = readWords(write("talk/long.json", { task: "transcribe", text: textOf(words), words }), null, { from: timeGiven("--words-from", "9:30:00"), lasts: 4 });
  assert.deepEqual(clip.map((w) => [w.text, w.start]), Array.from({ length: 10 }, (_, i) => [`w${85_500 + i}`, +(i * 0.4).toFixed(1)]));
});

test("no word after the time, or none in the clip, is refused with the time the last word ends at", () => {
  assert.throws(() => readWords(talks.openai, null, { from: 200 }), /^Error: No word in .*openai\.json is said after 3:20, where --words-from says this video begins: the last one ends at 2:59\.95\. /);
  const pause = write("talk/pause.srt", "1\n00:00:01,000 --> 00:00:02,000\nbefore\n\n2\n00:01:30,000 --> 00:01:32,500\nafter\n");
  assert.throws(() => readWords(pause, null, { from: 60, lasts: 10 }), /No word in .*pause\.srt is said in this video, which --words-from makes the part from 1:00 to 1:10: the next one starts at 1:30, and the last one ends at 1:32\.5\. A part nobody speaks in has no captions/);
  // The words of the clip itself, given with words-from, end before the clip begins in the talk.
  const own = write("talk/own.json", SAID.slice(0, 36));
  const r = run(["subtitles", own, "--words-from", "1:12.4", "--out", out("no-own")]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /the last one ends at 0:17\.95\. --words-from is the time at which this video begins in a longer one, and goes with the words of that longer one alone/);
  assert.ok(!fs.existsSync(out("no-own")));
});

test("two parts of one talk without a video go to two folders, each says its time, and CAPTIONS.md's run from words.json, fixed by hand, gives the same captions again without words-from", () => {
  const work = path.join(dir, "parts");
  fs.mkdirSync(work);
  const at = (args) => {
    const r = run(args, { cwd: work });
    assert.equal(r.status, 0, r.stderr);
    return r;
  };
  const first = at(["subtitles", talks.srt, "--words-from", "2:02.5"]);
  assert.match(first.stdout, /^Wrote \d+ captions from talk\.srt, from 2:02\.5 on, to \.[\\/]easycaptionkit-subtitles-talk: /);
  assert.match(first.stderr, /^Read 115 words from talk\.srt, from 2:02\.5 on \(an SRT file\)$/m);
  const second = at(["subtitles", talks.srt, "--words-from", "1:12.4"]);
  assert.match(second.stdout, /easycaptionkit-subtitles-talk holds the captions of another part of talk\.srt, so these are in easycaptionkit-subtitles-talk-2\./);
  assert.match(at(["subtitles", talks.srt]).stdout, /so these are in easycaptionkit-subtitles-talk-3\./);
  // The same part again goes back to its folder.
  assert.match(at(["subtitles", talks.srt, "--words-from", "122.5", "--lines", "1"]).stdout, /to \.[\\/]easycaptionkit-subtitles-talk:/);

  const folder = path.join(work, "easycaptionkit-subtitles-talk");
  const words = jsonOf(folder, "words.json");
  assert.ok(inPlace(words.words, 122.5));
  assert.equal(jsonOf(folder, "captions.json").words.wordsFrom, 122.5);
  const md = read(folder, "CAPTIONS.md");
  assert.match(md, /^115 words from talk\.srt \(an SRT file\), whose 2:02\.5 is where these subtitles begin, with times for whole lines only/m);
  assert.match(md, /^words\.json has them as read, with their times from the subtitles' own beginning, so it is given without words-from\. /m);
  const again = JSON.parse(/make the subtitles again from it: `(\{.*?\})`/.exec(md)[1]);
  assert.deepEqual(again, { command: "subtitles", words: [".", "easycaptionkit-subtitles-talk", "words.json"].join(path.sep), lines: 1, out: [".", "easycaptionkit-subtitles-talk"].join(path.sep) });

  const srt = read(folder, "captions.srt");
  words.words[0].text = "FIXED";
  fs.writeFileSync(path.join(folder, "words.json"), JSON.stringify(words));
  const rerun = h.runParams(again, { cwd: work });
  assert.equal(rerun.status, 0, rerun.stderr);
  assert.equal(read(folder, "captions.srt"), srt.replace("122b", "FIXED"));
  // The folder still says whose words it holds, and from where, for the run after the next too.
  assert.equal(h.runParams(again, { cwd: work }).status, 0);
  assert.equal(jsonOf(folder, "captions.json").words.origin.wordsFrom, 122.5);
  assert.match(read(folder, "CAPTIONS.md"), /^115 words from words\.json \(a words\.json from easycaptionkit, first read from talk\.srt, whose 2:02\.5 is where these subtitles begin\), with/m);

  // With words-from, the folder's own words would be moved a second time.
  const twice = h.runParams({ ...again, "words-from": 5 }, { cwd: work });
  assert.equal(twice.status, 1);
  assert.match(twice.stderr, /easycaptionkit-subtitles-talk[\\/]words\.json is the words\.json this run would write over, .* leave out --words-from\. For a part of that video, pick another --out/);
  assert.equal(jsonOf(folder, "words.json").words[0].text, "FIXED");
  // A part of another time does not take the fixed words' place.
  assert.match(at(["subtitles", talks.srt, "--words-from", "1:30"]).stdout, /to \.[\\/]easycaptionkit-subtitles-talk-4:/);
  // Given as --out, a folder of another part says what it held.
  assert.match(at(["subtitles", talks.srt, "--words-from", "1:30", "--out", "easycaptionkit-subtitles-talk-2"]).stdout, /held the files an earlier run made from .*talk\.srt from 1:12\.4 on, and this run replaced them\./);
});

test("the words.json of a whole talk, fixed once by hand, captions a part of it, and a demo's length is what is left of it", () => {
  const talk = out("talk-subtitles");
  assert.equal(run(["subtitles", talks.whisperx, "--out", talk]).status, 0);
  fs.writeFileSync(path.join(talk, "words.json"), read(talk, "words.json").replace('"72b"', '"seventytwo"'));
  const part = caption(["subtitles", path.join(talk, "words.json"), "--words-from", "1:12.4", "--out", out("talk-part")]);
  assert.equal(part.cues[0].words[0].text, "seventytwo");
  assert.ok(inPlace(part.cues.flatMap((c) => c.words).slice(1), 72.4));
  assert.equal(jsonOf(out("talk-part"), "words.json").from, "WhisperX or faster-whisper JSON");

  const steps = write("talk/steps.json", { kind: "demo", video: { file: "demo.mp4", duration: 20 }, steps: [{ start: 0, end: 5, note: "Open the page" }, { start: 8, end: 12, note: "Pick a plan" }, { start: 14, end: 19, note: "Pay for it" }] });
  const demo = caption(["subtitles", steps, "--words-from", "8", "--out", out("demo-part")]);
  assert.deepEqual(demo.cues.map((c) => c.text), ["Pick a plan", "Pay for it"]);
  assert.equal(demo.cues[0].start, 0);
  assert.equal(demo.cues.at(-1).end, 12);
  assert.equal(jsonOf(out("demo-part"), "words.json").demo.duration, 12);
});

// The notes a part of a demo has, each with its times there: [text, start, end].
// Its words follow one another.
const demoOf = (name, duration, ...steps) => write(`talk/${name}.json`, { kind: "demo", video: { file: "demo.mp4", duration }, steps: steps.map(([start, end, note]) => ({ start, end, note })) });
const seen = (file, from, lasts) => {
  const { words } = readWords(file, null, { from, lasts });
  assert.ok(words.every((w, i) => w.end > w.start && (!i || w.start >= words[i - 1].end - 1e-6)), JSON.stringify(words));
  return [...new Set(words.map((w) => w.seg))].map((seg) => words.filter((w) => w.seg === seg)).map((of) => [texts(of).join(" "), of[0].start, of.at(-1).end]);
};

test("a demo's note that is up where the clip begins or ends keeps all its words over the time it has left, and one with too little of it left is left out", () => {
  const steps = demoOf("long-steps", 20, [0, 8.5, "Open the pricing page and pick a plan"], [8.5, 14, "Pay for it with the card you like"], [14, 20, "Done"]);
  assert.deepEqual(seen(steps, 5, 7), [["Open the pricing page and pick a plan", 0, 3.5], ["Pay for it with the card you like", 3.5, 7]]);
  assert.deepEqual(seen(steps, 7.6, 8), [["Pay for it with the card you like", 0.9, 6.4], ["Done", 6.4, 8]]);
  assert.deepEqual(seen(steps, 2, 7.4), [["Open the pricing page and pick a plan", 0, 6.5]]);
  assert.deepEqual(seen(steps, 2, 3), [["Open the pricing page and pick a plan", 0, 3]]);

  // A note of 0.8 s with 0.7 or 0.3 of them left.
  const quick = demoOf("quick-steps", 9, [2, 2.8, "Open it now"], [2.8, 9, "Pay"]);
  assert.deepEqual(seen(quick, 2.1, 5), [["Open it now", 0, 0.7], ["Pay", 0.7, 5]]);
  assert.deepEqual(seen(quick, 2.5, 5), [["Pay", 0.3, 5]]);

  // 4.4 and the 23.3 s left of 27.7 make 27.699999999999996: the last note
  // is whole there, and each word stays at its own time.
  const dusty = demoOf("dusty-steps", 27.7, [0, 20, "Open it"], [20, 27.7, "Pay for it here"]);
  const starts = (part) => readWords(dusty, null, part).words.slice(-4).map((w) => w.start);
  starts({ from: 4.4 }).forEach((t, i) => assert.ok(Math.abs(t - (starts({})[i] - 4.4)) < 1e-5, `${starts({ from: 4.4 })} | ${starts({})}`));

  // From the words.json of the whole demo too, and in the subtitles.
  assert.equal(run(["subtitles", steps, "--out", out("demo-whole")]).status, 0);
  assert.deepEqual(seen(path.join(out("demo-whole"), "words.json"), 5, 7), seen(steps, 5, 7));
  const part = caption(["subtitles", steps, "--words-from", "5", "--out", out("demo-cut")]);
  assert.equal(part.cues.map((c) => c.text.replace(/\n/g, " ")).join(" "), "Open the pricing page and pick a plan Pay for it with the card you like Done");
  assert.equal(part.cues[0].start, 0);
});

test("a long note of a demo that ends with the clip is read to its last word, and a note with a blink of time there is left out", () => {
  const long = "Type the address of the person you want to have on your team, press the button under it, and then wait for the mail to come in";
  const steps = demoOf("tight-steps", 9, [0, 3.5, "Open the page"], [3.5, 5, long], [5, 9, "Done"]);
  assert.deepEqual(seen(steps, 1, 4), [["Open the page", 0, 2.5], [long, 2.5, 4]]);
  // Ended a hair before the clip does, and with 0.04 to 0.15 s of the next note in the clip.
  assert.deepEqual(seen(steps, 1, 4.03), [["Open the page", 0, 2.5], [long, 2.5, 4]]);
  for (const more of [0.04, 0.08, 0.15]) assert.deepEqual(seen(steps, 1, 2.5 + more), [["Open the page", 0, 2.5]], `${more}`);
  // One as short as a blink itself is not made to last by its half.
  const blink = demoOf("blink-steps", 9, [0, 4, "Open the page"], [4, 4.3, "Yes"], [4.3, 9, "Pay for it"]);
  assert.deepEqual(seen(blink, 1, 3.18), [["Open the page", 0, 3]]);
  assert.deepEqual(seen(blink, 1, 3.25), [["Open the page", 0, 3], ["Yes", 3, 3.25]]);
});

test("steps of a demo that begin together are shown together in a part of it too", () => {
  const steps = write("talk/together-steps.json", { kind: "demo", video: { file: "demo.mp4", duration: 9 }, steps: [{ start: 0, end: 4, action: "visit", label: "Open the page" }, { start: 5.012, end: 5.012, action: "visit", label: "Open /tel.html" }, { start: 5.012, end: 6.298, action: "click", label: "Click #next" }] });
  const cues = (...part) => caption(["subtitles", steps, ...part, "--out", out(`together-${part[1] || "whole"}`)]).cues.map((c) => [c.text.replace(/\n/g, " "), c.start]);
  assert.deepEqual(cues(), [["Open the page", 0], ["Open /tel.html Click #next", 5.012]]);
  assert.deepEqual(cues("--words-from", "5"), [["Open /tel.html Click #next", 0.012]]);
  assert.deepEqual(cues("--words-from", "5.1"), [["Open /tel.html Click #next", 0]]);
  assert.deepEqual(cues("--words-from", "5.3"), [["Open /tel.html Click #next", 0]]);
});

test("a part of a demo with no note to read says so, with the time of the next note, and not that the notes are over", () => {
  const steps = demoOf("quiet-steps", 60, [0, 3, "Open the pricing page and pick a plan"], [45, 60, "Send the form"]);
  const refused = (from, lasts, file = steps) => {
    try {
      readWords(file, null, { from, lasts });
    } catch (err) {
      return err.message.replace(/^(.*?)(?:[A-Z]:)?[\\/]\S*[\\/](\S+\.json)/, "$1$2");
    }
    return "nothing refused";
  };
  // The first note is up to 10 s, the second one from 45 s to 55 s.
  assert.match(refused(20, 12), /^No word in quiet-steps\.json is said in this video, which --words-from makes the part from 0:20 to 0:32: the next one starts at 0:45, and the last one ends at 0:55\. A part nobody speaks in has no captions;/);
  assert.match(refused(56, 4), /^No word in quiet-steps\.json is said after 0:56, .* the last one ends at 0:55\./);
  // Less than a second of a note is in the part, at its beginning, at its end or at both.
  const little = (part) => new RegExp(`^Every note of quiet-steps\\.json that is up in this video, which --words-from makes the part from ${part}, has less than a second there, too little to read it\\. A part with no note to read has no captions; where there should be one, --words-from is another time$`);
  assert.match(refused(9.2, 12), little("0:09\\.2 to 0:21\\.2"));
  assert.match(refused(20, 25.5), little("0:20 to 0:45\\.5"));
  assert.match(refused(54.4), little("0:54\\.4 to 1:00"));
  const endless = write("talk/endless-steps.json", { kind: "demo", steps: [{ start: 0, end: 9, note: "Open it" }] });
  assert.match(refused(8.5, undefined, endless), /^Every note of endless-steps\.json that is up in this video, which --words-from makes the part from 0:08\.5 on, has less than a second there/);
});

test("a run over another font keeps words-from only where it reads the run's own words file", () => {
  const { captionParams } = require("../skills/easycaptionkit/scripts/lib/report");
  const ran = { video: "clip.mp4", words: "talk.json", wordsFrom: 72.4 };
  assert.equal(captionParams(ran, "out/words.json", "out")["words-from"], undefined);
  assert.equal(captionParams(ran, "talk.json", "out", { font: "Inter", wordsFrom: ran.wordsFrom })["words-from"], 72.4);
});

test("a clip lights the word of the talk that is said in its picture, tells nothing of the talk behind it, and a second clip of the same name goes to a folder of its own", { skip: skipDrawn }, () => {
  // One word is said at 101 s of the talk and one at 106 s: the first clip begins at 100.5, the second at 104.
  const talk = write("talk/two.json", [{ text: "first", start: 20, end: 21 }, { text: "one", start: 101, end: 101.5 }, { text: "two", start: 106, end: 106.5 }, { text: "last", start: 170, end: 171 }]);
  const work = path.join(dir, "clips");
  for (const [name, seconds] of [["a", 2], ["b", 3]]) {
    fs.mkdirSync(path.join(work, name), { recursive: true });
    fs.copyFileSync(blackVideo(`black-${name}.mp4`, { width: 540, height: 960, seconds }), path.join(work, name, "tiktok.mp4"));
  }
  const kit = h.fontKit("clips-fonts", { status: "commercial" });
  const args = (name, from) => [path.join(name, "tiktok.mp4"), "--words", talk, "--words-from", from, "--style", "word", "--highlight", "#00ff00", "--fonts", kit];
  const runs = [["a", "1:40.5", "easycaptionkit-tiktok", "one", 15], ["b", "104", "easycaptionkit-tiktok-2", "two", 60]].map(([name, from, folder, word, frame]) => {
    const r = run(args(name, from), { cwd: work });
    assert.equal(r.status, 0, r.stderr);
    const json = jsonOf(path.join(work, folder), "captions.json");
    assert.deepEqual(json.cues.map((c) => c.text), [word]);
    const lit = litFrames(path.join(work, folder, "captioned.mp4"), json.layout.band, 540);
    assert.equal(lit.findIndex((f) => f.green > 0), frame, folder);
    assert.ok(!json.notes.some((n) => /belong to this video|left out\./.test(n) && !/captioned\.mp4 keeps/.test(n)), json.notes.join("\n"));
    return r;
  });
  assert.match(runs[0].stdout, /^ {2}Words {5}from two\.json, from 1:40\.5 on, where this video begins$/m);
  assert.match(runs[1].stdout, /easycaptionkit-tiktok holds the captions of another tiktok\.mp4, so these are in easycaptionkit-tiktok-2\./);
  const md = read(path.join(work, "easycaptionkit-tiktok"), "CAPTIONS.md");
  assert.match(md, /^1 word from two\.json \(a JSON list of words with times\), whose 1:40\.5 is where this video begins, each with its own time\.$/m);
  assert.match(md, /^words\.json has them as read, with their times from this video's own beginning, so it is given without words-from\. /m);
  // The run from words.json has the clip's times, the one in the free font reads the talk's words again.
  assert.equal(JSON.parse(/make the video again from it: `(\{.*?\})`/.exec(md)[1])["words-from"], undefined);
  assert.equal(JSON.parse(/make the video again with it as the font: `(\{.*?\})`/.exec(md)[1])["words-from"], 100.5);
  // Another time for the same clip goes to the clip's folder, as it is told by its video.
  const moved = run([...args("a", "105.5"), "--json"], { cwd: work });
  assert.equal(moved.status, 0, moved.stderr);
  assert.deepEqual([JSON.parse(moved.stdout).cues[0].text, JSON.parse(moved.stdout).words.wordsFrom], ["two", 105.5]);
  assert.equal(jsonOf(path.join(work, "easycaptionkit-tiktok"), "captions.json").words.wordsFrom, 105.5);
  // Nobody speaks there.
  const silent = run(args("b", "110"), { cwd: work });
  assert.equal(silent.status, 1);
  assert.match(silent.stderr, /the part from 1:50 to 1:53: the next one starts at 2:50, and the last one ends at 2:51\./);
});

test("the subtitles of a clip tell nothing of the talk behind it, and without words-from the note on its words says when to give it", { skip }, () => {
  const clip = blackVideo("subtitled-clip.mp4", { width: 320, height: 180, seconds: 5 });
  const part = caption(["subtitles", talks.openai, "--video", clip, "--words-from", "1:12.4", "--out", out("clip-subtitles")]);
  const words = part.cues.flatMap((c) => c.words);
  assert.deepEqual([words[0].text, words.at(-1).text, words.length], ["72b", "77a", 10]);
  assert.ok(inPlace(words, 72.4), JSON.stringify(words));
  assert.ok(!part.notes.some((n) => /belong to this video|left out/.test(n)), part.notes.join("\n"));
  const whole = run(["subtitles", talks.openai, "--video", clip, "--out", out("whole-on-clip")]);
  assert.match(whole.stdout, /words start after the video ends .* Check that the words belong to this video, or give --words-from where they are those of a longer one it was cut out of\./);
});

test("words fixed by hand that are those of another part of the talk are not said to be kept by a run of this one", () => {
  const folder = out("fixed-part");
  const from = (...time) => run(["subtitles", talks.whisperx, ...time.flatMap((t) => ["--words-from", t]), "--out", folder]);
  assert.equal(from("1:13.1").status, 0);
  const fixed = path.join(folder, "words.json");
  fs.writeFileSync(fixed, fs.readFileSync(fixed, "utf8").replace('"74a"', '"seventyfour"'));
  const before = read(folder, "captions.srt");
  // The same time: the run that keeps the fixes, as ever.
  assert.match(from("73.1").stderr, /holds words fixed by hand, and this run would replace them with the words of whisperx\.json\. To start again .* To keep the fixes, make the run /);
  // Another one, and none: that run would write the captions of the first time again.
  const other = (now) => new RegExp(`fixed-part[\\\\/]words\\.json\\W+holds words fixed by hand, and this run would replace them with the words of whisperx\\.json\\. Those are the words from 1:13\\.1 on, and this run takes them ${now}, so it cannot keep the fixes\\. Move \\S+fixed-part[\\\\/]words\\.json\\W+away or pick another --out, and fix the words again after the run\\n$`);
  for (const [time, now] of [[["1:11.3"], "from 1:11\\.3 on"], [[], "from their beginning"]]) {
    const refused = from(...time);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, other(now));
    assert.doesNotMatch(refused.stderr, /make the run/);
  }
  assert.equal(read(folder, "captions.srt"), before);
  // After what it says, the run goes, with the words of the right time.
  fs.renameSync(fixed, path.join(dir, "fixed-away.json"));
  assert.equal(from("1:11.3").status, 0);
  assert.match(read(folder, "captions.srt"), /-->.*\n71b 72a /);
});

test("subtitles asked for in the folder of a captioned part: the run that takes the words fixed there is given for that part alone", { skip }, function () {
  if (!/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  const clip = blackVideo("captioned-part.mp4", { width: 320, height: 180, seconds: 3 });
  const folder = out("captioned-part");
  assert.equal(run([clip, "--words", talks.whisperx, "--words-from", "1:13", "--libass", "--out", folder], { env: h.onPath() }).status, 0);
  const fixed = path.join(folder, "words.json");
  fs.writeFileSync(fixed, fs.readFileSync(fixed, "utf8").replace('"74a"', '"seventyfour"'));
  const asked = (time) => run(["subtitles", talks.whisperx, "--video", clip, "--words-from", time, "--out", folder]).stderr;
  assert.match(asked("73"), /holds the captioned video of an earlier run.* To make them from the words fixed by hand there, in a folder of their own, make the run /);
  assert.match(asked("74"), /holds the captioned video of an earlier run.* Pick another --out\n$/);
});

test("a demo's steps on a part of its video: a note only where the part is longer than what is left of the demo", { skip }, function () {
  if (!/ ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout)) return this.skip("this ffmpeg has no libass");
  const steps = write("talk/demo-steps.json", { kind: "demo", video: { file: "demo.mp4", duration: 10 }, steps: [{ start: 0, end: 3, note: "Open it" }, { start: 6, end: 9, note: "Close it" }] });
  const clip = blackVideo("demo-clip.mp4", { width: 320, height: 180, seconds: 3 });
  const notes = (from) => caption([clip, "--words", steps, "--words-from", from, "--libass", "--out", out(`demo-${from}`)], { env: h.onPath() }).notes.filter((n) => /steps\.json is for/.test(n));
  assert.deepEqual(notes("5"), []);
  assert.deepEqual(notes("8"), ["steps.json is for a video that goes on for 2.0 s from 0:08, and this one is 3.0 s. The captions follow the steps' times."]);
});

test("--help, the README and SKILL.md say when words-from is given and when it is not", () => {
  const flat = (text) => text.replace(/\s+/g, " ");
  const file = (...name) => flat(fs.readFileSync(path.join(__dirname, "..", ...name), "utf8"));
  assert.ok(flat(run(["--help"]).stdout).includes("the words are those of a longer video, as a whole talk's, and this one begins at that time of it, e.g. 12:30, 1:02:05.5 or 750: the --from a reframekit clip was cut with. Not for words made from this video itself"));
  assert.ok(file("README.md").includes("with `--words-from 12:30`, the transcript of a whole talk captions the clip that begins at 12:30 of it."));
  assert.ok(file("README.md").includes("Words made from the clip itself take no `--words-from`."));
  assert.ok(file("README.md").includes("a note that is up when the part begins or ends keeps all its words, over the time it has left there, or is left out where that is too short to read it."));
  const skill = file("skills", "easycaptionkit", "SKILL.md");
  assert.ok(skill.includes('`"words-from": "12:30"` says that the words are those of a longer video and that this one begins at 12:30 of it'));
  assert.ok(skill.includes("a note that is up when the part begins or ends keeps all its words, or is left out where too little time is left to read it."));
  assert.ok(skill.includes("Leave it out when the words were made from this video itself"));
  assert.ok(skill.includes("Where you do not know the time the clip was cut at, ask the user for it."));
  assert.ok(skill.includes("Where the message names two times in place of a run, the words fixed there are those of another part of the longer video"));
});
