"use strict";

// A video with more than one sound track, as a Mac's recorder writes the
// computer's own sound on one and the microphone on another: which of them
// captioned.mp4 has, copied or as one, at which second and how loud, and what
// a run says of it. tracks.test.js holds the rule and the adding.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");
const { findChrome } = require("../skills/easycaptionkit/scripts/lib/chrome");
const { dir, ffmpeg, hasFfmpeg, probe, audioMd5, evenWords, write, runParams } = require("./helpers");
const labels = require("./fixtures/chan");

// libass draws the captions where this ffmpeg has it, which needs no Chrome.
const libass = hasFfmpeg && / ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout);
const skip = (!hasFfmpeg && "needs ffmpeg") || (!libass && !findChrome() && "needs libass or Chrome");

// The computer's sound, quiet and in stereo, and a voice of one channel at another
// rate: [hertz, peak, channels, rate].
const SYSTEM = [300, 0.03, 2, 48000];
const VOICE = [1000, 0.25, 1, 44100];
const SILENT = [300, 0, 2, 48000];
const OFF = [2000, 0.1, 1, 48000];
const PICTURE = ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast"];

// A video of 4 seconds with those two, or the `sounds` given. `on` says which a player
// has on, `begins` and `lasts` when the last is there, `shown` when the picture begins,
// `groups` which tracks stand for one another, where ffmpeg's own are not meant, and
// `jump` how many seconds the times of the second one jump at 2.
function film(name, { sounds = [SYSTEM, VOICE], on = sounds.map(() => true), begins = 0, lasts = 4, shown = 0, groups = null, jump = 0, more = [] } = {}) {
  const file = path.join(dir, name);
  const input = ([hz, peak, channels, rate], n) => {
    const last = n === sounds.length - 1;
    return [...(last && begins ? ["-itsoffset", String(begins)] : []), "-f", "lavfi", "-i", `aevalsrc=${Array.from({ length: channels }, () => `${peak}*sin(2*PI*${hz}*t)`).join("|")}:s=${rate}:d=${last ? lasts : 4}`];
  };
  ffmpeg([
    ...(shown ? ["-itsoffset", String(shown)] : []), "-f", "lavfi", "-i", `testsrc2=s=360x640:r=10:d=${4 - shown}`, ...sounds.flatMap(input),
    "-map", "0:v", ...sounds.flatMap((_, n) => ["-map", `${n + 1}:a`]), ...PICTURE, ...(jump ? ["-filter:a:1", `asetpts='PTS+gte(T,2)*${jump}/TB'`] : []), "-c:a", "aac", "-b:a", "160k", ...on.flatMap((is, n) => [`-disposition:a:${n}`, is ? "default" : "0"]), ...more, file,
  ]);
  if (groups) {
    const bytes = fs.readFileSync(file);
    let n = -1;
    for (let at = bytes.indexOf("tkhd"); at >= 0; at = bytes.indexOf("tkhd", at + 4)) if (n++ >= 0) bytes.writeInt16BE(groups[n - 1], at + 38);
    fs.writeFileSync(file, bytes);
  }
  return file;
}

// A sound track of a file on its own clock, in two channels at 48 kHz, of which
// ffmpeg gives a mono one 3 dB less.
const samples = new Map();
function heard(file, track = 0) {
  const key = `${file} ${track}`;
  if (!samples.has(key)) {
    const r = spawnSync("ffmpeg", ["-nostdin", "-v", "error", "-i", file, "-map", `0:a:${track}`, "-af", "aresample=48000:async=1:first_pts=0", "-ac", "2", "-f", "f32le", "-"], { maxBuffer: 1 << 28 });
    assert.equal(r.status, 0, String(r.stderr));
    samples.set(key, new Float32Array(new Uint8Array(r.stdout).buffer));
  }
  return samples.get(key);
}

// How loud a tone is there between two seconds, on one side.
function level(file, [hz], { from = 0.3, to = 3.5, side = 0, track = 0 } = {}) {
  const x = heard(file, track);
  let [s, c] = [0, 0];
  for (let i = Math.round(from * 48000); i < Math.round(to * 48000); i++) {
    const w = (2 * Math.PI * hz * i) / 48000;
    s += (x[2 * i + side] || 0) * Math.sin(w);
    c += (x[2 * i + side] || 0) * Math.cos(w);
  }
  return (2 * Math.hypot(s, c)) / Math.round((to - from) * 48000);
}
const db = (x) => 20 * Math.log10(x);
// The voice is that much louder than the other in the videos.
const APART = db(VOICE[1] / SYSTEM[1]);

// The second a tone begins, to a hundredth.
function begin(file, tone) {
  const most = level(file, tone, { from: 2.5, to: 3.5 });
  for (let t = 0; t < 4; t += 0.01) if (level(file, tone, { from: t, to: t + 0.02 }) > most / 2) return t + 0.01;
  return Infinity;
}

