"use strict";

// A whole run. Everything is made in a work folder inside the output
// folder and moved into place only once all of it is made, so a run that
// fails leaves the folder as it was: no half written video, no subtitles
// from one run next to a video from another.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { loadWords, clockTime, startedBy, handFixed, wordsSha256, FORMATS, MOST_OPENED, DEEPEST } = require("./words");
const { cjkLanguage, arabicIn, scriptsIn } = require("./text");
const { UNSHOWN } = require("./unseen");
const { sideWords, tracksWords, lateWords } = require("./tracks");
const { buildCues, states: makeStates, readingSpeed } = require("./cues");
const { srt, vtt, ass, assFont, facesAt, kitLetters, estimatedScales, shrunkOf, assLetters, SRT_SPECIAL } = require("./subtitles");
const { machineLetters, chromeBoxes, boxesIn } = require("./boxes");
const { captionLayout, charsThatFit, defaultPlaces, shapeOf } = require("./places");
const { chooseLook, variableFace, machineFont, fallbackFont } = require("./look");
const { notFont, woff2Like, copyFont } = require("./fontfile");
const { quoted } = require("./programs");
const ffmpeg = require("./ffmpeg");
const { chromeReady, chromeProblem, tempProblem } = require("./chrome");
const { hexStored } = require("./videocolor");
const { renderStates } = require("./render");
const { safeZonesPng, sheetPng, plainPictures, shotOf } = require("./draw");
const { captionsMarkdown, captionsJson, subtitlesMarkdown, code, paramsCode, makeWith, subtitlesParams, captionParams, shown, toJson, terminal, captionsOf, lettersOf, boxesText, installText, realOf, fromStart, namedFromStart, fromSteps } = require("./report");
const { ofFile, keepGiven, forgetGiven, homeOf } = require("./given");
const { stillGiven, asGiven, jsonShape, jsonProblem, decodeText } = require("./files");
const { stopAll, inside, isFolder, hold, letGo, lostOn, lostWords, wayTo, byNames, makeFolderIn, makeOwnFolder, writeFileIn, rename, removeHeld } = require("./running");
const { holdWay } = require("./links");
const { slug, NAME_MOST, ADDRESS } = require("./paths");
const version = require("./version");

const TOOL = `easycaptionkit ${version}`;
// Every file a run writes; anything else in the folder is left alone.
const OUTPUTS = ["captioned.mp4", "captioned.timeline.json", "captions.srt", "captions.vtt", "captions.ass", "words.json", "captions.json", "sheet.png", "safe-zones.png", "CAPTIONS.md"];
// The files only a captioning run writes, next to the subtitle files.
const CAPTION_ONLY = ["captioned.mp4", "captioned.timeline.json", "sheet.png", "safe-zones.png"];
const SUBTITLE_OUTPUTS = OUTPUTS.filter((name) => !CAPTION_ONLY.includes(name));

// A file's name as the name of a folder (lib/paths.js slug).

// The folder as a message names it: "this folder" for the one the run is
// in.
const named = (dir) => (path.resolve(dir) === process.cwd() ? "this folder" : shown(dir));

const list = (items) => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

// A folder on the way to `dir`, or `dir` itself, as a refusal names it: "it",
// or as the --out names it.
const onWay = (dir, folder, paths = path) => (folder === paths.resolve(dir) ? "it" : paths.isAbsolute(dir) ? folder : paths.relative(process.cwd(), folder) || folder);

// The way to the out folder of a run that was given `files`, kept from the
// moment the run first looks at it (links.js holdWay()), and a refusal of a
// folder it says nothing is to be written to: one reached through a link that
// can lead the run elsewhere, or that is not the one it was as the run began.
// It is asked before each step that makes, moves or removes something in that
// folder or around it. In 0.2.0 and before, a run went through any link, with
// no --out given too, where a link had the name of the folder a run makes, and
// up to 0.2.2 it went on in another folder, or behind a link to one, that came
// to the name of the folder it was started in or of one on the way. Until the
// run has made its out folder it is asked with `made` false: a folder above that
// one which another run made for its own, and took away again as it failed, is
// then made anew.
const wayOut = (dir, files = []) => holdWay(dir, { kit: "easycaptionkit", files: files.filter(Boolean), homeOf });
function sure(way, said, made = true) {
  const why = way.wrong({ made });
  if (why) throw new Error(said + why);
}
const cannot = (dir) => `Cannot write to ${dir}: `;

// The folder can be made and written, checked before any work: the
// nearest folder that exists has to be one, and writable. A link that could
// lead the run elsewhere is refused (wayOut()). A link on the way to a
// folder that is not there is said so, as musicfit says it, and so is a name
// longer than the disk takes, where making the folder would fail at the end
// of the work. Gives the way there, for the steps that follow. (`paths`,
// `exists` and `lstat` stand in for Windows in the tests.)
function writable(dir, { files = [], paths = path, exists = fs.existsSync, lstat = (at) => fs.lstatSync(at, { throwIfNoEntry: false }) } = {}) {
  const way = wayOut(dir, files);
  sure(way, cannot(dir), false);
  let at = paths.resolve(dir);
  while (!exists(at)) {
    let s = null;
    try {
      s = lstat(at);
    } catch (err) {
      if (err.code === "ENAMETOOLONG") throw new Error(`Cannot write to ${dir}: a name in it is longer than the disk takes`);
      // Else a file on the way, which is told below.
    }
    if (s && s.isSymbolicLink()) throw new Error(`Cannot write to ${dir}: ${onWay(dir, at, paths)} is a link to ${fs.readlinkSync(at)}, which is not there`);
    const up = paths.dirname(at);
    // A drive or network share that is not there is its own parent.
    if (up === at) throw new Error(`Cannot write to ${dir}: the drive or share is not there`);
    at = up;
  }
  try {
    if (!fs.statSync(at).isDirectory()) throw Object.assign(new Error(`${at} is a file`), { code: "ENOTDIR" });
    fs.accessSync(at, fs.constants.W_OK);
  } catch (err) {
    const why = { EACCES: "permission denied", EPERM: "permission denied", EROFS: "the disk is read-only", ENOTDIR: "a file is in the way" }[err.code] || err.message;
    throw new Error(`Cannot write to ${dir}: ${why}`);
  }
  return way;
}

function mustExist(file, what) {
  if (!fs.existsSync(file)) throw new Error(`Cannot read ${file}: no such ${what}`);
}

// A name like https://example.com/demo.mp4. easycaptionkit reads files,
// so an input given as an address that is no file is refused before any
// work, as musicfit refuses one, where it was taken for a file that is not
// there. A video or words can be downloaded; a brand kit or a font kit is
// a folder that easybrandkit or easyfontkit makes from a site, which a
// download of the address is not, so the refusal names the kit. `inputs`
// are { video, words, brand, fonts }, in the order they are told; a dry
// run tells them too, from their names and whether a file has one.
const KIT_OF = { brand: ["--brand", "an easybrandkit folder or its brand.json", "easybrandkit"], fonts: ["--fonts", "an easyfontkit folder or its fonts.css", "easyfontkit"] };
function notAddresses(inputs) {
  for (const [role, name] of Object.entries(inputs)) {
    if (!name || !ADDRESS.test(name) || fs.existsSync(name)) continue;
    if (Object.hasOwn(KIT_OF, role)) {
      const [flag, takes, kit] = KIT_OF[role];
      throw new Error(`Cannot read ${name}: ${flag} takes ${takes}, so make one from that site with ${kit} first`);
    }
    throw new Error(`Cannot read ${name}: easycaptionkit reads files, not addresses, so download it first`);
  }
}

const statOf = (file) => {
  try {
    return fs.statSync(file, { bigint: true });
  } catch {
    return null;
  }
};

// What a name of the folder is itself: a link is not followed.
const lstatOf = (file) => {
  try {
    return fs.lstatSync(file, { bigint: true, throwIfNoEntry: false }) || null;
  } catch {
    return null;
  }
};

// A file's SHA-256, read in pieces, so a long video takes no more memory
// than a short one, or null where no file has its name any more.
function sha256Of(file) {
  return ofFile(file, (fd) => {
    const hash = crypto.createHash("sha256");
    const chunk = Buffer.allocUnsafe(1 << 20);
    let n;
    while ((n = fs.readSync(fd, chunk, 0, chunk.length, null)) > 0) hash.update(chunk.subarray(0, n));
    return hash.digest("hex");
  });
}

// A JSON file of the folder as easycaptionkit wrote it: { data } when it
// says easycaptionkit wrote it, { problem } when it is no longer JSON (a
// quote typed by hand can do that), else {}. Only a file of the size such
// a file has is read, and never a pipe: a run of the most words a run
// takes (words.js) writes its captions.json in some 40 MB. A text of more
// lists and objects than a words file may hold, or nested deeper, is no
// file a run wrote, and is not parsed.
function readOwn(file) {
  let text;
  try {
    const bytes = ofFile(file, (fd, stat) => (stat.size > 64 * 1024 * 1024 ? null : fs.readFileSync(fd)));
    if (!bytes) return {};
    text = decodeText(bytes).replace(/^\ufeff/, "");
  } catch {
    return {};
  }
  if (/^\s*[{[]/.test(text) && jsonShape(text, { most: MOST_OPENED, deepest: DEEPEST }).over) return {};
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    return { problem: jsonProblem(err, text) };
  }
  // A tool named by anything but text is none: an object with a toString of
  // its own would stop the run with an error that names no file.
  return data && typeof data === "object" && typeof data.tool === "string" && /^easycaptionkit\b/.test(data.tool) ? { data } : {};
}

const ours = (file) => Boolean(readOwn(file).data);

// ─── launch-film's timeline next to the film ──────────────────────────────

const timelineOf = (videoFile) => videoFile.replace(/\.[^./\\]+$/, "") + ".timeline.json";

// The most a launch-film timeline holds, a few KB for a film of a hundred
// clips, with room to spare: a file far bigger by that name is something
// else, and is not copied.
const MOST_TIMELINE = 4 * 1024 * 1024;

// The timeline as the copy next to captioned.mp4 holds it, or null where
// `bytes` are none: a JSON object with a list of clips, as every launch-film
// writes and its check reads. The copy is the file's bytes as they are,
// unless they hold a control character but the tab and the line breaks, DEL,
// a C1 control or a character that does not show, which no file a run writes
// holds raw (kit lessons 3.18), or are no UTF-8: then the same JSON with
// those characters written as \u escapes, which launch-film reads as the
// same values. 0.1.7's copy held them as the file next to the film did. A
// text of more lists and objects than a words file may hold, or nested
// deeper, is not parsed, as in readOwn().
const TIMELINE_RAW = new RegExp(String.raw`[\u{0}-\u{8}\u{b}\u{c}\u{e}-\u{1f}\u{7f}-\u{9f}\u{2028}\u{2029}${UNSHOWN}]`, "u");
function timelineCopy(bytes) {
  const text = bytes.toString("utf8");
  if (jsonShape(text, { most: MOST_OPENED, deepest: DEEPEST }).over) return null;
  try {
    const timeline = JSON.parse(text.replace(/^\u{feff}/u, ""));
    if (!timeline || !Array.isArray(timeline.clips) || !timeline.clips.length) return null;
    return TIMELINE_RAW.test(text) || !Buffer.from(text).equals(bytes) ? `${toJson(timeline, 2)}\n` : bytes;
  } catch {
    return null;
  }
}

// A size in bytes as people say it: 4.2 MB, 2.1 GB.
const bytesText = (size) => (size >= 2 ** 30 ? `${(size / 2 ** 30).toFixed(1)} GB` : `${(size / 2 ** 20).toFixed(1)} MB`);

// launch-film's timeline next to the film, which launch-film's check finds
// the cuts in, read before any work: { copy }, what goes next to
// captioned.mp4, { note } where the file by that name is not copied, with
// why, or {} where there is no file by it. A link by that name is passed
// over: a folder someone sent can hold one, and what it led to, any file the
// user can read, went into the folder that goes out with the video in 0.2.0
// and before, whatever it held. It is opened as a file alone, no link
// followed and no pipe waited for, as another can come in its place once it
// was looked at.
function timelineBeside(videoFile) {
  const file = timelineOf(videoFile);
  const note = (why) => ({ note: `${shown(path.basename(file))}, next to the video, ${why}, so it was not copied as captioned.timeline.json.` });
  const linked = () => note("is a link, and easycaptionkit copies no file through one");
  const odd = () => note("is no file");
  const big = (size) => note(`is ${bytesText(size)}, far more than a launch-film timeline holds`);
  const there = lstatOf(file);
  if (!there) return {};
  if (there.isSymbolicLink()) return linked();
  if (!there.isFile()) return odd();
  const read = (fd, stat) => {
    if (stat.size > MOST_TIMELINE) return big(stat.size);
    // One byte past the most, so a file that grew meanwhile is told too.
    const bytes = Buffer.alloc(MOST_TIMELINE + 1);
    let size = 0;
    for (let n; size < bytes.length && (n = fs.readSync(fd, bytes, size, bytes.length - size, null)) > 0; ) size += n;
    if (size > MOST_TIMELINE) return big(size);
    const copy = timelineCopy(bytes.subarray(0, size));
    return copy ? { copy } : note("is no launch-film timeline, a JSON object with a list of clips");
  };
  try {
    return ofFile(file, read, { follow: false }) || odd();
  } catch (err) {
    if (err.code === "ENOENT") return {};
    if (err.code === "ELOOP") return linked();
    return note(`could not be read (${{ EACCES: "permission denied", EPERM: "permission denied" }[err.code] || shown(err.message)})`);
  }
}

// The files behind each input: a brand or font folder stands for the
// files read from it.
function filesOf(role, given) {
  const folder = statOf(given) && statOf(given).isDirectory();
  if (role === "brand") return folder ? ["brand.json", "_brand.yml", "brand/brand.json"].map((name) => path.join(given, name)) : [given];
  if (role === "fonts") {
    const css = folder ? path.join(given, "fonts.css") : given;
    return [css, path.join(path.dirname(css), "fonts.json")];
  }
  // A link by the timeline's name is not read (timelineBeside()), so it may
  // lead to a file of an earlier run.
  const link = role === "timeline" && lstatOf(given);
  return link && link.isSymbolicLink() ? [] : [given];
}

// The files a run was given, kept as they are before it opens the first of
// them (given.js): the video, the words, the one file of a brand folder that
// is read, and fonts.css with the fonts.json next to it.
function keepFiles({ video, words, brand, fonts }) {
  forgetGiven();
  const kit = brand ? filesOf("brand", brand).find((file) => fs.existsSync(file)) : null;
  for (const file of [video, words, kit, ...(fonts ? filesOf("fonts", fonts) : [])]) if (file) keepGiven(file);
}

// The look of a run (look.js), the font files it draws with kept from here on.
function lookOf(options) {
  const look = chooseLook(options);
  for (const face of look.faces) keepGiven(face.file);
  return look;
}

const SHA256 = /^[0-9a-f]{64}$/;

// The files an earlier run says it wrote, with their sizes and SHA-256:
// { name: { size, sha256 } }. captions.json lists every other file its run
// wrote, words.json every one but captions.json.
function filesSaid(data) {
  const files = data && data.files;
  if (!files || typeof files !== "object" || Array.isArray(files)) return {};
  return Object.fromEntries(Object.entries(files).filter(([name, f]) => OUTPUTS.includes(name) && f && typeof f === "object" && Number.isSafeInteger(f.size) && f.size >= 0 && typeof f.sha256 === "string" && SHA256.test(f.sha256)));
}

// What a run writes in captions.json and words.json: the files it wrote
// before them, each with its size and SHA-256, so the next run into the
// folder knows them, and knows them changed even when a hand edit keeps
// the size.
function writtenFiles(dir, names) {
  const at = (name) => wayTo(path.join(dir, name));
  return Object.fromEntries(names.filter((name) => name !== "captions.json").map((name) => [name, { size: fs.statSync(at(name)).size, sha256: sha256Of(at(name)) }]));
}

// Checked before any work: a run replaces the files it writes in the
// folder, so none of them may be a file the run reads (through a link, a
// hard link or another letter case too), or a file by one of those names
// that easycaptionkit did not write. captions.json and words.json say
// easycaptionkit wrote them, and each names the other files its run
// wrote, with their sizes and SHA-256: a file is an earlier run's only
// when one of them names it and it is still what that run wrote. The
// kit writes no links, so a link by one of the names is no earlier run's
// either, even one to nothing. The one file read and written over is a
// words.json from an earlier run, fixed by hand; a run that does not read
// it does not replace the words fixed in it, and says how to keep them. A
// subtitles run leaves the captioning files alone, but does not go into a
// folder that holds what an earlier run captioned, whose captions its
// files would no longer match; when the words there were fixed by hand,
// it says how to make subtitles of them in a folder of their own.
// `options` are the run's, with the program it was started with, for the
// runs it gives.
//
// Returns what each name of the folder was then, { stat, sha256 } or
// null, so that the run can see, when it puts its files in place, that
// none came in or changed since.
function guard(dir, inputs, { subtitles = false, options = {} } = {}) {
  const at = (name) => path.join(dir, name);
  const where = named(dir);
  const stats = new Map(OUTPUTS.map((name) => [name, lstatOf(at(name))]));
  const existing = OUTPUTS.filter((name) => stats.get(name)).map((name) => ({ name, stat: stats.get(name) }));
  const sums = new Map();
  const view = () => new Map(OUTPUTS.map((name) => [name, stats.get(name) ? { stat: stats.get(name), sha256: sums.get(name) || "" } : null]));
  // The files this run writes over or takes away.
  const touched = existing.filter((o) => !subtitles || SUBTITLE_OUTPUTS.includes(o.name));
  for (const o of touched) {
    if (o.stat.isDirectory()) throw new Error(`${shown(at(o.name))} is a folder, and this run writes a file by that name. Pick another --out`);
    if (o.stat.isSymbolicLink()) throw new Error(`${shown(at(o.name))} is a link, and this run writes a file by that name. Pick another --out, or move ${o.name} away`);
    if (!o.stat.isFile()) throw new Error(`${shown(at(o.name))} is not a file, and this run writes a file by that name. Pick another --out`);
  }
  let readsOwnWords = false;
  for (const [role, given] of Object.entries(inputs)) {
    if (!given) continue;
    for (const file of filesOf(role, given)) {
      const s = statOf(file);
      if (!s) continue;
      const same = touched.find((o) => oneFile(o.stat, at(o.name), s, file));
      if (!same) continue;
      if (role === "words" && same.name === "words.json") {
        const own = readOwn(at("words.json"));
        if (own.problem) throw new Error(`Cannot read ${shown(file)}: it is not valid JSON${own.problem}. Fix it there and run again`);
        if (own.data) {
          // The run would write them over with their times moved, and moved
          // once more by the run after it.
          if (options.wordsFrom) throw new Error(`${shown(fromStart(file))} is the words.json this run would write over, and its times count from the beginning of the video its captions are for. To make those captions again, leave out --words-from. For a part of that video, pick another --out`);
          readsOwnWords = true;
          continue;
        }
      }
      throw new Error(`${shown(file)} is the ${same.name} this run would write in ${where}. Pick another --out`);
    }
  }
  if (!touched.length) return view();
  // What the earlier run's captions.json and words.json say of each file.
  const said = new Map();
  const own = {};
  for (const name of ["captions.json", "words.json"]) {
    if (!existing.some((o) => o.name === name)) continue;
    own[name] = readOwn(at(name));
    if (own[name].problem) throw new Error(`${where} holds a ${name} that is not valid JSON${own[name].problem}, so it cannot say easycaptionkit wrote it. Fix it or move it away, or pick another --out`);
    if (!own[name].data) throw new Error(`${where} already holds a ${name} that easycaptionkit did not write, and this run would replace it. Pick another --out, or move ${name} away`);
    for (const [file, f] of Object.entries(filesSaid(own[name].data))) said.set(file, [...(said.get(file) || []), f]);
  }
  const sumOf = (o) => {
    if (!sums.has(o.name)) sums.set(o.name, sha256Of(at(o.name)));
    return sums.get(o.name);
  };
  // The SHA-256 is read only of a file whose size is the one written.
  const made = (o) => o.stat.isFile() && (said.get(o.name) || []).some((f) => f.size === Number(o.stat.size) && f.sha256 === sumOf(o));
  const fixedHere = Boolean(own["words.json"]) && handFixed(own["words.json"].data);
  // Words fixed there that are those of another part of a longer video than
  // this run's have that part's times, and a run that reads them would write
  // its captions once more.
  const began = beganAt(own["captions.json"] && own["captions.json"].data);
  const otherPart = began !== null && began !== (options.wordsFrom || 0);
  // A subtitles run goes into no folder of what an earlier run captioned,
  // whatever its words: that comes first, and says how to make subtitles
  // of the words fixed there. The two refusals that give a run give it as
  // its parameters, its paths and the files they name from the folder the
  // run was started in, as the run gives them (see report's fromStart), so
  // no name stands in a command line.
  if (subtitles) {
    const captioned = existing.filter((o) => CAPTION_ONLY.includes(o.name) && made(o)).map((o) => o.name);
    if (captioned.length) {
      const words = at("words.json");
      const base = `easycaptionkit-subtitles-${slug(options.video || words)}`;
      const elsewhere = defaultFolder(base, options.video ? { kind: "video", file: options.video } : { kind: "words", file: words }, words).dir;
      const here = namedFromStart(dir);
      // The step in words, then the run, as CAPTIONS.md gives it, so it
      // still reads as a call where the kit's flags are a tool's parameters.
      const keep = fixedHere && !otherPart ? `. To make them from the words fixed by hand there, in a folder of their own, make the run ${paramsCode(subtitlesParams(options, words, elsewhere))}: ${makeWith(options.program)}` : "";
      if (captioned.includes("captioned.mp4")) throw new Error(`${here} holds the captioned video of an earlier run, and new subtitle files next to it would not match its captions. Pick another --out${keep}`);
      throw new Error(`${here} holds the ${list(captioned)} of an earlier captioning run, and new subtitle files next to ${captioned.length === 1 ? "it" : "them"} would not match its captions. Pick another --out${keep}`);
    }
  }
  // The words of a person's fix are kept unless the run reads them. The run
  // that keeps them, the one refused with words.json as its words, ends the
  // message, and the file is named in a code span, as a name to give the
  // user and no command.
  if (fixedHere && !readsOwnWords) {
    const fixed = at("words.json");
    const base = shown(path.basename(inputs.words));
    const lost = `${code(fromStart(fixed))} holds words fixed by hand, and this run would replace them with the words of ${base}.`;
    if (otherPart) {
      const from = (t) => (t ? `from ${clockTime(t)} on` : "from their beginning");
      throw new Error(`${lost} Those are the words ${from(began)}, and this run takes them ${from(options.wordsFrom)}, so it cannot keep the fixes. Move ${code(fromStart(fixed))} away or pick another --out, and fix the words again after the run`);
    }
    const again = paramsCode(subtitles ? subtitlesParams(options, fixed, dir) : captionParams({ ...options, video: inputs.video }, fixed, dir));
    throw new Error(`${lost} To start again from ${base}, move ${code(fromStart(fixed))} away. To keep the fixes, make the run ${again}, which reads them: ${makeWith(options.program)}`);
  }
  for (const o of touched) {
    if (o.name === "captions.json" || o.name === "words.json" || made(o)) continue;
    if (said.has(o.name)) throw new Error(`${where} holds a ${o.name} that has changed since an earlier easycaptionkit run wrote it, and this run would replace it. Pick another --out, or move ${o.name} away`);
    throw new Error(`${where} already holds ${o.name}, and no captions.json or words.json from an earlier easycaptionkit run says it made it. This run would replace it, so pick another --out, or move ${o.name} away`);
  }
  // captions.json and words.json were read whole, and are known by their
  // content as the others are.
  for (const o of touched) if ((o.name === "captions.json" || o.name === "words.json") && o.stat.isFile()) sumOf(o);
  return view();
}

// How a name of the folder is not what the guard saw: "came" when a file
// came in by that name while the run was going, "changed" when the one
// there changed, else "". A file whose ctime alone moved had its mode, an
// attribute or a link changed, as a sync client or the Finder does to a
// file it uploads or opens. One whose number alone moved can be on a disk that
// keeps none, FAT or exFAT, as a memory card has: Linux gives a file there
// another once it has let it go from its memory, as it does while a long video
// is read, and up to 0.2.2 a second run into a folder there could be refused
// for it. Its content tells whether it changed.
function changedSince(view, dir, name) {
  const now = lstatOf(path.join(dir, name));
  if (!now) return "";
  const then = view.get(name);
  if (!then) return "came";
  const s = then.stat;
  if (s.size !== now.size || s.mtimeNs !== now.mtimeNs) return "changed";
  if (s.dev === now.dev && s.ino === now.ino && s.ctimeNs === now.ctimeNs) return "";
  return then.sha256 && now.isFile() && sha256Of(path.join(dir, name)) === then.sha256 ? "" : "changed";
}

// ─── which video a folder holds the captions of ───────────────────────────

// Whether two files, each a stat and its name, are one: by the disk and
// the number there, which holds for a link and for another letter case on
// a disk that does not tell cases apart; by the whole path when the disk
// gives its files no numbers, as some network shares and FUSE drives do.
// A look that gives no disk is held to the number alone (lib/params.js).
function oneFile(x, a, y, b) {
  if (x.ino !== 0n && y.ino !== 0n) return require("./params").oneFile(x, y);
  return realOf(a) === realOf(b);
}

// Whether two names are one file, as above, or by the whole path when one
// is gone.
function sameFile(a, b) {
  const x = statOf(a);
  const y = statOf(b);
  return x && y ? oneFile(x, a, y, b) : realOf(a) === realOf(b);
}

// Where a file is, as captions.json says it: from the output folder, so
// the two can move together.
const fromFolder = (dir, file) => path.relative(realOf(dir), realOf(file)) || ".";

// What a run made its files from: the video, or for subtitles with no
// video the words file, where the words first came from when the run read
// the folder's own words.json, and the time of them it began at (`from`, 0
// for the words' own beginning), as each part of a talk has captions of its
// own. { kind, file, from } with the file's whole path, or null when an
// earlier run's captions.json does not say.
function sourceOf(json, dir) {
  const of = (part) => (part && typeof part.from === "string" ? path.resolve(realOf(dir), part.from) : null);
  if (json.video) return of(json.video) ? { kind: "video", file: of(json.video) } : null;
  const words = json.words && json.words.origin && typeof json.words.origin.from === "string" ? json.words.origin : json.words;
  return of(words) ? { kind: "words", file: of(words), from: beganAt(json) } : null;
}

// The second of a longer video at which the words of an earlier run began,
// by its captions.json: 0 for their own beginning, null where it says
// nothing of its words.
function beganAt(json) {
  const words = json && json.words && typeof json.words === "object" ? json.words : null;
  if (!words) return null;
  const first = words.origin && typeof words.origin === "object" ? words.origin : words;
  return Number.isFinite(first.wordsFrom) ? first.wordsFrom : 0;
}

// Where the words of a run first came from, when it reads the folder's own
// words.json, fixed by hand: what the earlier run's captions.json says, so
// the folder keeps saying it. { file, from, format, wordsFrom }, `from` the
// folder, or null.
function originOf(dir, wordsFile) {
  if (!sameFile(wordsFile, path.join(dir, "words.json"))) return null;
  const earlier = readOwn(path.join(dir, "captions.json")).data;
  const words = earlier && earlier.words && typeof earlier.words === "object" ? earlier.words : null;
  if (!words) return null;
  const first = words.origin && typeof words.origin === "object" ? words.origin : words;
  if (typeof first.file !== "string" || typeof first.from !== "string" || first.from === "words.json") return null;
  return { file: first.file, from: first.from, ...(typeof first.format === "string" ? { format: first.format } : {}), ...(Number.isFinite(first.wordsFrom) ? { wordsFrom: first.wordsFrom } : {}) };
}

// The format the words of a run first came in, by its name in FORMATS:
// the one a words.json of this kit names as its `from`, else, when the run
// reads the folder's own words.json, the one the earlier run's
// captions.json says, else the format of the file read. A demo's steps
// read again from their words.json are still a demo's steps.
function firstFormat(read, origin) {
  const said = origin && typeof origin.format === "string" && origin.format !== "easycaptionkit" && Object.hasOwn(FORMATS, origin.format) ? origin.format : "";
  return read.firstFormat || said || read.format;
}

// Whether an earlier run in `dir` made its files from `source` too. A
// subtitles run with no video from the folder's own words.json, the fixed
// words of that earlier run, is the same run made again; any other run
// is told by its video or its words file. An earlier run that does not
// say is taken to be the same, as it always was.
function sameSource(dir, source, wordsFile) {
  const earlier = readOwn(path.join(dir, "captions.json")).data;
  if (!earlier) return { same: true };
  if (source.kind === "words" && sameFile(wordsFile, path.join(dir, "words.json"))) return { same: true };
  const before = sourceOf(earlier, dir);
  if (!before) return { same: true };
  const one = before.kind === source.kind && sameFile(before.file, source.file);
  return { same: one && (before.from || 0) === (source.from || 0), part: one, before };
}

// The folder a run goes to when no --out is given: easycaptionkit-<name>,
// or, when that holds the captions of another file by the same name,
// easycaptionkit-<name>-2, -3 and on, so no run replaces another video's, nor
// the subtitles of another part of the same words.
function defaultFolder(base, source, wordsFile) {
  for (let n = 1; n < 100; n++) {
    const dir = n === 1 ? base : `${base}-${n}`;
    if (sameSource(dir, source, wordsFile).same) return { dir, note: n > 1 ? `${base} holds the captions of another ${sameSource(base, source, wordsFile).part ? "part of " : ""}${shown(path.basename(source.file))}, so these are in ${dir}.` : "" };
  }
  return { dir: base, note: "" };
}

// The folder of a run, and a note when it replaces what an earlier run
// made from another file, which CAPTIONS.md and captions.json keep: the
// folder and the file named from the folder the run was started in (see
// report's fromStart).
function outFolder(options, base, source, wordsFile) {
  if (!options.out) return defaultFolder(base, source, wordsFile);
  const { same, before } = sameSource(options.out, source, wordsFile);
  const here = namedFromStart(options.out);
  const where = here === "this folder" ? "This folder" : here;
  return { dir: options.out, note: same ? "" : `${where} held the files an earlier run made from ${shown(fromStart(before.file))}${before.from ? ` from ${clockTime(before.from)} on` : ""}, and this run replaced them.` };
}

// ─── the work folder ──────────────────────────────────────────────────────

// The name a run gives its hidden work folder (see workFolder): a folder by
// another name that starts so, as one planted to put words of its own
// into the message that names it, is no run's, and stays. And the folders a
// run makes in it: all it makes in one, but the font files libass is given,
// both open to nobody else, and what it moved out of the way. A run of 0.2.2 or
// before made its files in the work folder itself.
const WORK = /^\.easycaptionkit-work-\d+-[0-9a-f]{8}$/;
const inWork = (hidden) => ["new", "fonts", ".before", ".replaced"].map((name) => path.join(hidden, name));
const removeWork = (hidden) => removeHeld(hidden, inWork(hidden), path.join(hidden, "owner.json"));
const DAY = 24 * 3600 * 1000;
// The signals that stop a run, with the code it ends with, 128 and the
// signal's number: those that end a process and can be caught, as Ctrl-C,
// Ctrl-\, a hang-up, and what a supervisor, a timer or a limit on processor
// time sends. SIGUSR2 has another number on macOS. Ctrl+Break sends
// SIGBREAK on Windows, which has none of the last four.
const signalsOf = (platform) => ({
  SIGINT: 130, SIGTERM: 143, SIGHUP: 129,
  ...(platform === "win32" ? { SIGBREAK: 149 } : { SIGQUIT: 131, SIGUSR2: platform === "darwin" ? 159 : 140, SIGALRM: 142, SIGXCPU: 152 }),
});
const SIGNALS = signalsOf(process.platform);
// Raised again, these would write the whole process to a core file: the run
// ends with their code instead.
const CORE = new Set(["SIGQUIT", "SIGXCPU"]);

// What a work folder's owner.json holds, or null: read only as a file of its
// own of the few bytes a run writes there. A folder that came from someone
// else can hold a link by that name, or a named pipe, a read of which waits in
// the system for a writer, where neither Ctrl-C nor a kill reaches the run.
// One that is not the object a run writes, with its pid, host and start, as
// null or a host that is no text, names no run.
const MOST_OWNER = 4096;
function ownerOf(work) {
  const read = (fd, stat) => {
    if (stat.size > MOST_OWNER) return null;
    const bytes = Buffer.alloc(MOST_OWNER);
    return JSON.parse(bytes.toString("utf8", 0, fs.readSync(fd, bytes, 0, bytes.length, 0)));
  };
  try {
    const owner = ofFile(path.join(work, "owner.json"), read, { follow: false });
    return Number.isInteger(owner.pid) && typeof owner.host === "string" && typeof owner.started === "string" ? owner : null;
  } catch {
    return null;
  }
}

// Whether a process has ended and only its number is left, as nobody took it
// up: the first process of many a container never does, so a run killed there
// answered for good, and its folder counted as live for a day.
function onlyNumber(pid) {
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, "latin1");
    return "ZX".includes(stat[stat.lastIndexOf(")") + 2]);
  } catch {
    return false;
  }
}