const words = () => write("sounds-words.json", { words: evenWords("a voice on a track", { start: 0.3, each: 0.5, gap: 0.1 }) });
const params = (video, more = {}, name = path.basename(video)) => ({ video, words: words(), out: path.join(dir, `sounds-${name}`), ...(libass && more.command !== "subtitles" ? { libass: true } : {}), ...more });
function run(video, more, name) {
  const given = params(video, more, name);
  const r = runParams({ ...given, json: true });
  assert.equal(r.status, 0, r.stderr);
  const report = JSON.parse(r.stdout);
  const file = path.join(given.out, "captioned.mp4");
  const sounds = probe(file).streams.filter((s) => s.codec_type === "audio");
  return { out: given.out, report, file, sounds, on: sounds.map((s) => s.disposition.default), notes: report.notes.filter((note) => /sound|Together/i.test(note)) };
}
const both = (file, times) => {
  for (const side of [0, 1]) {
    const apart = db(level(file, VOICE, { ...times, side }) / level(file, SYSTEM, { ...times, side }));
    assert.ok(Math.abs(apart - APART) < 0.5, `the voice is ${apart.toFixed(2)} dB over the other, not ${APART.toFixed(2)}`);
  }
};
const alone = (file, one, other) => assert.ok(db(level(file, one) / level(file, other)) > 40, `the other tone is ${db(level(file, one) / level(file, other)).toFixed(1)} dB under it`);
const near = (a, b, by, what) => assert.ok(Math.abs(a - b) <= by, `${what}: ${a}, not ${b}`);
// A track as JSON names it, once made.
const ONE = { codec: "aac", channels: 2, rate: 48000, copied: false, tracks: [1, 2] };

test("a sound whose channels ffmpeg's converter or its AAC encoder has no place for is in captioned.mp4, each channel where it belongs", { skip }, () => {
  // Each channel has a tone of its own, 300 Hz and on, in PCM, and the names given it.
  const made = (name, tracks, names) => {
    const file = path.join(dir, name);
    const tone = (n) => `0.1*sin(2*PI*${300 * n}*t)`;
    let n = 0;
    ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=360x640:r=10:d=4", ...tracks.flatMap(([count, said]) => ["-f", "lavfi", "-i", `aevalsrc=${Array.from({ length: count }, () => tone(++n)).join("|")}:s=48000:d=4${said}`]), "-map", "0:v", ...tracks.flatMap((_, at) => ["-map", `${at + 1}:a`]), ...PICTURE, "-c:a", "pcm_s16le", "-disposition:a", "default", file]);
    if (names) labels(file, names);
    return { file, layouts: probe(file).streams.flatMap((one) => (one.codec_type === "audio" ? [one.channel_layout] : [])) };
  };
  // In which channel of the only sound of a file each of `count` tones is, by its loudness.
  const where = (file, channels, count) =>
    Array.from({ length: count }, (_, n) =>
      Array.from({ length: channels }, (_, at) => at).filter((at) => {
        const r = spawnSync("ffmpeg", ["-nostdin", "-v", "error", "-i", file, "-map", "0:a:0", "-af", `pan=mono|c0=c${at}`, "-ar", "48000", "-f", "f32le", "-"], { maxBuffer: 1 << 28 });
        const x = new Float32Array(new Uint8Array(r.stdout).buffer);
        let [a, b] = [0, 0];
        for (let i = 24_000; i < 72_000; i++) {
          a += x[i] * Math.sin((2 * Math.PI * 300 * (n + 1) * i) / 48_000);
          b += x[i] * Math.cos((2 * Math.PI * 300 * (n + 1) * i) / 48_000);
        }
        return Math.hypot(a, b) / 24_000 > 0.08;
      }),
    );
  // One channel named the left, as an editing program writes each on a track of its own.
  const one = made("named-left.mov", [[1, ":c=FL"]]);
  let got = run(one.file);
  assert.deepEqual([got.sounds.map((s) => [s.codec_name, s.channels]), where(got.file, 1, 1)], [[["aac", 1]], [[0]]]);
  // Two of them, a left and a right one, are one sound in stereo.
  const pair = made("named-pair.mov", [[1, ":c=FL"], [1, ":c=FR"]]).file;
  got = run(pair);
  assert.deepEqual([got.sounds.map((s) => [s.codec_name, s.channels]), where(got.file, 2, 2)], [[["aac", 2]], [[0], [1]]]);
  // One microphone on a recorder with two inputs: its voice on the left one, on the right next to nothing.
  const hiss = path.join(dir, "named-hiss.mov");
  ffmpeg(["-i", pair, "-map", "0", "-c:v", "copy", "-c:a", "pcm_s16le", "-filter:a:1", "volume=-34dB", "-disposition:a", "default", hiss]);
  got = run(hiss);
  assert.deepEqual([got.sounds.map((s) => [s.codec_name, s.channels]), where(got.file, 2, 2)], [[["aac", 2]], [[0, 1], []]]);
  // A left and a right total, and the middle one beside its bass.
  for (const [name, count, said, channels, are] of [["totals", 2, ":c=downmix", 2, [[0], [1]]], ["middle", 2, ":c=FC+LFE", 2, [[0, 1], []]]]) {
    got = run(made(`${name}.mov`, [[count, said]]).file);
    assert.deepEqual([got.sounds.map((s) => [s.codec_name, s.channels]), where(got.file, channels, count)], [[["aac", channels]], are], name);
  }
  // An AC-3's two at the sides, which no AAC holds by a number, are the two behind beside a
  // middle one that is silent, and of four in use without a name none is lost.
  for (const [name, wide, said, layout, names] of [["sides", 4, ":c=quad(side)", "5.0"], ["corners", 4, ":c=quad", "5.0"], ["five", 5, ":c=5.0(side)", "5.0"], ["six", 6, ":c=5.1(side)", "5.1"], ["numbered", 6, ":c=5.1", "7.1", [1, 2, 65537, 65538, 65539, 65540]]]) {
    const film = made(`${name}.mov`, [[wide, said]], names);
    if (names && !/UNK/.test(film.layouts[0])) continue;
    got = run(film.file);
    assert.deepEqual([got.sounds.map((s) => s.channel_layout), where(got.file, got.sounds[0].channels, names ? 6 : 3)], [[layout], names ? [[0], [1], [4], [5], [6], [7]] : [[0], [1], [wide === 4 ? 3 : 2]]], name);
  }
  // Two sides that are alike with the bass alone beside them: in an AAC of these three
  // ffmpeg's encoder loses one of the two for moments.
  const alike = path.join(dir, "alike.mov");
  ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=360x640:r=10:d=4", "-f", "lavfi", "-i", "aevalsrc=0.1*sin(2*PI*300*t)|0.1*sin(2*PI*300*t)|0:s=48000:d=4:c=2.1", ...PICTURE, "-c:a", "pcm_s16le", alike]);
  got = run(alike);
  assert.deepEqual([got.sounds.map((s) => s.channel_layout), where(got.file, 6, 1)], [["5.1"], [[0, 1]]]);
  // ffmpeg before 7 knows no such names. What iMovie makes of a MiniDV tape has two
  // channels that are not in use beside the left and the right one.
  const tape = made("tape.mov", [[4, ""]], [1, 2, 0, 0]);
  if (/UNSD/.test(tape.layouts[0])) {
    got = run(tape.file);
    assert.deepEqual([got.sounds.map((s) => [s.codec_name, s.channels]), where(got.file, 2, 4)], [[["aac", 2]], [[0], [1], [], []]]);
  }
  // A film's six, as editing programs order them: left, middle, right, both sides, bass.
  // An AAC has them as left, right, middle, bass, both sides.
  const six = made("six.mov", [[6, ":c=5.1"]], [1, 3, 2, 10, 11, 4]);
  if (/^6 channels/.test(six.layouts[0])) {
    got = run(six.file);
    assert.deepEqual([got.sounds.map((s) => [s.codec_name, s.channels]), where(got.file, 6, 5)], [[["aac", 6]], [[0], [2], [1], [4], [5]]]);
  }
});

test("a voice on one side alone is on both in captioned.mp4, as loud as it was, and one whose sides take each other away too", { skip }, () => {
  const voice = "0.25*sin(2*PI*1000*t)";
  const sides = (name, left, right, codec = ["-c:a", "aac", "-b:a", "160k"]) => {
    const file = path.join(dir, name);
    ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=360x640:r=10:d=4", "-f", "lavfi", "-i", `aevalsrc=${left}|${right}:s=48000:d=4`, "-map", "0:v", "-map", "1:a", ...PICTURE, ...codec, file]);
    return file;
  };
  const single = "as a microphone on one input of an audio interface is recorded. captioned.mp4 has it on both.";
  // An open input hisses, 73 dB under full scale, and a camera writes its sound as PCM.
  for (const [name, left, right, wanted, codec, from] of [
    ["left.mp4", voice, "0", `The sound is on the left side alone, ${single}`],
    ["right.mov", "0.0003*(2*random(0)-1)", voice, `The sound is on the right side alone, ${single}`, ["-c:a", "pcm_s16le"], "pcm_s16le"],
    ["against.mkv", voice, `-${voice}`, "The two sides of the sound take each other away, as a cable wired the other way round gives them: on a phone's one speaker little or nothing of it is heard. captioned.mp4 has it on both."],
  ]) {
    const { file, report, sounds } = run(sides(name, left, right, codec));
    assert.deepEqual(report.notes.filter((note) => /side/.test(note)), [wanted]);
    assert.deepEqual(sounds.map((s) => [s.codec_name, s.channels, s.disposition.default]), [["aac", 2, 1]]);
    assert.deepEqual(report.output.audio, [{ codec: "aac", channels: 2, rate: 48000, copied: false, from: from || "aac" }]);
    for (const side of [0, 1]) near(db(level(file, VOICE, { side })), db(0.25), 0.3, `${name}, side ${side}`);
    const x = heard(file);
    const apart = x.reduce((most, v, i) => (i % 2 ? most : Math.max(most, Math.abs(v - x[i + 1]))), 0);
    // The encoder writes what hisses as noise, and a decoder makes one for each side.
    assert.ok(apart < 0.003, `${name}: the sides differ by ${apart}`);
    near(begin(file, VOICE), 0.01, 0.02, "it begins where it did");
  }
  // A beep of the computer's on both sides, for a moment, is not cut off at full scale.
  const beep = "0.8*sin(2*PI*600*t)*gte(t\\,2)*lt(t\\,2.01)";
  const loud = heard(run(sides("beep.mp4", `0.5*sin(2*PI*1000*t)+${beep}`, beep)).file);
  const top = (from, to) => loud.subarray(2 * Math.round(48000 * from), 2 * Math.round(48000 * to)).reduce((most, v) => Math.max(most, Math.abs(v)), 0);
  assert.ok(top(1.9, 2.1) > 0.7 && top(1.9, 2.1) < 0.95, `the beep reaches ${top(1.9, 2.1)}`);
  near(top(3, 3.5), 0.5, 0.03, "the voice after it");
  // One with a quieter side is copied, as any other.
  const quieter = sides("quieter.mp4", voice, `0.2*${voice}`);
  const { file, report } = run(quieter);
  assert.deepEqual(report.notes.filter((note) => /side/.test(note)), []);
  assert.equal(audioMd5(file), audioMd5(quieter));
});