// Whether the run that owns a work folder is still going: its process
// is alive on this machine. A run on another machine (a shared folder)
// cannot be asked, so its folder counts as live for a day.
function isLive(owner) {
  if (!(Date.now() - Date.parse(owner.started) < DAY)) return false;
  if (owner.host !== os.hostname()) return true;
  try {
    process.kill(owner.pid, 0);
    return !onlyNumber(owner.pid);
  } catch (err) {
    return err.code === "EPERM";
  }
}

// What earlier runs left in the folder. A work folder another run is
// still using stops this one. One a stopped run left goes, once the
// earlier files it held, which that run could not put back, are back in
// the folder; one whose name the folder has again stops the run, and the
// message says where it is. Only a folder with a run's owner.json is a work
// folder, or an empty one, as of a run killed right after it made it: a link
// or a file by such a name is no run's, and stays where it is, as does what a
// link named .before leads to, and so does any other folder, which can be one
// of the user's that was given that name. One another user's run left, which
// this user may not remove, stays too: it is in nobody's way. Returns a note
// for each file put back and for each folder left so, which CAPTIONS.md and
// captions.json keep, the folder named from the folder the run was started
// in (see report's fromStart). A message names
// a folder to move or remove in a code span, from that folder too, as a
// name to give the user and no command, and says of another machine's
// run only that it is one, as owner.json holds whatever was written there.
function recover(dir, given, way = wayOut(given)) {
  if (!fs.existsSync(dir)) return [];
  hold(dir);
  try {
    return fs.readdirSync(dir).filter((name) => WORK.test(name)).flatMap((name) => recoverWork(dir, given, path.join(dir, name), way));
  } finally {
    letGo(dir);
  }
}