test("of two sound tracks the one on one side alone is on both, beside the other as it is", { skip }, () => {
  const file = path.join(dir, "one-of-two.mp4");
  ffmpeg(["-i", film("two-first.mp4"), "-f", "lavfi", "-i", "aevalsrc=0|0.25*sin(2*PI*1000*t):s=48000:d=4", "-map", "0:v", "-map", "0:a:0", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", file]);
  const { file: made, report, sounds } = run(file, { "sound-tracks": "1,2" });
  both(made);
  assert.equal(sounds.length, 1);
  const said = report.notes.filter((note) => /sound track/i.test(note));
  // As loud as the video has it, a tone of 0.25 on one side: 3 LUFS less than on both.
  assert.ok(Math.abs(Number(/and 2 \(stereo, (\S+) LUFS/.exec(said[0])[1]) + 15) < 1.2, said[0]);
  assert.equal(said[1], "Sound track 2 is on the right side alone, as a microphone on one input of an audio interface is recorded. captioned.mp4 has it on both.");
});

test("a sound track that lacks a few packets stays beside the picture where it is made one with another", { skip }, () => {
  // A tone for a second, then some hundredths of nothing, not even silence, then a voice half a second on.
  const part = (name, sound) => {
    ffmpeg(["-f", "lavfi", "-i", `aevalsrc=${sound}`, "-c:a", "aac", "-b:a", "128k", path.join(dir, name)]);
    return `file '${path.join(dir, name)}'`;
  };
  const list = path.join(dir, "hole.txt");
  fs.writeFileSync(list, [part("hole-a.m4a", "0.2*sin(2*PI*300*t):s=48000:d=1"), "duration 1.08", part("hole-b.m4a", "0.25*sin(2*PI*1000*t)*gte(t\\,0.5):s=48000:d=2.5")].join("\n"));
  const file = path.join(dir, "hole.mp4");
  ffmpeg(["-i", film("hole-first.mp4"), "-f", "concat", "-safe", "0", "-i", list, "-map", "0:v", "-map", "0:a:0", "-map", "1:a", "-c", "copy", file]);
  // Where the voice is by the times of its packets, and where ffmpeg has it that lets a
  // tenth of a second go.
  const [held, loose] = [":min_hard_comp=0.001", ""].map((most, n) => {
    const wav = path.join(dir, `hole-${n}.wav`);
    ffmpeg(["-i", file, "-map", "0:a:1", "-af", `aresample=48000:async=1:first_pts=0${most}`, wav]);
    return begin(wav, VOICE);
  });
  assert.ok(held - loose > 0.035, `${held}, ${loose}`);
  const { file: made, sounds } = run(file, { "sound-tracks": "1,2" });
  assert.equal(sounds.length, 1);
  near(begin(made, VOICE), held, 0.011, "the voice begins where it did");
});

test("a track whose times jump, as in a damaged file, is heard as far as the picture goes, and captioned.mp4 is no longer than that", { skip }, () => {
  // By hours, by the minutes a computer slept, and in a file whose index says nothing of it.
  for (const [video, more] of [[film("jump.mp4", { jump: 7200 })], [film("jump-11.mp4", { jump: 660 })], [film("jump-11.mkv", { jump: 660 }), { "sound-tracks": "1,2" }]]) {
    const { file, notes, sounds } = run(video, more);
    both(file, { from: 0.3, to: 1.7 });
    assert.ok(level(file, SYSTEM, { from: 2.3, to: 3.5 }) > 0.01);
    assert.ok(level(file, VOICE, { from: 2.3, to: 3.5 }) < 0.0001);
    assert.equal(sounds.length, 1);
    assert.ok(Math.abs(Number(probe(file).format.duration) - 4) < 0.1, probe(file).format.duration);
    assert.equal(notes.length, 2, notes.join("\n"));
    assert.match(notes[0], more ? /as --sound-tracks says/ : /both play together/);
    assert.equal(notes[1], "The times of sound track 2 of the video jump to long after the rest of it, as in a damaged file, so it is heard up to 4.0 s.");
  }
});

test("two sound tracks a player plays together are one in captioned.mp4, as loud as in the video, and the run says so", { skip }, () => {
  const video = film("both.mp4", { more: ["-metadata:s:a", "language=deu"] });
  const { report, file, sounds, on, notes, out } = run(video);
  assert.deepEqual([sounds.map((s) => [s.codec_name, s.channels, s.sample_rate]), on], [[["aac", 2, "48000"]], [1]]);
  assert.equal(sounds[0].tags.language, "deu");
  both(file);
  // Nothing is scaled where the sum stays under full scale, and a mono voice keeps its level on both sides.
  for (const side of [0, 1]) near(db(level(file, VOICE, { side })), db(VOICE[1]), 0.3, "the voice's level");
  assert.deepEqual(report.output.audio, [ONE]);
  assert.deepEqual(report.video.audio, [{ codec: "aac", channels: 2, rate: 48000 }, { codec: "aac", channels: 1, rate: 44100 }]);
  assert.equal(notes.length, 1, notes.join("\n"));
  const said = /^The video has 2 sound tracks, and both play together: 1 \(stereo, (-\d+\.\d) LUFS\) and 2 \(mono, (-\d+\.\d) LUFS\)\. captioned\.mp4 has them as one\. For one alone give its number, as --sound-tracks 2\.$/.exec(notes[0]);
  assert.ok(said, notes[0]);
  // The meter hears both tones on two sides, the higher one a little louder.
  near(Number(said[2]) - Number(said[1]), APART, 1.5, "the two in the note");
  const md = fs.readFileSync(path.join(out, "CAPTIONS.md"), "utf8");
  assert.ok(md.includes("both play together"));
  assert.match(md, /\| captioned\.mp4 \| .*, sound tracks 1 and 2 as one, made AAC \|/);
});

test("where one of two sound tracks is played, captioned.mp4 keeps both as they were, with that one on, and --sound-tracks takes any of them", { skip }, () => {
  // Off, or on in place of the other, as OBS writes its tracks.
  for (const [name, more] of [["off.mp4", { on: [true, false] }], ["instead.mov", { groups: [1, 1] }]]) {
    const video = film(name, more);
    const plain = run(video);
    assert.deepEqual(plain.on, [1, 0], name);
    assert.equal(audioMd5(plain.file), audioMd5(video));
    alone(plain.file, SYSTEM, VOICE);
    assert.ok(level(plain.file, VOICE, { track: 1 }) > 0.15);
    assert.deepEqual(plain.notes, ["The video has 2 sound tracks, and captioned.mp4 keeps both, of which a player plays track 1 (stereo). For another give its number, as --sound-tracks 2, or --sound-tracks 1,2 for two as one."]);
    const second = run(video, { "sound-tracks": 2 }, `${name}-2`);
    alone(second.file, VOICE, SYSTEM);
    assert.deepEqual([second.on, second.report.output.audio], [[1], [{ codec: "aac", channels: 1, rate: 44100, copied: true, tracks: [2] }]]);
    assert.deepEqual(second.notes, ["captioned.mp4 has the video's sound track 2 (mono), as --sound-tracks says."]);
    // The run CAPTIONS.md gives to fix a word takes the same one.
    assert.match(fs.readFileSync(path.join(second.out, "CAPTIONS.md"), "utf8"), /make the video again from it: `\{[^`]*"sound-tracks":"2"/);
    const asked = run(video, { "sound-tracks": [2, 1] }, `${name}-12`);
    both(asked.file);
    assert.deepEqual([asked.on, asked.report.output.audio], [[1], [ONE]]);
    assert.match(asked.notes[0], /^captioned\.mp4 has the video's sound tracks 1 \(stereo, -\d+\.\d LUFS\) and 2 \(mono, -\d+\.\d LUFS\) as one, as --sound-tracks says\.$/);
  }
  const { on, notes } = run(film("second-on.mp4", { on: [false, true] }));
  assert.deepEqual(on, [0, 1]);
  assert.match(notes[0], /of which a player plays track 2 \(mono\)\. For another give its number, as --sound-tracks 1,/);
});

test("a track in which nothing is heard is left out beside one that is, and the other is copied", { skip }, () => {
  for (const [name, sounds, said, has] of [["silent-first.mp4", [SILENT, VOICE], /1 \(stereo, silent\) and 2 \(mono, -\d+\.\d LUFS\)/, "track 2, as nothing is heard in track 1"], ["silent-second.mp4", [VOICE, SILENT], /1 \(mono, -\d+\.\d LUFS\) and 2 \(stereo, silent\)/, "track 1, as nothing is heard in track 2"]]) {
    const video = film(name, { sounds });
    const { file, sounds: made, on, notes, report } = run(video);
    assert.deepEqual([made.length, on, made[0].channels], [1, [1], 1], name);
    assert.deepEqual(report.output.audio, [{ codec: "aac", channels: 1, rate: 44100, copied: true }]);
    assert.ok(level(file, VOICE) > 0.15);
    assert.match(notes[0], said);
    // Nobody is sent to the one in which nothing is heard.
    assert.ok(notes[0].endsWith(`play together: ${said.exec(notes[0])[0]}. captioned.mp4 has ${has}.`), notes[0]);
  }
  const { notes, report } = run(film("silent-third.mp4", { sounds: [SYSTEM, VOICE, SILENT] }));
  assert.deepEqual(report.output.audio.map((a) => a.tracks), [[1, 2]]);
  assert.match(notes[0], /and they all play together: .*\. captioned\.mp4 has tracks 1 and 2 as one, as nothing is heard in track 3\. For one alone give its number, as --sound-tracks 2\.$/);
});

test("a sound shorter than the four tenths of a second a meter reads at a time is not taken for silence", { skip }, () => {
  for (const [name, begins, lasts] of [["click", 1.5, 0.2], ["tick", 1.52, 0.05]]) {
    const { file, notes, report } = run(film(`${name}.mp4`, { begins, lasts }));
    assert.deepEqual(report.output.audio, [ONE], name);
    assert.match(notes[0], /: 1 \(stereo, -\d+\.\d LUFS\) and 2 \(mono, -\d+\.\d LUFS\)\. captioned\.mp4 has them as one\./);
    assert.ok(level(file, VOICE, { from: begins + 0.01, to: begins + 0.04 }) > 0.1, name);
    assert.ok(level(file, SYSTEM) > 0.025);
  }
});

test("tracks that state different languages are one that states none, and the run says that they are left out", { skip }, () => {
  const { sounds, notes } = run(film("languages.mp4", { more: ["-metadata:s:a:0", "language=eng", "-metadata:s:a:1", "language=tur"] }));
  assert.ok(["und", undefined].includes(sounds[0].tags && sounds[0].tags.language), JSON.stringify(sounds[0].tags));
  assert.equal(notes.length, 2, notes.join("\n"));
  assert.ok(notes.includes("captioned.mp4 keeps the picture and the sound, and leaves out the languages (eng and tur) of the sound tracks that are one now."), notes.join("\n"));
  // Of one alone that is heard, its language stays.
  const kept = run(film("languages.mp4", { sounds: [SILENT, VOICE], more: ["-metadata:s:a:0", "language=eng", "-metadata:s:a:1", "language=tur"] }), {}, "languages-one");
  assert.equal(kept.sounds[0].tags.language, "tur");
  assert.equal(kept.notes.length, 1, kept.notes.join("\n"));
});

test("a track that is off follows the one sound of the two that play, and stays off", { skip }, () => {
  for (const [name, more] of [["three-off.mp4", { on: [false, true, true] }], ["three-instead.mp4", { groups: [0, 3, 3], sounds: [SYSTEM, VOICE, OFF] }]]) {
    const { file, on, notes, out, report } = run(film(name, { sounds: [OFF, SYSTEM, VOICE], ...more }));
    assert.deepEqual(on, [1, 0], name);
    both(file);
    assert.ok(level(file, OFF, { track: 1 }) > 0.06);
    const [one, two] = name === "three-off.mp4" ? [2, 3] : [1, 2];
    assert.ok(notes[0].startsWith(`The video has 3 sound tracks, and 2 of them play together: ${one} (`), notes[0]);
    assert.deepEqual(report.output.audio.map((a) => a.tracks), [[one, two], undefined]);
    assert.match(fs.readFileSync(path.join(out, "CAPTIONS.md"), "utf8"), new RegExp(`, sound tracks ${one} and ${two} as one, made AAC, with another beside it, switched off \\|`));
  }
});

test("each track lies on the file's own clock: a voice that begins later is heard there, and one that goes on past the picture to its end", { skip }, () => {
  // A file whose clock starts at 0 with its picture, and one whose picture comes a second in.
  for (const [name, shown] of [["later.mp4", 0], ["later-shown.mp4", 1]]) {
    const video = film(name, { begins: 2, lasts: 4, shown });
    const { file, sounds } = run(video);
    assert.equal(sounds.length, 1);
    near(begin(file, VOICE), 2, 0.03, `${name}: the voice begins`);
    assert.ok(level(file, SYSTEM, { from: 0.1, to: 1.9 }) > 0.02);
    both(file, { from: 2.2, to: 3.8 });
    // The picture ends at 4 s, and the voice at 6.
    assert.ok(level(file, VOICE, { from: 4.3, to: 5.8 }) > 0.2);
    near(Number(sounds[0].duration), 6, 0.05, "the sound");
  }
  // One whose clock starts at 1.4 s, as an MPEG-TS's does, and whose tracks say nothing.
  const stream = path.join(dir, "later.ts");
  ffmpeg(["-i", path.join(dir, "later.mp4"), "-map", "0", "-c", "copy", stream]);
  const given = probe(stream);
  assert.ok(Number(given.format.start_time) > 1);
  const { file } = run(stream, { "sound-tracks": "1,2" });
  near(begin(file, VOICE), 2, 0.05, "the voice of the MPEG-TS begins");
});

test("of an MKV, which says nothing of its tracks, captioned.mp4 keeps each with the first on, and has them as one where --sound-tracks asks", { skip }, () => {
  const video = film("two.mkv");
  const plain = run(video);
  assert.deepEqual(plain.on, [1, 0]);
  alone(plain.file, SYSTEM, VOICE);
  assert.match(plain.notes[0], /keeps both, of which a player plays track 1 \(stereo\)\. /);
  const asked = run(video, { "sound-tracks": "1, 2" }, "mkv-both");
  both(asked.file);
  assert.deepEqual(asked.report.output.audio, [ONE]);
  // One with its second marked as the one to play keeps that one on, as before.
  assert.deepEqual(run(film("second.mkv", { on: [false, true] })).on, [0, 1]);
});

test("a track that holds nothing is said to, and the other is in captioned.mp4", { skip }, () => {
  const video = path.join(dir, "hollow.mkv");
  ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=360x640:r=10:d=4", "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo,atrim=end_sample=0", "-f", "lavfi", "-i", "sine=f=1000:r=44100:d=4", "-map", "0:v", "-map", "1:a", "-map", "2:a", ...PICTURE, "-c:a", "aac", video]);
  const recorded = path.join(dir, "hollow.mp4");
  ffmpeg(["-i", video, "-map", "0", "-c", "copy", "-disposition:a", "default", "-movflags", "+empty_moov+frag_keyframe", recorded]);
  for (const [file, more, said] of [
    [recorded, {}, "The video has 2 sound tracks, and captioned.mp4 has the one a player plays, 2 (mono)."],
    [video, { "sound-tracks": "1,2" }, "captioned.mp4 has the video's sound track 2 (mono), as --sound-tracks says."],
  ]) {
    const made = run(file, more);
    assert.ok(level(made.file, VOICE) > 0.05);
    assert.deepEqual([made.sounds.length, made.notes], [1, ["Sound track 1 of the video holds nothing.", said]]);
  }
  const none = run(video, { "sound-tracks": 1 }, "hollow-1");
  assert.deepEqual([none.sounds.length, none.notes], [0, ["Sound track 1 of the video holds nothing, so captioned.mp4 has no sound. For another give its number, as --sound-tracks 2."]]);
});

test("a track this ffmpeg has no decoder for is not counted beside two that play together, and is refused where it is asked for", { skip }, () => {
  const video = film("unread.mov", { sounds: [SYSTEM, VOICE, OFF], groups: [0, 0, 0] });
  // The last track's sound in MPEG-H by the file's index: a form every ffmpeg names and none decodes.
  const bytes = fs.readFileSync(video);
  const last = bytes.lastIndexOf("stsd");
  for (const [word, put] of [["mp4a", "mhm1"], ["esds", "zqzq"]]) for (let at = bytes.indexOf(word, last); at >= 0; at = bytes.indexOf(word, at + 4)) bytes.write(put, at, "latin1");
  fs.writeFileSync(video, bytes);
  const { file, notes, report } = run(video);
  both(file);
  assert.deepEqual(report.output.audio, [ONE]);
  assert.match(notes[0], /^The video has 2 sound tracks, and both play together: 1 \(stereo, -\d+\.\d LUFS\) and 2 \(mono, -\d+\.\d LUFS\)\./);
  assert.ok(notes.includes("Sound track 3 of the video (mhm1) is not in captioned.mp4, as this ffmpeg has no decoder for it."), notes.join(" | "));
  const r = runParams(params(video, { "sound-tracks": 3 }, "unread-3"));
  assert.equal(r.status, 1, r.stdout);
  assert.ok(r.stderr.includes(`--sound-tracks asks for 3, which this ffmpeg does not read in ${video}`), r.stderr);
});

test("two loud tracks are turned down together, so that their sum stays under full scale", { skip }, () => {
  const loud = [[300, 0.7, 2, 48000], [1000, 0.7, 1, 44100]];
  const video = film("loud.mp4", { sounds: loud });
  const { file, notes } = run(video);
  const said = /^Together they would go over full scale, so both were turned down by (\d+\.\d) dB\.$/.exec(notes[1]);
  assert.ok(said, notes.join("\n"));
  // 0.7 and 0.7 are 1.4, which is 2.9 dB over full scale, and it goes to 1 under it.
  near(Number(said[1]), 3.9, 0.2, "the note");
  // Beside the video's own, as the AAC encoder of ffmpeg 4.4 writes a tone quieter than
  // it was given it. heard() gives the mono one 3 dB less there.
  loud.forEach((tone, track) => near(db(level(file, tone)), db(level(video, tone, { track })) + track * 3.01 - Number(said[1]), 0.2, "the tone"));
  assert.ok(heard(file).every((x) => Math.abs(x) < 1));
});

test("a voice that begins minutes in is written beside a picture that goes on meanwhile", { skip }, () => {
  const file = path.join(dir, "minutes.mp4");
  ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=360x640:r=10:d=200", "-f", "lavfi", "-i", "sine=f=300:r=48000:d=200", "-itsoffset", "180", "-f", "lavfi", "-i", "sine=f=1000:r=44100:d=20", "-map", "0:v", "-map", "1:a", "-map", "2:a", ...PICTURE, "-c:a", "aac", "-disposition:a", "default", file]);
  const made = run(file);
  assert.equal(made.sounds.length, 1);
  assert.ok(level(made.file, VOICE, { from: 170, to: 179.9 }) < 0.001);
  assert.ok(level(made.file, VOICE, { from: 180.1, to: 190 }) > 0.1);
});

test("--sound-tracks is refused where it names no track the video has, and for subtitles, and a dry run says it", { skip }, () => {
  const video = film("few.mp4");
  const [mute, single] = ["mute.mp4", "single.mp4"].map((name) => path.join(dir, name));
  ffmpeg(["-i", video, "-map", "0:v", "-c", "copy", mute]);
  ffmpeg(["-i", video, "-map", "0:v", "-map", "0:a:0", "-c", "copy", single]);
  // A call that is wrong in itself ends with 2, and one that does not fit the video with 1.
  const refused = (more, said, status = 2) => {
    const r = runParams(params(video, more, "refused"));
    assert.equal(r.status, status, r.stdout + r.stderr);
    assert.ok(r.stderr.includes(said), r.stderr);
    assert.ok(!fs.existsSync(path.join(dir, "sounds-refused", "captioned.mp4")));
  };
  const usage = "--sound-tracks takes the numbers of the video's sound tracks, counted from 1, such as 2 or 1,2";
  for (const given of ["mic", "0", 0, 1.5, "1-2", "1,,2", [], ["1", null], null, true, { a: 1 }, 100]) refused({ "sound-tracks": given }, usage);
  refused({ "sound-tracks": 3 }, `--sound-tracks asks for 3, and ${video} has 2 sound tracks`, 1);
  refused({ "sound-tracks": "1,3,4" }, "--sound-tracks asks for 3 and 4, and ", 1);
  refused({ "sound-tracks": 2, video: single }, `--sound-tracks asks for 2, and ${single} has one sound track`, 1);
  refused({ "sound-tracks": 1, video: mute }, `--sound-tracks asks for 1, and ${mute} has no sound track`, 1);
  refused({ "sound-tracks": 1, command: "subtitles" }, "--sound-tracks is for the sound of a captioned video; subtitles changes no video");
  const dry = runParams(params(video, { "sound-tracks": "2,1", "dry-run": true }, "dry"));
  assert.match(dry.stdout, /\n {2}Sound {5}the video's sound tracks 1 and 2, as one\n/);
  assert.deepEqual(JSON.parse(runParams(params(video, { "sound-tracks": 2, "dry-run": true, json: true }, "dry")).stdout).soundTracks, [2]);
});

test("the encode reads each track of several from an input of its own, in the picture's graph", { skip }, async () => {
  // From one input ffmpeg held gigabytes until a late voice began, and in a graph beside the
  // picture's ffmpeg 8.0.1 stood still in one run of four.
  const { audioArgs, readVideo } = require("../skills/easycaptionkit/scripts/lib/ffmpeg");
  const v = await readVideo(film("inputs.mp4"), { ffprobe: "ffprobe", ffmpeg: "ffmpeg" }, { asked: null });
  const { args, inputs, graph } = audioArgs(v, { aac: true }, 2);
  assert.deepEqual([inputs.filter((x) => x === "-i").length, args.includes("-filter_complex")], [2, false]);
  const from = (text) => [...text.matchAll(/\[(\d+):(\d+)\]/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(from(graph), [["2", "1"], ["3", "2"]]);
  // But of an MPEG-TS, whose clock ffmpeg counts for each input by what it reads there.
  const stream = audioArgs({ ...v, format: "mpegts" }, { aac: true }, 2);
  assert.deepEqual([stream.inputs, from(stream.graph)], [[], [["0", "1"], ["0", "2"]]]);
});

test("a sound that is made AAC is written by the coder ffmpeg took before 9.1, whose own can code one frame for ever where a voice begins after silence", { skip }, async () => {
  const { audioArgs, readVideo } = require("../skills/easycaptionkit/scripts/lib/ffmpeg");
  const bins = { ffprobe: "ffprobe", ffmpeg: "ffmpeg" };
  const together = audioArgs(await readVideo(film("coder.mp4"), bins, { asked: null }), { aac: true }, 2).args;
  assert.deepEqual(together.slice(2, 8), ["-c:a:0", "aac", "-aac_coder:a:0", "twoloop", "-b:a:0", "256k"]);
  const video = path.join(dir, "coder.mkv");
  ffmpeg(["-i", film("coder.mp4"), "-map", "0:v", "-map", "0:a:0", "-map", "0:a:1", "-c:v", "copy", "-c:a:0", "copy", "-c:a:1", "flac", video]);
  const apart = audioArgs(await readVideo(video, bins, { asked: null }), { aac: true }, 2).args;
  assert.deepEqual(apart.slice(apart.indexOf("-c:a:1"), apart.indexOf("-c:a:1") + 6), ["-c:a:1", "aac", "-aac_coder:a:1", "twoloop", "-b:a:1", "128k"]);
  const { file, sounds } = run(video, {}, "coder");
  assert.deepEqual(sounds.map((s) => s.codec_name), ["aac", "aac"]);
  assert.ok(level(file, VOICE, { track: 1 }) > 0.01);
});

test("a sound in MP3 becomes AAC, as Apple's players find none in an MP4 that holds one", { skip }, () => {
  const video = path.join(dir, "layer3.mkv");
  ffmpeg(["-i", film("layer3.mp4"), "-map", "0:v", "-map", "0:a:1", "-c:v", "copy", "-c:a", "libmp3lame", "-b:a", "128k", video]);
  const other = path.join(dir, "layer3-of-two.mkv");
  ffmpeg(["-i", film("layer3.mp4"), "-map", "0:v", "-map", "0:a:0", "-map", "0:a:1", "-c:v", "copy", "-c:a:0", "copy", "-c:a:1", "libmp3lame", "-b:a:1", "128k", other]);
  const { file, sounds, report, notes } = run(video);
  assert.deepEqual(sounds.map((s) => s.codec_name), ["aac"]);
  assert.deepEqual(report.output.audio, [{ codec: "aac", channels: 1, rate: 44100, copied: false, from: "mp3" }]);
  assert.deepEqual(notes, ["The sound (mp3) was made AAC at 128k, at the same rate, since QuickTime Player and an iPhone play no mp3 in an MP4."]);
  near(db(level(file, VOICE)), db(level(video, VOICE)), 0.3, "the voice");
  near(begin(file, VOICE), begin(video, VOICE), 0.011, "its begin");
  // Beside another it stays a track of its own, as in the video, and the other is copied.
  const two = run(other);
  assert.deepEqual(two.sounds.map((s) => s.codec_name), ["aac", "aac"]);
  assert.deepEqual(two.report.output.audio.map((a) => a.copied), [true, false]);
});

test("a video with one sound track is read by the commands it was read by before, and nothing is said of tracks", { skip }, async () => {
  const { audioArgs, readVideo } = require("../skills/easycaptionkit/scripts/lib/ffmpeg");
  const video = film("only.mp4", { sounds: [VOICE] });
  const bins = { ffprobe: "ffprobe", ffmpeg: "no-ffmpeg-is-started" };
  const v = await readVideo(video, bins, { asked: null });
  assert.deepEqual(audioArgs(v, { aac: true }), { args: ["-map", "0:1", "-c:a:0", "copy", "-copyinkf:a:0"], notes: [], tracks: [{ copied: true, from: "aac" }], inputs: [], graph: "" });
  assert.deepEqual(run(video).notes, []);
  // One of two channels is listened to, whether it is on both, and the same copies go in, as they lay.
  const off = await readVideo(film("off-args.mp4", { on: [true, false] }), { ...bins, ffmpeg: "ffmpeg" }, { asked: null });
  assert.deepEqual(audioArgs(off, { aac: true }).args, ["-map", "0:1", "-c:a:0", "copy", "-copyinkf:a:0", "-map", "0:2", "-c:a:1", "copy", "-copyinkf:a:1"]);
});