// Whether this user may put a file in a folder held, and take one out.
function mayWrite(folder) {
  try {
    fs.accessSync(inside(folder), fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

function recoverWork(dir, given, work, way) {
  const notes = [];
  if (!isFolder(work)) return notes;
  const folders = [work];
  hold(work);
  try {
    const owner = ownerOf(inside(work));
    if (!owner) {
      sure(way, cannot(given));
      try {
        fs.rmdirSync(wayTo(work));
      } catch {
        // Not empty: no run's.
      }
      return notes;
    }
    if (isLive(owner)) throw new Error(`Another easycaptionkit run (process ${owner.pid}${owner.host !== os.hostname() ? " on another machine" : ""}) is writing to ${named(given)}. Wait for it to end, or pick another --out. If no run is going, remove ${code(fromStart(work))}`);
    for (const folder of inWork(work).filter(isFolder)) {
      hold(folder);
      folders.push(folder);
    }
    const before = path.join(work, ".before");
    let kept = [];
    try {
      if (isFolder(before)) kept = fs.readdirSync(inside(before)).filter((file) => OUTPUTS.includes(file));
    } catch {
      // Nothing was kept.
    }
    // Whether the folder is another user's, and whether the system refused a
    // step there as it is.
    const anothers = () => Boolean(process.getuid) && fs.statSync(inside(work)).uid !== process.getuid();
    const theirs = (err) => ["EACCES", "EPERM"].includes(err.code) && anothers();
    const taken = kept.filter((file) => fs.lstatSync(wayTo(path.join(dir, file)), { throwIfNoEntry: false }));
    if (taken.length) {
      const [again, them] = taken.length === 1 ? ["a file by that name again", "it"] : ["files by those names again", "them"];
      const held = `${code(fromStart(before))} holds the earlier ${list(taken)} that`;
      if (anothers() && !(mayWrite(before) && mayWrite(work))) throw new Error(`${held} another user's run, which was killed, had moved out of the way, and ${named(given)} has ${again}. Only they may move ${them} and remove ${code(fromStart(work))}: ask them for that, or pick another --out`);
      throw new Error(`${held} a run could not put back, and ${named(given)} has ${again}. Move ${them} where you want ${them}, remove ${code(fromStart(work))} and run again`);
    }
    for (const file of kept) {
      sure(way, cannot(given));
      try {
        rename(path.join(before, file), path.join(dir, file));
      } catch (err) {
        if (!theirs(err)) throw err;
        const them = kept.length === 1 ? "it" : "them";
        throw new Error(`${code(fromStart(before))} holds the earlier ${list(kept)} that another user's run, which was killed, had moved out of the way, and only they may put ${them} back: their next run into ${named(given)} does. Ask them for that, or pick another --out`);
      }
      notes.push(`The earlier ${file}, which a run could not put back, went back into ${namedFromStart(given)} before this run started.`);
    }
    sure(way, cannot(given));
    try {
      removeWork(work);
    } catch (err) {
      if (!theirs(err)) throw err;
      notes.push(`Another user's run that was killed left its work folder ${path.basename(work)} in ${namedFromStart(given)}. It stays there, as only they may remove it, and their next run into the folder does.`);
    }
  } catch (err) {
    throw inWords(err, given);
  } finally {
    folders.forEach(letGo);
  }
  return notes;
}

// An error of a step in a folder held, with the folders by their names.
function inWords(err, given) {
  err.message = `${err.lost ? `Cannot write to ${named(given)}: ` : ""}${byNames(err.message)}`;
  delete err.lost;
  return err;
}

// ─── a run stopped by a signal ────────────────────────────────────────────

// The runs of this process that began and have not ended; the folder, as
// given, of the last one that began, and whether it ended well; whether a
// signal has stopped them; and the listeners stopOnSignals added.
const going = new Set();
const last = { folder: null, done: false };
let stopping = false;
const watching = new Map();
// Whether the command line asked for JSON, as stopOnSignals was told.
let asJson = false;

// Written at once: a pipe can be asynchronous, and the process ends next.
// Written whole at once, as a signal ends the process next: a pipe a
// reader reads slowly refuses a write when it is full, and writeAll writes
// on until all of it went (lib/params.js). An error but EAGAIN, as when
// nobody reads any more, ends the writing.
function say(fd, text) {
  try {
    require("./params").writeAll(fd, text);
  } catch {
    // Nobody is reading.
  }
}

// A run stopped with Ctrl-C or a kill ends the programs it started, and
// its work folder and the folders it made go, so the folder is as it was.
// It says so, on stdout too as JSON with --json, and ends by that signal,
// so a shell running the kit in a loop stops the loop too: bash goes on
// unless its program died by SIGINT. Windows has no such signals; there
// the code says it, as it does for those of CORE.
function stopBySignal(signal, { json = false } = {}) {
  if (stopping) return;
  stopping = true;
  stopAll();
  const lost = [...going].map(abandon).find(Boolean);
  const message = last.folder === null ? "stopped" : last.done ? "" : `stopped, so ${named(last.folder)} is as it was${also(lost)}`;
  if (message && json) say(1, toJson({ ok: false, error: message }) + "\n");
  if (message) say(2, `easycaptionkit: ${terminal(message)}\n`);
  for (const [name, listener] of watching) process.removeListener(name, listener);
  watching.clear();
  if (process.platform !== "win32" && !CORE.has(signal) && process.listenerCount(signal) === 0) {
    process.kill(process.pid, signal);
    // Only reached when the signal does not end the process.
    setTimeout(() => process.exit(SIGNALS[signal] || 143), 500);
    return;
  }
  process.exit(SIGNALS[signal] || 143);
}

// For the command line: a signal stops the run as above from before the
// run begins to the end of the process, so a stop that comes a moment
// after the run failed over it, as when Ctrl-C reaches ffmpeg first, is
// still said as a stop. Elsewhere each run listens while it goes.
function stopOnSignals({ json = false } = {}) {
  asJson = json;
  watchExit();
  if (watching.size) return;
  for (const signal of Object.keys(SIGNALS)) {
    const listener = () => stopBySignal(signal, { json });
    watching.set(signal, listener);
    process.on(signal, listener);
  }
}

// Whether a signal stopped this process's runs, and whether a run began.
const stopped = () => stopping;
const began = () => last.folder !== null;

// A process that ends while a run is going, by an error nothing caught or
// a process.exit from elsewhere, ends the programs the run started, and
// its work folder and the folders it made go, as when it fails: no ffmpeg
// goes on encoding into a folder no run will clear, and no Chrome profile
// stays. Both are done at once, since a process that exits waits for
// nothing. A process that ends with code 0 while a run is going had
// nothing left to wait for, as when a program the run waited on went away
// and nothing said so: the run did not end well, and that is said, with
// code 1.
let watchingExit = false;
function watchExit() {
  if (watchingExit) return;
  watchingExit = true;
  process.on("exit", (code) => {
    const runs = [...going];
    stopAll();
    const lost = runs.map(abandon).find(Boolean);
    if (!runs.length || code || process.exitCode) return;
    const message = `the run ended before it was done, so ${named(runs[runs.length - 1].given || runs[runs.length - 1].dir)} is as it was${also(lost)}`;
    if (asJson) say(1, toJson({ ok: false, error: message }) + "\n");
    say(2, `easycaptionkit: ${terminal(message)}\n`);
    process.exitCode = 1;
  });
}

// Starts a run's folder: made when missing, with a work folder in it that
// says which process owns it. If the run is stopped with Ctrl-C or a
// kill, the programs it started, its work folder and the folders it made
// go too, and the run ends by that signal.
function begin(given, way = wayOut(given)) {
  const dir = path.resolve(given);
  watchExit();
  // Asked once more, as the video was read since.
  sure(way, cannot(given), false);
  // The first folder mkdir made, if it made any: a failed run removes
  // what it made, up to there. One that fails as it starts, as a work
  // folder the disk refuses, takes away what it made too, where it was
  // left with the folders made above it.
  const run = { dir, given, way, made: fs.mkdirSync(dir, { recursive: true }), hidden: "", work: "", keep: false };
  try {
    hold(dir);
    recover(dir, given, way);
    sure(way, cannot(given));
    run.hidden = workFolder(dir);
    writeFileIn(path.join(run.hidden, "owner.json"), JSON.stringify({ pid: process.pid, host: os.hostname(), started: new Date().toISOString() }) + "\n", 0o644);
    // What a file of the run's is to be, and nobody may change before it is
    // read back or goes to the out folder, whatever access that gives it.
    run.work = path.join(run.hidden, "new");
    makeOwnFolder(run.work, 0o700);
  } catch (err) {
    throw failed(run, err);
  }
  going.add(run);
  Object.assign(last, { folder: given, done: false });
  if (!watching.size) {
    run.stop = (signal) => stopBySignal(signal);
    for (const signal of Object.keys(SIGNALS)) process.once(signal, run.stop);
  }
  return run;
}

// A run's work folder in `dir`, by a name no other run has. Others may read
// in it as far as the umask or a default ACL lets them, as another user's
// run reads there whether this one is still going, and which files of an
// earlier run it left in .before, and add, replace or remove nothing.
function workFolder(dir) {
  for (let n = 1; ; n++) {
    const work = path.join(dir, `.easycaptionkit-work-${process.pid}-${crypto.randomBytes(4).toString("hex")}`);
    try {
      makeOwnFolder(work);
      return work;
    } catch (err) {
      if (err.code !== "EEXIST" || n >= 20) throw err;
    }
  }
}

function release(run) {
  going.delete(run);
  if (run.stop) for (const signal of Object.keys(SIGNALS)) process.removeListener(signal, run.stop);
  [run.dir, run.hidden, ...inWork(run.hidden)].forEach(letGo);
  forgetGiven();
}

// The run's files, in a folder of their own next to the work folder, when
// they cannot go in place: easycaptionkit-new, or -2 and on when that is
// taken. Made with the folder's own access, as the output folder's files
// are.
function setAside(run, names) {
  sure(run.way, cannot(run.given));
  for (let n = 1; ; n++) {
    const aside = path.join(run.dir, n === 1 ? "easycaptionkit-new" : `easycaptionkit-new-${n}`);
    try {
      makeFolderIn(aside);
    } catch (err) {
      if (err.code === "EEXIST" && n < 100) continue;
      throw err;
    }
    try {
      for (const name of names) rename(path.join(run.work, name), path.join(aside, name));
    } finally {
      letGo(aside);
    }
    return aside;
  }
}

// Moves the made files into place. What an earlier run wrote goes into the
// work folder first, so a file that cannot be moved (one a player holds
// open, say) puts everything back as it was. A captioning run also takes
// away what an earlier one made that this one does not, so nothing in the
// folder is from another run. An earlier file that cannot be put back
// stays in the work folder's .before, where the next run into the folder
// finds it; once the new files are in, .before is .replaced, which the
// next run only removes.
//
// `view` is what the guard saw of each name before the run started. A file
// that came in by one of them since, or one that changed, from a person,
// an editor's export or another tool while the encode ran, is no earlier
// run's: the folder is left as it is, and the new files go in a folder of
// their own, which the error names.
function finish(run, names, { stale = true, view = null } = {}) {
  const how = view ? OUTPUTS.filter((name) => stale || names.includes(name)).map((name) => [name, changedSince(view, inside(run.dir), name)]) : [];
  const came = how.filter(([, h]) => h === "came").map(([name]) => name);
  const changed = how.filter(([, h]) => h === "changed").map(([name]) => name);
  if (came.length || changed.length) {
    const aside = setAside(run, names);
    const given = run.given || run.dir;
    const what = [came.length ? `${list(came)} came into ${named(given)}` : "", changed.length ? `${list(changed)} changed ${came.length ? "there" : `in ${named(given)}`}` : ""].filter(Boolean).join(" and ");
    throw new Error(`${what} while this run was going, so the run left the folder as it was. Its files are in ${code(fromStart(aside))}: move them where you want them, or run again`);
  }
  // Nor does what was made of a file go in that was written over since the run
  // read it, a transcript still being written among them: it is of no one state
  // of that file.
  stillGiven();
  // Shut as the work folder is: what is in it goes back to the out folder where
  // a move fails or the run is killed, so with the access the umask gives,
  // under 002 say, a whole team could put files into a folder it may only read.
  // Another user's next run can look into it and says whose files it holds.
  const before = path.join(run.hidden, ".before");
  makeOwnFolder(before);
  const moved = [];
  const placed = [];
  try {
    for (const name of OUTPUTS) {
      if (!stale && !names.includes(name)) continue;
      if (!fs.lstatSync(wayTo(path.join(run.dir, name)), { throwIfNoEntry: false })) continue;
      sure(run.way, "");
      rename(path.join(run.dir, name), path.join(before, name));
      moved.push(name);
    }
    for (const name of names) {
      sure(run.way, "");
      rename(path.join(run.work, name), path.join(run.dir, name));
      placed.push(name);
    }
  } catch (err) {
    // The way there is not asked about for what goes back: each step goes to
    // the folders the run holds, where they still have their names, or fails.
    const left = [];
    // A new file goes from the folder, also where the work folder is no
    // longer the one it came from.
    const stay = placed.filter((name) => {
      try {
        fs.rmSync(wayTo(path.join(run.dir, name)), { force: true });
        return false;
      } catch {
        return true;
      }
    });
    for (const name of moved.reverse()) {
      try {
        rename(path.join(before, name), path.join(run.dir, name));
      } catch {
        left.push(name);
      }
    }
    // An earlier file that could not go back stays in the work folder, also
    // where that is under another name now.
    if (left.length) run.keep = true;
    const lost = lostOn(before);
    const had = lost && `the folder that had the name ${shown(lost)}`;
    const [it, is] = left.length === 1 ? ["it", "is"] : ["them", "are"];
    const now = stay.length
      ? `The new ${stay.join(", ")} ${stay.length === 1 ? "is" : "are"} still in ${had || shown(run.dir)}${left.length ? `, and the earlier ${left.join(", ")} in ${path.join(path.basename(run.hidden), ".before")} there` : ""}`
      : left.length
        ? `The earlier ${left.join(", ")} could not be put back and ${is} in ${had ? `${had}: once it has it again` : `${shown(before)}, where`} the next run into the folder puts ${it} back`
        : "The folder is as it was";
    throw new Error(`Could not move the new files into ${shown(run.dir)}: ${err.message}. ${now}`);
  }
  if (last.folder === run.given) last.done = true;
  try {
    rename(before, path.join(run.hidden, ".replaced"));
  } catch {
    // Removed under the name it has.
  }
  try {
    removeWork(run.hidden);
  } catch {
    // The files are in place; the next run into this folder removes it.
  }
  release(run);
}

// A folder's path without the \\?\ Node.js puts before the first one mkdir made
// on Windows.
const bare = (at) => at.replace(/^\\\\\?\\(UNC\\)?/, (start, share) => (share ? "\\\\" : ""));

// Ends a run that did not end well. Gives what a message adds of a folder it
// worked in that is no longer there under its name, or "".
function abandon(run) {
  const lost = lostOn(run.work || run.hidden || run.dir);
  const words = lost && lostWords(lost);
  const gone = lostOn(run.dir);
  // With no work folder yet, as where the disk refused it, there is none.
  if (!run.keep && run.hidden) {
    try {
      removeWork(run.hidden);
    } catch {
      // Gone with the next run into this folder.
    }
  }
  release(run);
  if (!run.made || gone) return words;
  // The folders this run made, deepest first, as long as they are empty:
  // what is in them otherwise is not this run's, nor is an empty one that
  // another way leads to by now.
  for (let at = run.dir; !run.way.wrong(); at = path.dirname(at)) {
    try {
      fs.rmdirSync(at);
    } catch {
      break;
    }
    if (bare(at) === bare(run.made) || path.dirname(at) === at) break;
  }
  return words;
}
const also = (words) => (words ? `. ${words[0].toUpperCase()}${words.slice(1)}` : "");

// Two turns of the event loop, so that a signal that came while the run
// worked without a pause, as it reads a large words file into captions and
// writes captions.ass, is heard before the run begins or puts its files in
// place: the process looks at the signals that came in once a turn, and a
// run that does not wait goes to its end and leaves the signal unheard.
const heard = () => new Promise((resolve) => setImmediate(() => setImmediate(resolve)));

// A run that fails ends what it started before its work folder goes: an
// ffmpeg still taking a frame would write into it.
function fail(run, err) {
  stopAll();
  throw failed(run, err);
}

// The run ended, and its error, which also says where a folder it worked in
// lost its name: a step can fail for that in words of the system's, ffmpeg's
// or Chrome's, which do not.
function failed(run, err) {
  inWords(err, run.given);
  const lost = abandon(run);
  if (!err.message.includes(lost)) err.message += also(lost);
  return err;
}

const round = (value, places = 3) => Math.round(value * 10 ** places) / 10 ** places;
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// A share in whole percent, rounded down, so a share under 1 never shows
// as 100%.
const percentOf = (share) => Math.floor(share * 100 + 1e-9);
// The encode's progress, logged at each tenth.
const encodingLine = (share) => `Encoding ${percentOf(share)}%`;

// A still picture given as the video, as a thumbnail or a poster frame can
// be, is refused as musicfit refuses one, where its length of a frame said
// the words belong to another video: one frame and no sound, of one of the
// kinds ffmpeg reads with a picture reader (jpeg_pipe, png_pipe and the
// other _pipe ones), or lasting no more than a tenth of a second. A picture
// over sound, or one frame held for seconds, is a video, and is captioned.
// So is a photo that holds a few pictures, one behind another: a phone's
// HDR photo has a second one that says how bright each place is, and other
// cameras put a preview there. The picture reader gives each as a frame, 25
// a second, and a fifth of a second of them is no video to caption.
const PICTURE = /_pipe$/;
const PHOTO = 5;
function notStill(video, name) {
  if (video.audio.length) return;
  const picture = PICTURE.test(video.format);
  if (video.frames <= 1 && (picture || !(video.duration > 0.1))) throw new Error(`${name} is a still picture, not a video`);
  if (picture && video.frames <= PHOTO) throw new Error(`${name} is a photo that holds ${video.frames} pictures, as a phone's HDR photo or one with a preview in it does, not a video`);
}

// The words, cut to the video: words after its end are left out, a word
// that runs past it is cut there.
function fitWords(read, duration, givenBy = "") {
  const notes = [];
  if (!Number.isFinite(duration)) return { words: read.words, notes };
  const words = startedBy(read.words, duration).map((w) => ({ ...w, end: Math.min(w.end, duration) }));
  const dropped = read.words.length - words.length;
  // `givenBy`: the file that gives the length where no video was given,
  // which says nothing of whether its own words belong to its video.
  const end = `${duration.toFixed(2)} s${givenBy ? `, as ${givenBy} gives its length` : ""}`;
  if (dropped) notes.push(`${dropped} ${dropped === 1 ? "word starts" : "words start"} after the video ends (${end}) and ${dropped === 1 ? "was" : "were"} left out.${givenBy ? "" : " Check that the words belong to this video, or give --words-from where they are those of a longer one it was cut out of."}`);
  if (!words.length) throw new Error(`Every word starts after the video ends (${end}). ${givenBy ? "The times in that file or the length it gives are wrong" : "The words are those of a longer video this one was cut out of, which --words-from is for, or of another video, or their times are in another unit"}`);
  const last = words[words.length - 1].end;
  if (!givenBy && last < duration * 0.5 && duration > 20) notes.push(`The words end at ${last.toFixed(1)} s, before half of the video (${duration.toFixed(1)} s). Check that they belong to this video.`);
  return { words, notes };
}

// The style and the letter size a run draws in, { style, size, notes }: the
// ones asked for, but where the words were spoken and their file times whole
// lines alone, there line by line with no word lit. A word's own time is then
// a guess by its length: on three recorded talks, 10, 23 and 37 of 100 words
// would have lit up over half a second before or after they were said, some
// by seconds, and spread over the parts of a line that are not silent still
// 6, 16 and 27, so neither is good enough to light one. A demo's steps have
// no speaker to be early for.
function drawnAs(options, read, first, origin) {
  const { style, size } = options;
  const spread = read.words.filter((w) => !w.timed && !w.placed).length;
  if (style === "line" || !spread || fromSteps({ format: read.format, firstFormat: first, origin })) return { style, size, notes: [] };
  const come = spread === read.words.length ? "The words come with times for whole lines and none for each word" : `${spread} of the ${read.words.length} words ${spread === 1 ? "comes with the time of its" : "come with the time of their"} whole line and none of ${spread === 1 ? "its" : "their"} own`;
  // One word in ten at most: the style stays, and what is a guess in it is told.
  if (!read.byLine) return { style, size, notes: [`${come}, so the moment ${spread === 1 ? "it" : "each of them"} ${style === "word" ? "shows" : "lights up"} is a guess, which can be off by seconds. A speech-to-text JSON with a time for every word fixes that.`] };
  const how = style === "word" ? "whole, line by line, and not one word at a time" : "whole, and no word is lit";
  return {
    style: "line",
    // The size a run of the word style has where none was given is for one word alone.
    size: style === "word" && size === 9.5 && !options.sizeGiven ? 6.5 : size,
    notes: [`${come}, so each caption shows ${how}: a word's time would be a guess, which can be off by seconds. For captions that follow the spoken word, give a speech-to-text JSON with word times, as WhisperX writes it and whisper.cpp does with -ojf.`],
  };
}

function cueLayout(options, width, height, places) {
  const style = options.style;
  const lines = style === "word" ? 1 : options.lines;
  const place = captionLayout(width, height, places, { style, size: options.size, position: options.position, lines, box: Boolean(options.box) });
  const maxChars = options.maxChars || charsThatFit(place.glyphWidth, place.fontPx);
  return { place, lines, maxChars };
}

// A color #rrggbb as its red, green and blue, 0 to 255.
const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

// The color matrices a note names, by ffprobe's names for them.
const MATRICES = { bt709: "BT.709", bt601: "BT.601", bt2020: "BT.2020", bt2020c: "BT.2020 constant luminance", ictcp: "ICtCp", "ipt-c2": "IPT-C2", "ycgco-re": "YCgCo-R", "ycgco-ro": "YCgCo-R", smpte2085: "SMPTE ST 2085", "chroma-derived-nc": "chromaticity derived", "chroma-derived-c": "chromaticity derived constant luminance" };

// The captions SRT readers would take for formatting, by number.
function specialNote(cues) {
  const odd = cues.filter((cue) => cue.lines.some((line) => SRT_SPECIAL.test(line))).map((cue) => cue.n);
  if (!odd.length) return [];
  const which = odd.length > 6 ? `${odd.slice(0, 6).join(", ")} and ${odd.length - 6} more` : list(odd.map(String));
  return [`${odd.length === 1 ? `Caption ${which} has` : `Captions ${which} have`} < > { } or \\ in ${odd.length === 1 ? "it" : "them"}, which SRT readers take for formatting, so captions.srt has ‹ › ( ) and ⧵ in their place, and captions.ass ( ) and ⧵.`];
}

// The letters libass drew boxes for, since this machine has no font it
// can draw them with, as notes: emoji, which libass draws in no color
// font, and any other letters, with what to do. `missing` and `unsure`
// are assLetters': where nothing says which font an emoji goes in, as on
// macOS and Windows, the note says it can be a box.
const EMOJI = /[\p{Extended_Pictographic}\p{Regional_Indicator}]/u;
function missingNotes(missing, unsure = []) {
  const boxes = (n) => (n === 1 ? "a box for it" : "boxes for them");
  const emoji = missing.filter((m) => EMOJI.test(m.letter));
  const other = missing.filter((m) => !EMOJI.test(m.letter));
  const notes = [];
  if (emoji.length) notes.push(`libass draws no color emoji, and this machine has no other font that draws ${emoji.length === 1 ? "the emoji" : `the ${emoji.length} emoji`} in ${captionsOf(emoji)} (${lettersOf(emoji)}) whole, so the video shows ${boxes(emoji.length)}. Leave out --libass to have Chrome draw ${emoji.length === 1 ? "it" : "them"}.`);
  if (other.length) notes.push(`${boxesText(other, "libass")} ${installText(other)}`);
  if (unsure.length) notes.push(`libass draws no color emoji, so ${unsure.length === 1 ? "the emoji" : `the ${unsure.length} emoji`} in ${captionsOf(unsure)} (${lettersOf(unsure)}) can show as ${unsure.length === 1 ? "a box" : "boxes"}: nothing on this machine says which font libass draws ${unsure.length === 1 ? "it" : "them"} with. Leave out --libass to have Chrome draw ${unsure.length === 1 ? "it" : "them"}.`);
  return notes;
}

// The letters Chrome drew as boxes, [{ letter, cue }], as a note: which,
// and what to do.
const boxesNotes = (boxes) => (boxes.length ? [`${boxesText(boxes, "chrome")} ${installText(boxes)}`] : []);

// The folder of a fonts.css font's files, which ffmpeg's ass filter finds
// the font of captions.ass in when it is its fontsdir, from the output
// folder `dir`, where captions.ass is and the filter is run; else "". It is
// the route between the real folders, as the filter walks it from there:
// one by the names the run was given goes up through a link to the out
// folder by the link's own names, which from the real folder lead
// elsewhere and name the folders above it.
const fontsFolder = (look, dir) => (look.from === "fonts.css" && look.faces.length ? fromFolder(dir, path.dirname(look.faces[0].file)) : "");

// The folder ffmpeg's ass filter finds the look's font files in, { dir,
// names, left }: a folder of the run's hidden one that holds those files alone,
// each linked, or copied where no link can be made, and the name each has
// there with the file it is, or no folder when the look has none. libass
// reads every file of the folder it is given into memory, and the folder
// of a fonts.css made elsewhere can hold any file next to its fonts, which
// that fonts.css can name too: a file past 64 MB, or one that does not
// start as a font file does, which the kit's own measuring passes over
// too, is no font libass can use, and is left out, as is one that cannot
// be read (see notFont). `left` gives each such file with why, [{ file,
// why }]. libass passes over a file whose name starts with a dot, and
// names one it cannot open by its name, which a line break cuts in two and
// in which ffmpeg writes other control characters as ?, so such a file
// goes in as font, with its extension.
function fontsOfLook(look, hidden) {
  const names = new Map();
  const left = [];
  if (!look.faces.length) return { dir: "", names, left };
  const dir = path.join(hidden, "fonts");
  // The user's own files are in it, by a name others would reach them by.
  makeOwnFolder(dir, 0o700);
  const taken = new Set();
  for (const file of new Set(look.faces.map((f) => f.file))) {
    const why = notFont(file);
    if (why) {
      left.push({ file, why });
      continue;
    }
    const own = path.basename(file);
    const base = /^\.|[\u0000-\u001f]/.test(own) ? `font${/^\.\w+$/.test(path.extname(own)) ? path.extname(own) : ""}` : own;
    // Cut to 255 bytes, as a file of a kit on NTFS can have a name of 255
    // characters and up to 765 bytes, which the disk of the work folder may
    // not take and which is past the room a run leaves for one (OUT_ROOM).
    let name = within("", base);
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = within(`${n}-`, base);
    taken.add(name.toLowerCase());
    const to = wayTo(path.join(dir, name));
    try {
      fs.linkSync(file, to);
    } catch {
      // Where no link can be made, as across file systems, a copy, which
      // stops the run with what the system said where it fails, as on a
      // full disk.
      copyFont(file, to);
    }
    // What came to the font's name since it was looked at, as a named pipe,
    // at which ffmpeg would wait. Nobody else can change what is here.
    const other = notFont(to);
    if (other) {
      fs.rmSync(to, { force: true });
      left.push({ file, why: other });
      continue;
    }
    names.set(name, file);
  }
  return { dir, names, left };
}

// A name made of `head` and `base`, held to the 255 bytes a disk takes for
// a name (lib/paths.js NAME_MOST): base's name before its extension is cut
// short where it would pass them, as 2- before a file's own name of 255
// bytes would.
function within(head, base) {
  const name = `${head}${base}`;
  if (Buffer.byteLength(name) <= NAME_MOST) return name;
  const ext = path.extname(base);
  let stem = Array.from(base.slice(0, base.length - ext.length));
  while (stem.length && Buffer.byteLength(`${head}${stem.join("")}${ext}`) > NAME_MOST) stem.pop();
  return `${head}${stem.join("")}${ext}`;
}

// Font files of the look by the names fonts.css gives them, three at most
// and how many more, and whether there is one or more.
function filesOfLook(look, files) {
  const names = files.map((file) => shown(look.faces.find((f) => f.file === file).name));
  const which = names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : list(names);
  return `${which}, ${names.length === 1 ? "a font file" : "font files"} fonts.css gives for ${look.family}`;
}

// What a run says of the font files of the look this ffmpeg's libass
// cannot use, [{ file, name, line }] (see libassUnopened): which, what
// libass said, and what to do. libass names a file by the name it has in
// libass's folder (`name`), so its words are given for the first file that
// went in by its own name, and for none where every one went in by another
// (see fontsOfLook). A WOFF2 file opens where ffmpeg's FreeType reads WOFF2,
// and Chrome reads WOFF2; a damaged one opens in neither. Chrome draws the
// captions only where it starts, and a run with --libass does not start it,
// so that way is given last, for where it starts.
function unopenedText(look, unopened) {
  const own = unopened.find((u) => u.name === path.basename(u.file));
  const ways = unopened.some((u) => woff2Like(u.file)) ? "Give fonts.css the font as a TTF or OTF file, or, where this ffmpeg's FreeType reads no WOFF2, as in the static builds of BtbN's FFmpeg-Builds, set FFMPEG_PATH to an ffmpeg whose FreeType does" : "Give fonts.css a file of the font that libass can use";
  return `This ffmpeg's libass cannot use ${filesOfLook(look, unopened.map((u) => u.file))}${own ? `: it said ${quoted(own.line)}` : ""}. ${ways}. Where Chrome starts here, leave out --libass to have Chrome draw the captions`;
}

// What a run says of the font files of the look it does not give libass,
// [{ file, why }] (see fontsOfLook): which, why, and what to do, Chrome's
// way last, as above.
function leftText(look, left) {
  const why = [...new Set(left.map((l) => l.why))];
  const reason = why.length > 1 ? `${why.slice(0, -1).join(", ")} or ${why[why.length - 1]}` : why[0];
  return `libass cannot be given ${filesOfLook(look, left.map((l) => l.file))}: ${left.length === 1 ? "it" : "each"} ${reason}, and easycaptionkit gives libass no such file. Give fonts.css another file of the font. Where Chrome starts here, leave out --libass to have Chrome draw the captions`;
}

// The options of a run as the runs its report gives take them again (see
// report's captionParams and subtitlesParams): its files, `files`, and every
// option, with the program it was started with.
const rerunOf = (options, files) => ({ program: options.program, ...files, places: options.places, style: options.style, lines: options.lines, maxChars: options.maxChars, size: options.size, sizeGiven: options.sizeGiven, wordsFrom: options.wordsFrom, position: options.position, box: options.box, libass: options.libass, brand: options.brand, fonts: options.fonts, font: options.font, highlight: options.highlight, soundTracks: options.soundTracks });

// What fontconfig gives for a letter the font of captions.ass lacks, for
// a look: bold as it is, in the language of its words, asked through a
// file in the run's work folder, `folder` (see look's fcMatch).
const givenFor = (look, folder) => (code) => fallbackFont(code, look.weight, look.lang, { folder });

// What the look needs to know of the words' scripts: the language of
// CJK words, whether there are Arabic letters, and the scripts of India
// and Southeast Asia they hold letters of.
const scriptsOf = (words) => {
  const texts = words.map((w) => w.text);
  return { lang: cjkLanguage(texts), arabic: arabicIn(texts), scripts: scriptsIn(texts) };
};

// What captions.json says of where a run's words came from: the words file,
// from the folder, what it is, and, where its words are those of a longer
// video, the second of it this one begins at (`wordsFrom`).
function wordsOrigin(file, dir, { read, first, words, origin, wordsFrom }) {
  return { file: path.basename(file), from: fromFolder(dir, file), format: read.format, about: read.about, ...(first !== read.format ? { firstFormat: first } : {}), ...(wordsFrom ? { wordsFrom } : {}), count: words.length, byWord: read.byWord, ...(origin ? { origin } : {}) };
}

// What the log says of the words a run read.
const readLine = (words, file, { about }, wordsFrom) => `Read ${count(words.length, "word", "words")} from ${shown(path.basename(file))}${wordsFrom ? `, from ${clockTime(wordsFrom)} on` : ""} (${about})`;

// caption_video. options: { words, wordsFrom, style, places, brand, fonts,
// font, highlight, position, lines, maxChars, size, box, libass, soundTracks,
// out, log }
async function captionVideo(videoFile, options) {
  const log = options.log || (() => {});
  notAddresses({ video: videoFile, words: options.words, brand: options.brand, fonts: options.fonts });
  mustExist(videoFile, "file");
  mustExist(options.words, "file");
  if (options.brand) mustExist(options.brand, "file or folder");
  if (options.fonts) mustExist(options.fonts, "file or folder");
  keepFiles({ video: videoFile, words: options.words, brand: options.brand, fonts: options.fonts });
  const folder = outFolder(options, `easycaptionkit-${slug(videoFile)}`, { kind: "video", file: videoFile }, options.words);
  const dir = folder.dir;
  const origin = originOf(dir, options.words);
  const way = writable(dir, { files: [videoFile, options.words, options.brand, options.fonts] });
  const notes = recover(path.resolve(dir), dir, way);
  const view = guard(dir, { video: videoFile, timeline: timelineOf(videoFile), words: options.words, brand: options.brand, fonts: options.fonts }, { options });
  const useLibass = Boolean(options.libass);
  // Chrome keeps its profile in the temporary folder.
  const temp = useLibass ? "" : tempProblem();
  if (temp) throw new Error(`${temp}. Set it to a folder, or unset it`);
  // Each program the run uses is asked its version before the video is
  // read, Chrome while ffmpeg is: one that cannot be started or does not
  // answer as itself stops the run with what the system or the program
  // said, ffmpeg's first.
  const chrome = useLibass ? null : chromeReady();
  if (chrome) chrome.catch(() => {});
  let tools;
  try {
    tools = await ffmpeg.ready();
  } catch (err) {
    // A Chrome slow to answer is not waited for.
    stopAll();
    throw err;
  }
  if (chrome) await chrome;
  const bins = { ffmpeg: tools.ffmpeg, ffprobe: tools.ffprobe, places: tools.places };
  const [video, caps] = await Promise.all([ffmpeg.readVideo(videoFile, bins, { asked: options.soundTracks || null, log }), ffmpeg.capabilities(bins, tools.version)]);
  // Without an AAC encoder a sound on one side alone goes in as it is.
  if (!caps.aac && video.one && video.one.tracks.length === 1) video.one = null;
  video.interlaced = await ffmpeg.twoFields(video, bins);
  notStill(video, videoFile);
  if (!caps.encoder) throw new Error("This ffmpeg has no H.264 encoder (libx264, VideoToolbox, OpenH264 or Media Foundation), so it cannot write the captioned MP4");
  // Chrome's way last, for where it starts, as for the font files libass
  // cannot use: a run can come to --libass because Chrome does not start.
  const brew = process.platform === "darwin" ? "Homebrew's ffmpeg comes without libass and its ffmpeg-full with it: run brew install ffmpeg-full, then set FFMPEG_PATH to $(brew --prefix ffmpeg-full)/bin/ffmpeg. " : "";
  if (useLibass && !caps.libass) throw new Error(`This ffmpeg has no libass (its ass filter), so --libass cannot draw the captions. Install an ffmpeg built with libass, or set FFMPEG_PATH to one. ${brew}Where Chrome starts here, leave out --libass to have Chrome draw the captions`);
  if (!useLibass && !caps.overlay) throw new Error("This ffmpeg has no overlay filter, so it cannot lay the captions over the video");
  const read = await asGiven(() => loadWords(options.words, { from: options.wordsFrom, lasts: video.duration }));
  const first = firstFormat(read, origin);
  const { style, size, notes: styleNotes } = drawnAs(options, read, first, origin);
  const look = await asGiven(() => lookOf({ ...options, style, ...scriptsOf(read.words) }));
  if (folder.note) notes.push(folder.note);
  notes.push(...read.notes, ...look.notes, ...video.notes);
  const { width, height } = video.out;
  const places = options.places && options.places.length ? options.places : defaultPlaces(width, height);
  notes.push(...styleNotes);
  const { place, lines, maxChars } = cueLayout({ ...options, style, size }, width, height, places);
  notes.push(...place.notes);
  const fitted = fitWords(read, video.duration);
  notes.push(...fitted.notes);
  // A part of the demo's video is shorter than what is left of it from there.
  const { wordsFrom } = options;
  const off = read.format === "steps" && read.video ? video.duration - read.video.duration : 0;
  if (wordsFrom ? off > 0.5 : Math.abs(off) > 0.5) notes.push(`steps.json is for a video ${wordsFrom ? `that goes on for ${read.video.duration.toFixed(1)} s from ${clockTime(wordsFrom)}` : `${read.video.duration.toFixed(1)} s long`}, and this one is ${video.duration.toFixed(1)} s. The captions follow the steps' times.`);
  const words = fitted.words;
  log(readLine(words, options.words, read, wordsFrom));
  const cues = buildCues(words, { lines, maxChars, hard: read.hard, duration: video.duration });
  const states = makeStates(cues, words, style);
  log(`Cut ${words.length === 1 ? "it" : "them"} into ${count(cues.length, "caption", "captions")}`);
  notes.push(...specialNote(cues));
  if (video.rotation) notes.push(`The video is stored turned ${video.rotation} degrees; it was captioned upright, as players show it, and written upright.`);
  if (video.interlaced && !video.interlaced.whole) notes.push("The video is interlaced, with two fields in each frame, as camcorders and TV channels have it; each frame was made into one whole picture.");
  if (video.sar !== 1) notes.push(`The video's pixels are not square (${video.sar.toFixed(3)}:1); it was scaled to ${width}x${height} with square pixels first.`);
  if (video.width !== width || video.height !== height) notes.push(`The video is ${video.width}x${video.height}; H.264 needs even sides, so the last ${video.width !== width && video.height !== height ? "column and row" : video.width !== width ? "column" : "row"} of pixels ${video.width !== width && video.height !== height ? "were" : "was"} cut, to ${width}x${height}.`);
  if (video.hdr) notes.push(`The video is HDR (${/arib/.test(video.color.transfer) ? "HLG" : "PQ"}). It ${caps.tenBit ? "stays HDR in 10 bits" : "was written in 8 bits with its HDR tags, since this ffmpeg's x264 writes no 10 bits, so smooth skies can band"}, and the captions keep their colors, with white at the reference white for graphics on HDR, not the brightest the screen shows. Check it on the phone it was shot with.`);
  // What the picture loses on its way to the 8-bit 4:2:0, or 10-bit for HDR, every app takes.
  const format = ffmpeg.pixelFormat(video.pixFmt);
  const bits = video.hdr && caps.tenBit ? 10 : 8;
  if (format.rgb) notes.push(`The video's picture is stored as RGB (${video.pixFmt}); it was written as ${bits}-bit 4:2:0, with the ${MATRICES[ffmpeg.colorOf(video).matrix]} matrix, which every app takes.`);
  else {
    const changed = [...(format.bits > bits && !video.hdr ? [[`${format.bits}-bit`, `${bits}-bit`]] : []), ...(format.chroma && format.chroma !== "4:2:0" ? [[format.chroma, "4:2:0"]] : [])];
    if (changed.length) notes.push(`The video is ${changed.map((c) => c[0]).join(" ")}; it was written as ${changed.map((c) => c[1]).join(" ")}, which every app takes.`);
  }
  notes.push(...tracksNotes(video), ...sidesNotes(video));
  const color = ffmpeg.colorOf(video, caps.colorNames);
  if (color.kept) notes.push(`The video's color matrix is ${MATRICES[color.kept] || color.kept}, which ffmpeg converts no colors into, so captioned.mp4 keeps it, and the captions' colors are coded in ${MATRICES[color.matrix]}: a player that follows the video's matrix shows the captions in other colors.`);
  notes.push(...unreadSound(video));
  const lost = leftOut(video);
  if (lost) notes.push(lost);
  const timeline = timelineBeside(videoFile);
  if (timeline.note) notes.push(timeline.note);
  // Frames at a steady rate where the video has too few for the captions,
  // said here once the result shows which captions are on its frames.
  const fill = ffmpeg.fillFor(video, states);
  const fillAt = notes.length;

  await heard();
  const run = begin(dir, way);
  try {
    const out = path.join(run.work, "captioned.mp4");
    let drawn = null;
    // How each sound track was written: copied, or made AAC.
    let sound = [];
    // The color tags ffmpeg reads captioned.mp4 by for the pictures, and
    // the ones it leaves out of them.
    let frameTags = {};
    const titled = path.basename(videoFile);
    // captions.ass draws a caption smaller where the burned one is.
    // The font captions.ass names, as libass and players that read ASS
    // make it: a font asked for by name is what this machine gives for it.
    const libassFont = look.from === "fonts.css" ? null : machineFont(look.family || "Arial", look.weight, { folder: run.work });
    // libass finds a font through fontconfig for each letter its own font
    // lacks: one no font on this machine has, as fontconfig lists them, is
    // a box, which needs no asking.
    const every = useLibass ? machineLetters() : null;
    const font = assFont(look, libassFont, { fallback: givenFor(look, run.work), lacks: every ? (code) => !every(code) : null });
    const letters = assLetters(cues, font);
    // The letters the video shows as boxes, [{ letter, cue }].
    let boxes = useLibass ? letters.missing : [];
    // captions.ass names the video's own matrix and range for players; the
    // file libass burns can name others, and give other colors (assColors).
    const assFile = (scales, { stored = null, matrix = color.header, tint = null } = {}) => ass(cues, words, { states, style, look: { ...look, tool: TOOL }, place, title: titled, stored, scales, font, matrix, tint });
    const progress = (share) => log(encodingLine(share));
    const unit = style === "word" ? ["word", "words"] : ["caption", "captions"];
    if (useLibass) {
      // Where captions.ass sets a letter in the font of fonts.css, a file
      // fonts.css gives for the weight and style it sets letters in that
      // libass cannot use, or is not given, stops the run before anything is
      // drawn, whatever letters the file's unicode-range holds: libass draws
      // another font in the place of such a file, for the letters fonts.css
      // gives it for. Where captions.ass sets every letter in another font,
      // as Japanese over a Latin font, and for the files of other weights and
      // styles, which it draws nothing with, libass is not asked.
      const fonts = fontsOfLook(look, run.hidden);
      const drawing = new Set(letters.own > 0 ? facesAt(look).map((f) => f.file) : []);
      const left = fonts.left.filter((l) => drawing.has(l.file));
      if (left.length) throw new Error(leftText(look, left));
      const asked = [...fonts.names].filter(([, file]) => drawing.has(file)).map(([name]) => name);
      const unopened = await ffmpeg.libassUnopened(bins, run.work, fonts.dir, asked);
      if (unopened.length) throw new Error(unopenedText(look, unopened.map((u) => ({ file: fonts.names.get(u.name), name: u.name, line: u.line }))));
      log(`Drawing ${count(states.length, "caption state", "caption states")} with libass`);
      // libass measures nothing it is given: a line that by the estimate is
      // wider than the safe space is drawn smaller.
      const scales = estimatedScales(cues, words, { style, place, font });
      writeFileIn(path.join(run.work, "captions.ass"), assFile(scales));
      // libass draws from a copy whose colors are the video's own where that is in
      // HDR or in wider colors, as Chrome's are, and that names the matrix and range
      // the picture has as the ass filter gets it, or, for a filter that
      // converts every color as BT.601 does, gives it the colors that come
      // out as the video's own; captions.ass keeps its own.
      const kind = ffmpeg.kindOfColors(video);
      const draw = ffmpeg.assColors(color, await ffmpeg.libassFollows(bins, run.work, caps));
      let burnAss = path.join(run.work, "captions.ass");
      if (kind || draw.header !== color.header || draw.tint) {
        burnAss = path.join(run.work, "burn.ass");
        writeFileIn(burnAss, assFile(scales, { stored: kind ? (hex) => hexStored(kind, hex) : null, matrix: draw.header, tint: draw.tint }));
      }
      const made = await ffmpeg.burn({ bins, caps, video, output: out, ass: burnAss, assMatrix: draw.matrix, assFull: draw.full, fontsDir: fonts.dir, fill, onProgress: progress });
      // A lit color such a filter cannot give as the video's matrix codes it
      // comes out as the nearest it can draw.
      const own = kind ? hexStored(kind, look.highlight) : look.highlight;
      const reach = draw.tint && style !== "line" ? ffmpeg.as601(own, color.matrix).shown : "";
      if (reach && rgbOf(reach).some((c, i) => Math.abs(c - rgbOf(own)[i]) > 3)) notes.push(`This ffmpeg's ass filter converts every color as BT.601 does, so libass cannot draw ${look.highlight} as the video's ${MATRICES[color.matrix]} holds it: the lit word shows ${kind ? "the" : `as ${reach}, the`} nearest it can draw. Leave out --libass to have Chrome draw it.`);
      notes.push(...made.notes);
      sound = made.tracks;
      frameTags = made.frameTags;
      const small = shrunkOf(scales);
      if (small.count) notes.push(`${small.count} ${small.count === 1 ? `${unit[0]} has` : `${unit[1]} have`} a line longer than the safe space takes at ${place.fontPx} px, by an estimate of the letters' width, so libass drew ${small.count === 1 ? "it" : "them"} smaller, ${small.count === 1 ? "at" : "the smallest at"} ${percentOf(small.smallest)}% of the size.`);
      // A variable file draws thin letters only where it draws any.
      const face = letters.own > 0 ? variableFace(look) : null;
      notes.push(...missingNotes(letters.missing, letters.unsure));
      if (face) notes.push(`libass draws ${look.family} from ${face.name}, a file of the weights ${face.weight[0]} to ${face.weight[1]}, at that file's default weight, not at ${look.weight}, so the letters are thinner than Chrome draws them. Leave out --libass to draw the ${look.weight}.`);
      // libass finds a file of the fonts folder by the names in it.
      if (look.from === "fonts.css" && !font.family) notes.push(`${look.faces[0].name || path.basename(look.faces[0].file)} gives no family name easycaptionkit can read, so captions.ass names the font ${look.family}, as fonts.css does. libass finds a font file by the names in it, so it may have drawn the captions with another font.`);
    } else {
      log(`Drawing ${count(states.length, "caption state", "caption states")} in Chrome`);
      try {
        drawn = await renderStates({ cues, words, states, style, look, place, duration: video.duration, dir: run.work, log, boxed: (all, fonts) => chromeBoxes(all, fonts, { kit: kitLetters(look) }) });
      } catch (err) {
        // A Chrome that cannot start here (no usable sandbox, as in a
        // container) stops the run before the encode; libass needs none,
        // and draws a font of fonts.css only where this ffmpeg's libass can
        // use its files. A Chrome the system stopped as memory ran out can
        // draw with fewer jobs at once, or a smaller video. A message that
        // ends with a full stop, as one of what to do does, keeps only that
        // one.
        const said = err.message.replace(/\.$/, "");
        if (err.chrome && err.signal === "SIGKILL") err.message = `${said}. Run again with fewer jobs at once or with a smaller video, or pass --libass to have ffmpeg draw the captions without Chrome where this ffmpeg's libass can use the font files of fonts.css`;
        else if (err.chrome && err.start) err.message = `${said}. Pass --libass to have ffmpeg draw the captions without Chrome where this ffmpeg's libass can use the font files of fonts.css`;
        throw err;
      }
      writeFileIn(path.join(run.work, "captions.ass"), assFile(drawn.scales));
      log(`Encoding ${shown(titled)} with the captions (${caps.encoder.name})`);
      const made = await ffmpeg.burn({ bins, caps, video, output: out, overlay: { file: drawn.file, y: drawn.y }, fill, onProgress: progress });
      notes.push(...made.notes);
      sound = made.tracks;
      frameTags = made.frameTags;
      boxes = boxesIn(cues, drawn.boxes);
      notes.push(...boxesNotes(boxes));
      if (drawn.failedFonts.length) notes.push(`Chrome could not load the font ${[...new Set(drawn.failedFonts)].join(", ")}; the next font in the list drew the captions.`);
      if (drawn.shrunk) notes.push(`${drawn.shrunk} ${drawn.shrunk === 1 ? `${unit[0]} was` : `${unit[1]} were`} wider than the safe space and drawn smaller to fit, ${drawn.shrunk === 1 ? "at" : "the smallest at"} ${percentOf(drawn.smallest)}% of the size.`);
    }
    // The timeline is written as the other files are, so it takes the umask
    // and the folder's default ACL, where a copy would keep the mode of the
    // file it copies.
    const names = ["captioned.mp4", "captions.ass"];
    if (timeline.copy) {
      writeFileIn(path.join(run.work, "captioned.timeline.json"), timeline.copy);
      names.push("captioned.timeline.json");
    }
    writeFileIn(path.join(run.work, "captions.srt"), srt(cues));
    writeFileIn(path.join(run.work, "captions.vtt"), vtt(cues, { note: `${TOOL}, from ${path.basename(options.words)}` }));
    names.push("captions.srt", "captions.vtt");

    // What the result is, measured: its frames' own times give the frame
    // each change shows on, whatever the frame rate does.
    const [result, times] = await Promise.all([ffmpeg.probe(out, bins, ffmpeg.OWN), ffmpeg.frameTimes(out, bins)]);
    const rate = ffmpeg.rateOf(times, result.fps);
    if (rate.variable) notes.push(`The video's frame rate varies (${round(rate.fps, 3)} fps on average); every frame keeps its own time.`);
    // A caption state starts at its time to the millisecond on Chrome's
    // states, to the hundredth of a second in ASS.
    const frameStep = useLibass ? 0.01 : 0.001;
    const unseen = onNoFrame(cues, times, frameStep);
    if (fill) notes.splice(fillAt, 0, fillNote(video, fill, unseen));
    if (unseen.length) notes.push(`${unseen.length === 1 ? `Caption ${unseen[0]} shows` : `Captions ${list(unseen.map(String))} show`} on no frame of captioned.mp4, which has no frame while ${unseen.length === 1 ? "it is" : "they are"} up. ${unseen.length === 1 ? "It is" : "They are"} in captions.srt, captions.vtt and captions.ass.`);
    log("Making sheet.png and safe-zones.png");
    const widest = cues.reduce((a, b) => (b.lines.length > a.lines.length || (b.lines.length === a.lines.length && b.chars > a.chars) ? b : a), cues[0]);
    const pictures = { sheet: 0 };
    const zonesFile = path.join(run.work, "safe-zones.png");
    const sheetFile = path.join(run.work, "sheet.png");
    // Chrome lays the pictures out. Where there is none, or it cannot start
    // or stops, ffmpeg makes plainer ones: the captions are in the video
    // by now, and the pictures only show them. A run that drew them with
    // libass asks Chrome its version here, which a run that drew them with
    // Chrome did before any work, with the temporary folder.
    let plain = useLibass ? (await chromeProblem()) || tempProblem() : "";
    if (!plain) {
      try {
        await safeZonesPng({ bins, video, output: out, zones: place.zones, cue: widest, times, file: zonesFile, dir: run.work, frameTags });
        pictures.sheet = await sheetPng({ bins, video, output: out, cues, times, file: sheetFile, dir: run.work, frameTags });
      } catch (err) {
        if (!err.chrome) throw err;
        plain = `Chrome could not draw them: ${err.message}`;
      }
    }
    if (plain) {
      pictures.sheet = await plainPictures({ bins, video, output: out, cues, times, zones: place.zones, cue: widest, sheetFile, zonesFile, dir: run.work, frameTags });
      notes.push(`ffmpeg made sheet.png and safe-zones.png, plainer than Chrome lays them out, since ${plain.replace(/\.$/, "")}. The frames have no caption numbers or times on them, and the margins no app buttons or names.`);
    }
    names.push("sheet.png", "safe-zones.png");

    const facts = {
      tool: TOOL,
      out: dir,
      video: { file: path.basename(videoFile), from: fromFolder(run.dir, videoFile), ...describe({ ...video, audio: video.there || video.audio }) },
      // Each sound track as it was written: copied, or made AAC from the codec it had,
      // or several of the video's as one.
      output: { file: "captioned.mp4", ...withSound(describe(result, rate, times.length), sound), encoder: caps.encoder.name },
      source: wordsOrigin(options.words, run.dir, { read, first, words, origin, wordsFrom }),
      style,
      drawnWith: useLibass ? "libass" : "chrome",
      look,
      places: place.zones,
      layout: { ...place, zones: undefined, maxChars, lines },
      band: drawn ? { y: drawn.y, height: drawn.height } : null,
      reach: drawn ? drawn.reach : null,
      states: drawn ? drawn.states : states.length,
      fontsDrawn: drawn ? drawn.fonts : [],
      fontFirst: drawn ? drawn.first : "",
      boxes,
      libassFont: useLibass ? libassFont : null,
      // The name captions.ass gives the font, from its file for fonts.css,
      // and the fonts it sets the letters in that the font lacks.
      assFamily: font.family || look.family || "Arial",
      assFonts: fontsFolder(look, dir),
      assFallbacks: letters.fallbacks,
      assLetters: { total: letters.total, own: letters.own },
      // What the runs to fix a word and to burn the free font give again.
      rerun: rerunOf(options, { video: videoFile, words: options.words }),
      cues,
      wordList: words,
      reading: readingSpeed(cues),
      sheet: pictures.sheet,
      timelineCopied: names.includes("captioned.timeline.json"),
      moment: round(shotOf(widest, times).time, 2),
      frameTimes: times,
      frameStep,
      notes,
    };
    writeFileIn(path.join(run.work, "CAPTIONS.md"), captionsMarkdown(facts));
    names.push("CAPTIONS.md");
    const files = writtenFiles(run.work, names);
    writeFileIn(path.join(run.work, "words.json"), toJson(wordsJson(words, read, files, first, video.duration), 2) + "\n");
    const json = captionsJson({ ...facts, files: { ...files, ...writtenFiles(run.work, ["words.json"]) } });
    writeFileIn(path.join(run.work, "captions.json"), toJson(json, 2) + "\n");
    names.push("words.json", "captions.json");
    await heard();
    finish(run, names, { view });
    return { dir, captions: json, facts };
  } catch (err) {
    return fail(run, err);
  }
}

// The note for a video given frames at a steady rate, as fillFor says,
// and `unseen`, the captions that still show on no frame of the result.
// Where no caption would have come late, the video got them for its last
// screen alone.
function fillNote(video, fill, unseen = []) {
  const lost = fill.lost ? ` ${count(fill.lost, "frame comes", "frames come")} faster than that and ${fill.lost === 1 ? "is" : "are"} left out.` : "";
  if (!fill.captions) return `The video's last screen stands from ${fill.last.toFixed(2)} s to the end at ${fill.end.toFixed(2)} s, and only the length the file states says so. captioned.mp4 is written at ${round(fill.fps, 3)} fps, each frame repeated until the next comes and the last until the end, so it is as long as the video.${lost}`;
  const why = [];
  if (fill.few) why.push(`the video has ${count(fill.few, "frame", "frames")} a second`);
  else if (fill.held) why.push(`the video holds some frames for up to ${fill.held.toFixed(2)} s, as a recording that writes a frame only when the picture changes does`);
  if (fill.start) why.push(`its picture starts at ${video.picture.start.toFixed(2)} s, after its sound`);
  if (fill.past) why.push(`its picture ends at ${video.picture.end.toFixed(2)} s while its sound runs on to ${video.duration.toFixed(2)} s`);
  const how = [...(fill.start ? ["its first frame shown from the start"] : []), "each frame repeated until the next comes", ...(fill.past ? ["the last until the sound ends"] : fill.still ? ["the last until the end"] : [])];
  return `The captions show on the video's own frames, and ${list(why)}, so ${count(fill.captions, "caption", "captions")} would have shown late or on no frame. captioned.mp4 is written at ${round(fill.fps, 3)} fps instead, ${list(how)}${unseen.length ? "." : ", so every caption shows at its time."}${lost}`;
}

// The numbers of the cues no frame of a video shows, from its frames'
// times: each frame shows the cue up at its time, a change drawn at its
// time to the `step`.
function onNoFrame(cues, times, step) {
  const first = (t) => {
    const at = Math.round(t / step) * step - 1e-7;
    let lo = 0;
    let hi = times.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (times[mid] >= at) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  };
  return times.length ? cues.filter((cue) => first(cue.end) <= first(cue.start)).map((cue) => cue.n) : [];
}

// The notes on the video's sound tracks that are on one side alone, or whose sides take
// each other away.
function sidesNotes({ one, every = [] }) {
  return (one ? one.tracks : []).filter(({ side }) => side).map(({ side, track }) => sideWords(side, every.length > 1 ? `sound track ${track}` : "the sound", "captioned.mp4 has it on both."));
}

// What a run says of the sound of the video given: which of several tracks
// captioned.mp4 has, whether as the run was asked or as a player plays them, how
// loud each of those played together is, which of them jumps hours on and is not
// heard to its end, and which hold nothing, which nobody is sent to.
function tracksNotes(v) {
  const { there = v.audio, every = there, played = there, asked, levels, one, late } = v;
  const all = every.length;
  const empty = every.filter((a) => !there.includes(a) && (!asked || asked.includes(a.track - 1))).map(({ track }) => track);
  const hollow = there.length && empty.length ? `Sound ${empty.length > 1 ? "tracks" : "track"} ${list(empty.map(String))} of the video ${empty.length > 1 ? "hold" : "holds"} nothing` : "";
  if (!there.length) return ["The video has no sound."];
  if (!played.length) return [`${hollow}, so captioned.mp4 has no sound. For another give its number, as --sound-tracks ${there[0].track}.`];
  const notes = hollow ? [`${hollow}.`] : [];
  if (all < 2) return notes;
  const which = tracksWords(played, levels);
  const several = played.length > 1;
  if (asked) notes.push(`captioned.mp4 has the video's sound ${several ? "tracks" : "track"} ${which}${several ? " as one" : ""}, as --sound-tracks says.`);
  else if (several) {
    const loud = played.filter((_, n) => levels[n] !== null);
    const silent = played.filter((track) => !loud.includes(track));
    const numbers = (some) => `track${some.length > 1 ? "s" : ""} ${list(some.map(({ track }) => String(track)))}`;
    const has = loud.length && silent.length ? `${numbers(loud)}${loud.length > 1 ? " as one" : ""}, as nothing is heard in ${numbers(silent)}` : "them as one";
    notes.push(`The video has ${all} sound tracks, and ${played.length < all ? `${played.length} of them` : played.length > 2 ? "they all" : "both"} play together: ${which}. captioned.mp4 has ${has}.${loud.length === 1 ? "" : ` For one alone give its number, as --sound-tracks ${(loud[1] || played[1]).track}.`}`);
  } else {
    const kept = v.audio.length;
    const other = there.find((a) => a !== played[0]);
    const pair = other && [played[0].track, other.track].sort((a, b) => a - b).join(",");
    notes.push(`The video has ${all} sound tracks, and captioned.mp4 ${kept > 1 ? `keeps ${kept < all ? `${kept} of them` : kept > 2 ? "them all" : "both"}, of which a player plays track` : "has the one a player plays,"} ${which}.${other ? ` For another give its number, as --sound-tracks ${other.track}, or --sound-tracks ${pair} for two as one.` : ""}`);
  }
  if (late) notes.push(`${lateWords(late.tracks, late.till, "the video")}.`);
  if (one && one.gain < -0.05) notes.push(`Together they would go over full scale, so ${one.tracks.length > 2 ? "all" : "both"} were turned down by ${(-one.gain).toFixed(1)} dB.`);
  return notes;
}

// What captioned.mp4 leaves out of the video given, as a note, or "".
function leftOut(v) {
  const { tags = [], covers = 0, videos = 0, subtitles = 0, data = 0, attachments = 0 } = v.left || {};
  const parts = [];
  // Each tag once, though MP4 keeps one for each language too (location
  // and location-eng); the ones people know first, then the rest by name.
  const names = [...new Set(tags.map((t) => t.replace(/-[a-z]{3}$/i, "")))];
  if (names.length) {
    const known = /^(?:title|location.*|com\.apple\.quicktime\.location.*|creation_time|com\.apple\.quicktime\.creationdate|date|artist|comment|description)$/i;
    const named = [...names.filter((t) => known.test(t)), ...names.filter((t) => !known.test(t))].map(shown);
    const shownTags = named.length > 4 ? [...named.slice(0, 3), `${named.length - 3} more`] : named;
    parts.push(`the file's own ${names.length === 1 ? "tag" : "tags"} (${list(shownTags)})`);
  }
  if (covers) parts.push(covers === 1 ? "its cover picture" : `its ${covers} cover pictures`);
  if (videos) parts.push(videos === 1 ? "its other video track" : `its ${videos} other video tracks`);
  if (subtitles) parts.push(subtitles === 1 ? "its subtitle track" : `its ${subtitles} subtitle tracks`);
  if (data) parts.push(data === 1 ? "its data track" : `its ${data} data tracks`);
  if (attachments) parts.push(attachments === 1 ? "the file attached to it" : `the ${attachments} files attached to it`);
  // One track can state one language alone, that of all of them (audioArgs()).
  const languages = v.one ? [...new Set(v.one.tracks.map(({ language }) => language))] : [];
  const said = languages.filter((language) => language && language !== "und");
  if (said.length && languages.length > 1) parts.push(`the ${said.length > 1 ? "languages" : "language"} (${list(said.map(shown))}) of the sound tracks that are one now`);
  if (!parts.length) return "";
  const kept = ["the picture", ...(v.audio.length ? [v.one ? "the sound" : v.audio.length === 1 ? "the sound with its language" : "each sound track with its language"] : []), ...(v.chapters ? ["the chapters"] : [])];
  return `captioned.mp4 keeps ${list(kept)}, and leaves out ${list(parts)}.`;
}

// What is said of the sound tracks this ffmpeg has no decoder for, beside others
// that captioned.mp4 has.
function unreadSound(v) {
  const tracks = (v.left && v.left.sounds) || [];
  if (!tracks.length) return [];
  const one = tracks.length === 1;
  const forms = [...new Set(tracks.map(({ form }) => form).filter(Boolean))];
  return [`Sound ${one ? "track" : "tracks"} ${list(tracks.map(({ track }) => track))} of the video${forms.length ? ` (${list(forms)})` : ""} ${one ? "is" : "are"} not in captioned.mp4, as this ffmpeg has no decoder for ${one ? "it" : "them"}.${forms.includes("apac") ? " An iPhone writes its spatial sound so, beside the same sound in stereo, which captioned.mp4 has." : ""}`];
}

// A description of the result, each of its sound tracks with how it was
// written: { codec, channels, rate, copied }, the codec it had, as from,
// where it was made AAC, and the numbers of the video's tracks it is, as
// tracks, where it is several as one or the run was told which.
function withSound(d, sound) {
  return { ...d, audio: d.audio.map((a, i) => {
    const { copied = true, from, tracks } = sound[i] || {};
    return { ...a, copied, ...(copied || !from ? {} : { from }), ...(tracks ? { tracks } : {}) };
  }) };
}

function describe(v, rate = null, frames = 0) {
  return {
    width: v.out ? v.out.width : v.width,
    height: v.out ? v.out.height : v.height,
    shape: shapeOf(v.width, v.height),
    fps: round(rate ? rate.fps : v.fps, 3),
    duration: round(v.duration, 3),
    frames: frames || v.frames,
    rotation: v.rotation,
    codec: v.codec,
    audio: v.audio.map((a) => ({ codec: a.codec, channels: a.channels, rate: a.rate })),
  };
}

// words.json: the words as read, in a shape easycaptionkit reads back, so
// a misheard word can be fixed there and the run made again from it. It
// carries the SHA-256 of its words, so the next run into the folder can
// tell they were fixed by hand since, and says so when they came from
// words fixed by hand. `from` is the format they first came in (`first`,
// firstFormat's), which a run that reads the file again keeps. A word
// without a time of its own says how it got one: spread over its line by
// length, or placed between its neighbors, as the file gave it none.
// Words of a demo's steps keep `end`, where this run ended the captions:
// the video's length, or the one steps.json gives without a video. That
// is `demo`, where a later subtitles run with no video ends them too.
function wordsJson(words, read, files, first, end) {
  const items = words.map((w) => ({ text: w.text, start: round(w.start), end: round(w.end), ...(w.seg >= 0 ? { seg: w.seg } : {}), ...(w.timed ? {} : w.placed ? { placed: true } : { spread: true }) }));
  const demo = read.video && Number.isFinite(end) ? end : 0;
  return {
    tool: TOOL,
    from: FORMATS[first] || read.about,
    hard: read.hard,
    ...(demo > 0 ? { demo: { duration: round(demo) } } : {}),
    // The other files the run wrote, so a folder whose captions.json went
    // is still known as the run's.
    files,
    ...(read.fixed ? { fixed: true } : {}),
    wordsSha256: wordsSha256(items),
    words: items,
  };
}

// The frame captions.ass is laid out for when no video is given: a phone
// when any place named is one of the vertical apps, a square for square
// posts alone, else 16:9.
function frameFor(places = []) {
  if (places.some((p) => ["tiktok", "reels", "shorts"].includes(p))) return { width: 1080, height: 1920 };
  if (places.length && places.every((p) => p === "square")) return { width: 1080, height: 1080 };
  return { width: 1920, height: 1080 };
}

// make_subtitles: the subtitle files from the words alone, no video
// changed. options: { video, wordsFrom, places, style, lines, maxChars, size,
// position, brand, fonts, font, highlight, box, out, log }
async function makeSubtitles(wordsFile, options) {
  const log = options.log || (() => {});
  notAddresses({ words: wordsFile, video: options.video, brand: options.brand, fonts: options.fonts });
  mustExist(wordsFile, "file");
  if (options.video) mustExist(options.video, "file");
  if (options.brand) mustExist(options.brand, "file or folder");
  if (options.fonts) mustExist(options.fonts, "file or folder");
  keepFiles({ video: options.video, words: wordsFile, brand: options.brand, fonts: options.fonts });
  const { wordsFrom } = options;
  const source = options.video ? { kind: "video", file: options.video } : { kind: "words", file: wordsFile, from: wordsFrom };
  const folder = outFolder(options, `easycaptionkit-subtitles-${slug(options.video || wordsFile)}`, source, wordsFile);
  const dir = folder.dir;
  const origin = originOf(dir, wordsFile);
  const way = writable(dir, { files: [wordsFile, options.video, options.brand, options.fonts] });
  const notes = recover(path.resolve(dir), dir, way);
  const view = guard(dir, { words: wordsFile, video: options.video, brand: options.brand, fonts: options.fonts }, { subtitles: true, options });
  // The video is read with ffprobe alone, which is asked its version first;
  // no ffmpeg is started, so nothing at ffmpeg's path stops the run.
  const bins = options.video ? await ffmpeg.readyProbe() : null;
  // Before the words, as its length says which words of a longer video it has.
  const video = options.video ? await ffmpeg.readVideo(options.video, bins) : null;
  if (video) notStill(video, options.video);
  const read = await asGiven(() => loadWords(wordsFile, { from: wordsFrom, ...(video ? { lasts: video.duration } : {}) }));
  const first = firstFormat(read, origin);
  const { style, size, notes: styleNotes } = drawnAs(options, read, first, origin);
  const look = await asGiven(() => lookOf({ ...options, style, ...scriptsOf(read.words) }));
  if (folder.note) notes.push(folder.note);
  notes.push(...read.notes, ...look.notes);
  if (video) notes.push(...video.notes);
  const { width, height } = video ? video.out : frameFor(options.places);
  const places = options.places && options.places.length ? options.places : defaultPlaces(width, height);
  const maxChars = options.maxChars || 42;
  notes.push(...styleNotes);
  const { place, lines } = cueLayout({ ...options, style, size, maxChars }, width, height, places);
  notes.push(...place.notes);
  // No caption runs past the video's end: the video's, or with no video
  // the one steps.json gives the demo's video, as words.json keeps it.
  const end = video ? video.duration : read.video ? read.video.duration : Infinity;
  const fitted = fitWords(read, end, video ? "" : shown(path.basename(wordsFile)));
  notes.push(...fitted.notes);
  const words = fitted.words;
  log(readLine(words, wordsFile, read, wordsFrom));
  const shape = { lines: style === "word" ? 1 : lines, hard: read.hard, duration: end };
  const cues = buildCues(words, { ...shape, maxChars });
  // Words said after the picture ends, while the sound runs on, are heard.
  if (video && video.soundPast && cues.some((cue) => cue.end > video.picture.end + 0.05)) notes.push(`The video's picture ends at ${video.picture.end.toFixed(2)} s, and its sound runs on to ${video.duration.toFixed(2)} s. The captions go on to the end of the sound, over the last frame, which players hold.`);
  log(`Cut ${words.length === 1 ? "it" : "them"} into ${count(cues.length, "caption", "captions")}`);
  // captions.ass sets its lines on the frame, at its letter size: when
  // fewer characters fit across than the subtitle files take, it has
  // captions of its own, cut to what fits.
  const fit = charsThatFit(place.glyphWidth, place.fontPx);
  const assChars = Math.min(maxChars, fit);
  const narrow = assChars < maxChars ? buildCues(words, { ...shape, maxChars: assChars }) : cues;
  const assCues = narrow.length === cues.length && narrow.every((cue, i) => cue.lines.join("\n") === cues[i].lines.join("\n")) ? cues : narrow;
  const assStates = makeStates(assCues, words, style);
  // The run begins before fontconfig is asked which fonts captions.ass
  // names, as it is asked through a file in the run's work folder (see
  // look's fcMatch).
  await heard();
  const run = begin(dir, way);
  try {
    // A font asked for by name is what this machine gives for it.
    const libassFont = look.from === "fonts.css" ? null : machineFont(look.family || "Arial", look.weight, { folder: run.work });
    const font = assFont(look, libassFont, { fallback: givenFor(look, run.work) });
    const assScales = estimatedScales(assCues, words, { style, place, font });
    const letters = assLetters(assCues, font);
    if (assCues !== cues) notes.push(`At ${place.fontPx} px, ${assChars} characters fit across the ${Math.round(place.textWidth)} px of safe space on the ${width}x${height} frame, so captions.ass cuts the words into ${count(assCues.length, "caption", "captions")} of up to ${assChars} characters a line; captions.srt and captions.vtt take ${maxChars}.`);
    const small = shrunkOf(assScales);
    if (small.count) notes.push(`${small.count} ${style === "word" ? (small.count === 1 ? "word" : "words") : small.count === 1 ? "caption" : "captions"} of captions.ass ${small.count === 1 ? "has" : "have"} a line longer than the safe space takes at ${place.fontPx} px, by an estimate of the letters' width, so captions.ass draws ${small.count === 1 ? "it" : "them"} smaller, ${small.count === 1 ? "at" : "the smallest at"} ${percentOf(small.smallest)}% of the size.`);
    notes.push(...specialNote(cues));
    await heard();
    writeFileIn(path.join(run.work, "captions.srt"), srt(cues));
    writeFileIn(path.join(run.work, "captions.vtt"), vtt(cues, { note: `${TOOL}, from ${path.basename(wordsFile)}` }));
    // With a video, captions.ass names its matrix and range, which players convert the colors with.
    writeFileIn(path.join(run.work, "captions.ass"), ass(assCues, words, { states: assStates, style, look: { ...look, tool: TOOL }, place, title: path.basename(options.video || wordsFile), scales: assScales, font, matrix: video ? ffmpeg.colorOf(video).header : "" }));
    const facts = {
      tool: TOOL,
      out: dir,
      subtitlesOnly: true,
      video: video ? { file: path.basename(options.video), from: fromFolder(run.dir, options.video), ...describe(video) } : null,
      frame: { width, height },
      source: wordsOrigin(wordsFile, run.dir, { read, first, words, origin, wordsFrom }),
      style,
      look,
      places: place.zones,
      layout: { ...place, zones: undefined, maxChars, lines, assMaxChars: assChars, assCues: assCues.length },
      libassFont,
      assFamily: font.family || look.family || "Arial",
      assFonts: fontsFolder(look, dir),
      assFallbacks: letters.fallbacks,
      assLetters: { total: letters.total, own: letters.own },
      // What the run to fix a word gives again.
      rerun: rerunOf(options, { video: options.video }),
      cues,
      wordList: words,
      reading: readingSpeed(cues),
      notes,
    };
    writeFileIn(path.join(run.work, "CAPTIONS.md"), subtitlesMarkdown(facts));
    const files = writtenFiles(run.work, ["captions.srt", "captions.vtt", "captions.ass", "CAPTIONS.md"]);
    writeFileIn(path.join(run.work, "words.json"), toJson(wordsJson(words, read, files, first, end), 2) + "\n");
    const json = captionsJson({ ...facts, files: { ...files, ...writtenFiles(run.work, ["words.json"]) } });
    writeFileIn(path.join(run.work, "captions.json"), toJson(json, 2) + "\n");
    await heard();
    finish(run, ["captions.srt", "captions.vtt", "captions.ass", "words.json", "captions.json", "CAPTIONS.md"], { stale: false, view });
    return { dir, captions: json, facts };
  } catch (err) {
    return fail(run, err);
  }
}

module.exports = { captionVideo, makeSubtitles, slug, notAddresses, writable, guard, recover, begin, finish, abandon, bare, frameFor, encodingLine, percentOf, missingNotes, boxesNotes, signalsOf, stopOnSignals, stopped, began, OUTPUTS, TOOL, shown, named };
