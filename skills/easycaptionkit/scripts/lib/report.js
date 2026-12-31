"use strict";

// CAPTIONS.md, for people and agents, and captions.json, for tools: what
// was made, the look, where the captions sit and why, how fast they read,
// and the license facts of the font burned into the picture.

const fs = require("node:fs");
const path = require("node:path");
const { variableFace, sameName } = require("./look");
const { onPath } = require("./ffmpeg");
const { facesAt } = require("./subtitles");
const { FORMATS, clockTime } = require("./words");
const { shown } = require("./text");
const { UNSHOWN, UNSEEN } = require("./unseen");
const version = require("./version");

const round = (value, places = 3) => Math.round(value * 10 ** places) / 10 ** places;
// A moment as m:ss.s, rounded to the tenth before the minutes are taken,
// so that 59.96 s is 1:00.0 and not 0:60.0.
const clock = (t) => {
  const tenths = Math.max(0, Math.round(t * 10));
  return `${Math.floor(tenths / 600)}:${((tenths % 600) / 10).toFixed(1).padStart(4, "0")}`;
};
const list = (items) => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// The captions letters are in, of [{ letter, cue }], as a note says them:
// "caption 3", "captions 1, 2 and 5", or the first six and how many more.
function captionsOf(items) {
  const cues = [...new Set(items.map((m) => m.cue))];
  return `${cues.length === 1 ? "caption" : "captions"} ${cues.length > 6 ? `${cues.slice(0, 6).join(", ")} and ${cues.length - 6} more` : list(cues.map(String))}`;
}

// The letters themselves, each once: all of them, or the first eight and
// how many more.
function lettersOf(items) {
  const letters = [...new Set(items.map((m) => m.letter))];
  return letters.length > 8 ? `${letters.slice(0, 8).join(" ")} and ${letters.length - 8} more` : letters.join(" ");
}

// The letters the video shows as boxes, [{ letter, cue }], as a sentence:
// Chrome found no font for them, or no font libass can use has them.
function boxesText(boxes, drawnWith) {
  const n = boxes.length;
  if (drawnWith === "libass") return `No font on this machine that libass can use has ${plural(n, "letter", "letters")} of ${captionsOf(boxes)} (${lettersOf(boxes)}), so the video shows ${n === 1 ? "a box for it" : "boxes for them"}.`;
  return `Chrome found no font on this machine for ${plural(n, "letter", "letters")} of ${captionsOf(boxes)} (${lettersOf(boxes)}), so it drew a box for ${n === 1 ? "it" : "each of them"}.`;
}

// What to do about letters no font here has: install one that has them,
// named where one font covers them all, as Noto Sans CJK covers Chinese,
// Japanese and Korean, or give a font kit whose font has them.
const CJK = /[\p{Script_Extensions=Han}\p{Script_Extensions=Hiragana}\p{Script_Extensions=Katakana}\p{Script_Extensions=Hangul}\p{Script_Extensions=Bopomofo}　-〿＀-￯]/u;
const PICTURE = /[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u;
function installText(items) {
  const letters = items.map((m) => m.letter);
  const them = letters.length === 1 ? "it" : "them";
  if (letters.every((c) => PICTURE.test(c))) return "Install a color emoji font, such as Noto Color Emoji (fonts-noto-color-emoji on Debian and Ubuntu), and run again.";
  const font = letters.every((c) => CJK.test(c)) ? "Noto Sans CJK (fonts-noto-cjk on Debian and Ubuntu)" : `a Noto font for ${letters.length === 1 ? "its" : "their"} script`;
  return `Install a font that has ${them}, such as ${font}, or give --fonts an easyfontkit folder whose font has ${them}, and run again.`;
}
// A name on one line of Markdown or of the terminal, its controls a space
// and the characters that do not show a ? (text.js shown).

// A name or a word from outside as CAPTIONS.md writes it in a heading, a
// sentence, a list item or a table (kit lessons 3.18): on one line, as
// shown() writes it, with a backslash before each character that would
// start Markdown of its own, a backslash, a backtick, the brackets of a
// link or an image, the angle brackets of HTML, a comment or an address,
// emphasis and strikethrough, a heading and a table's cell, an
// underscore but between two letters or digits, where it starts no
// emphasis, and where the text starts, a hyphen, a plus or the dot or
// bracket after a number, which would start a list. A < is written as &lt;
// and the & of an entity as &amp;: right after a web address GitHub takes a
// backslash for a part of the address, and the < then started HTML, such as
// a picture from another site, up to 0.2.2. A video named with
// <!-- hid the rest of CAPTIONS.md in any view that renders it, and a
// name or a word could add a link, an image, a heading or a cell of its
// own, as reframekit's md() and musicfit's FIT.md writer keep out. The
// kit's own words hold none of these, so its sentences read as they did.
const REFERENCES = { "<": "&lt;", "&": "&amp;" };
const md = (text) =>
  shown(text)
    .replace(/[\\`*[\]<>|#~]|&(?=[a-z][a-z0-9]*;)/gi, (c) => REFERENCES[c] || `\\${c}`)
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, "\\_")
    .replace(/^[-+]/, "\\$&")
    .replace(/^(\d+)([.)])/, "$1\\$2");

// An address as CAPTIONS.md writes it: in angle brackets as the browser
// writes it, so it is one link to that address and no more, or as md()
// writes text where it is no web address or would end the brackets. Between
// them a character reference, as the &copy; of ?a=1&copy;=2, is taken for its
// character, so its & stands as &amp;.
function mdAddress(raw) {
  try {
    const url = new URL(String(raw));
    if (/^https?:$/.test(url.protocol) && !/[\s<>\p{Cc}]/u.test(url.href)) return `<${url.href.replace(/&(?=(?:[a-z][a-z0-9]*|#x?[0-9a-f]+);)/gi, "&amp;")}>`;
  } catch {
    // Not an address.
  }
  return md(raw);
}

// JSON as stdout and the files get it: every character that acts on a
// terminal or hides in text, which JSON.stringify writes as it is past C0
// (DEL, the C1 controls, the line and paragraph separators, and the
// characters that do not show, kit lessons 3.18 lists them: the direction
// marks, embeddings, overrides and isolates, the zero width characters,
// the byte order mark, Unicode's tags and the other default ignorable
// characters, the interlinear annotation characters and the format
// controls of Egyptian hieroglyphs), written as a \u escape, as JSON's own
// rules allow, so the value reads back the same and a name in it sets no
// title and turns no text around, as voiceoverfit's lib/json.js writes it.
// A refusal of a value from the parameters is written so, a value of any
// character, as are a dry run's and a run's JSON, and captions.json and
// words.json.
const HIDES = new RegExp(String.raw`[\u{7f}-\u{9f}\u{2028}\u{2029}${UNSHOWN}]`, "gu");
const toJson = (value, space) => JSON.stringify(value, null, space).replace(HIDES, (c) => Array.from({ length: c.length }, (_, i) => `\\u${c.charCodeAt(i).toString(16).padStart(4, "0")}`).join(""));

// Text for a terminal: every character that acts on it, the controls but
// the line feeds between the kit's own lines and the line and paragraph
// separators, and every one no screen shows that nothing there needs
// (unseen.js) stands as ? in what the kit prints, so a name a value of the
// parameters or the command line gave turns no text around in a message, a
// dry run or a summary, where a name's controls became spaces and a U+202E
// reached the terminal as it was. The names in a line are shown first
// (shown), so their controls are spaces. A joiner a Persian name needs stays,
// where 0.2.2 printed it as a ?, and a Hangul filler and a variation selector
// that nothing needs, which it let by, do not.
const TERMINAL = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u{2028}\u{2029}]/gu;
const terminal = (text) => String(text).replace(TERMINAL, "?").replace(UNSEEN, "?");

// A value as a shell takes it: as it is when it holds only plain letters,
// else in single quotes, inside which sh, bash and zsh expand nothing, not
// even the ! of an interactive shell's history, with a quote in it written
// '\''. Control characters, the C1 ones too, are written out in $'...',
// which bash and zsh read, so the command stays on one line and shows as
// it is in a message: each as the bytes of its UTF-8, \x0a, \xc2\x9b,
// which give the name's own bytes in any locale, and a quote or a ! as
// \x27 and \x21 there.
// On Windows the command is run by cmd, by PowerShell (Codex and Cursor)
// or by Git Bash (Claude Code), as reframekit's quote() has it, and a
// value goes as it is only when it holds none of the signs any of them
// reads: a # starts a comment in PowerShell, a comma makes a list there,
// a backslash escapes the next letter in Git Bash. Otherwise it goes in
// double quotes, which all three take, unless one of them would still
// read something inside them: a $ or a backtick, which PowerShell and Git
// Bash expand there, as Git Bash ran the $(...) of a name 0.1.6 and the
// first 0.1.7 put in double quotes; a double quote, straight or curly,
// which ends such a string; a double or a last backslash, which Git Bash
// takes for an escape; and a %, which cmd expands around a variable's
// name there. Such a value goes in single quotes, which PowerShell and
// Git Bash take as they are, each single quote in it, straight or curly,
// doubled as PowerShell reads it. Git Bash reads a doubled quote
// otherwise, so a name that also holds one does not reach it whole, but
// nothing in it runs. cmd takes no single quotes: there such a name is
// typed in double quotes. Since 0.2.0 a run the kit gives carries every
// value in its parameters, and only the path of the script a run starts
// with, a skill's or a checkout's, is quoted so (see programOf).
const quote = (value, platform = process.platform) => {
  const text = String(value);
  if (platform === "win32") {
    if (/^[\w.:/-]+$/.test(text)) return text;
    if (/[$`"%\u201c\u201d\u201e]|\\\\|\\$/.test(text)) return `'${text.replace(/['\u2018\u2019\u201a\u201b]/g, "$&$&")}'`;
    return `"${text}"`;
  }
  if (/^[\w./:@%+=,-]+$/.test(text)) return text;
  const bytes = (c) => [...Buffer.from(c, "utf8")].map((b) => `\\x${b.toString(16).padStart(2, "0")}`).join("");
  if (/[\u0000-\u001f\u007f-\u009f]/.test(text)) return `$'${text.replace(/\\/g, "\\\\").replace(/['!\u0000-\u001f\u007f-\u009f]/g, bytes)}'`;
  return `'${text.replace(/'/g, "'\\''")}'`;
};

// A path as a shell takes it, quoted as above. A relative one that starts
// with a dash, as -take2/words.json, is written from ./ (.\ on Windows),
// so the program does not take it for an option.
const arg = (p, platform = process.platform) => {
  const text = String(p);
  return quote(text.startsWith("-") ? `${platform === "win32" ? ".\\" : "./"}${text}` : text, platform);
};

// A path as the disk has it, links followed, also for one that is not
// there yet: the real path of the nearest folder above it that is, and the
// rest as given. The system's own realpath gives each name in the letters
// the disk keeps it in, where a disk that ignores case, as macOS's and
// Windows' do, finds it in others too, and a Windows short name, as
// PROGRA~1, by its long one, so two names of one folder come out the same.
function realOf(p) {
  let at = path.resolve(String(p));
  const rest = [];
  for (;;) {
    try {
      return path.join(fs.realpathSync.native(at), ...rest);
    } catch {
      const up = path.dirname(at);
      if (up === at) return path.resolve(String(p));
      rest.unshift(path.basename(at));
      at = up;
    }
  }
}

// A path as a run the kit suggests gives it, and as CAPTIONS.md, the
// summary and a refusal that offers such a run name it: from the folder
// the run was started in, never by its whole path, which names every
// folder above that one: a hosted job runs in a folder of its own, and the
// run its kept CAPTIONS.md gave named that folder as the worker's disk has
// it. It starts with ./, or ../ where it leads out of that folder, so no
// name reads as an option, and the folder itself is .; a path on another
// drive, which no relative path leads to, stays whole.
// The system gives the run its start folder (process.cwd()) as the real
// one, but for the letters and short names Windows keeps as they were
// entered, and a caller can give whole paths through a link to it, as
// makersmcp gives a kit its files through its base folder as it names it,
// a link where its out folder is one. A route from the real folder by
// the path's own names would go up and back down through that link, which
// such a caller reads from its own name of the folder and misses. So a
// path that lies under the start folder by its own names is given by
// them, and any other by the highest folder on its way whose real place is
// the start folder or lies under it, the route to that place and then the
// path's own names below it, a route that never goes up; a path with no
// such folder on its way lies outside, and is given by the route to the
// real folder of its own folder, its name kept, as voiceoverfit 0.2.1
// gives the paths of its runs (its report.js fromStart).
function fromStart(file) {
  const full = path.resolve(String(file));
  const start = process.cwd();
  // The real place of each folder is held against the start folder's own,
  // in the letters and names realOf gives.
  const home = realOf(start);
  const up = (rel) => path.isAbsolute(rel) || rel === ".." || rel.startsWith(`..${path.sep}`);
  const dotted = (rel) => (!rel ? "." : up(rel) ? rel : `.${path.sep}${rel}`);
  const named = path.relative(start, full);
  if (!up(named)) return dotted(named);
  if (realOf(full) === home) return ".";
  let under = null;
  for (let at = path.dirname(full); ; at = path.dirname(at)) {
    const rel = path.relative(home, realOf(at));
    if (!up(rel)) under = path.join(rel, path.relative(at, full));
    if (path.dirname(at) === at) break;
  }
  if (under !== null) return dotted(under);
  const rel = path.relative(home, path.join(realOf(path.dirname(full)), path.basename(full)));
  return path.isAbsolute(rel) ? full : dotted(rel);
}

// A folder as a message or a note names it from the folder the run was
// started in: "this folder" for that folder itself, else its path from
// there (see fromStart).
const namedFromStart = (dir) => (fromStart(dir) === "." ? "this folder" : shown(fromStart(dir)));

// Text as a Markdown code span: fenced by one backtick more than the
// longest run of them in it, so a ` in a path does not end it, and copied
// whole, nothing of the sentence around it comes with it.
const code = (text) => {
  const longest = Math.max(0, ...(String(text).match(/`+/g) || []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  const pad = /^`|`$/.test(text) ? " " : "";
  return `${fence}${pad}${text}${pad}${fence}`;
};

// npx with this version, so a command runs the version that wrote the
// words.json it reads, wherever it is made: npx goes on running a copy it
// fetched before unless a version is named, and @latest can be a later
// one.
const NPX = `npx easycaptionkit@${version}`;

// The program a printed command starts with, as a person can start it on
// their own machine, so the command runs as given in the shell it was
// started from: the command npm install -g puts on PATH by its name; a
// project's own copy that npx or an npm script runs now with npx, which
// runs that copy; any other copy under a node_modules folder, npx's own
// among them and the ones makersmcp and the hosted MakersMCP's API start
// by their whole paths, which no other machine has, with npx and this
// version (NPX); and a skill folder or a checkout with node and its
// script, as the skill runs it, the script given from the folder the run
// was started in, as the command's other paths are (see fromStart). npm
// and npx start a project's copy through its node_modules/.bin, which
// they put first on the PATH of what they run, for that run alone, so a
// name found there is not on the shell's PATH; makersmcp starts its copy
// by the script's path, and passes npm's variables on to it where npx
// started makersmcp. On Windows npm starts a copy, a global one too,
// through a shim, a .cmd file or a shell script, that gives node the
// script's path, so such a copy is given with npx and this version as
// well. `script` is the file node runs.
function programOf(script = process.argv[1] || "", { pathTo = onPath, env = process.env } = {}) {
  if (!script) return NPX;
  const real = (file) => {
    try {
      return fs.realpathSync.native(file);
    } catch {
      return path.resolve(file);
    }
  };
  const parts = (file) => String(file).split(/[\\/]/);
  const within = (name) => [script, real(script)].some((file) => parts(file).includes(name));
  if (within("_npx")) return NPX;
  const npmBin = (dir) => {
    const p = parts(dir).filter(Boolean);
    return p[p.length - 1] === ".bin" && p[p.length - 2] === "node_modules";
  };
  const named = pathTo("easycaptionkit", { skip: npmBin });
  if (named && !npmBin(path.dirname(named)) && real(named) === real(script)) return "easycaptionkit";
  if ((env.npm_command || env.npm_lifecycle_event) && npmBin(path.dirname(script))) return "npx easycaptionkit";
  if (within("node_modules")) return NPX;
  return `node ${arg(fromStart(script))}`;
}

// The runs a report or a refusal gives are their parameters, the JSON
// object `easycaptionkit --params-once <file>` reads, written on one line
// in a code span, with the paths of the files the kit found given from the
// folder the run was started in (see fromStart). Every character JSON
// leaves as it is that would end the span or act on what shows it, a
// backtick, a control character, a line or paragraph separator and one
// no screen shows (unseen.js), is written as its \u escape,
// which JSON reads as that character, so a path keeps whatever its name
// holds and no name an input gave stands in a command line: the commands
// 0.1.7 gave named each file in quotes, which cmd does not take, so a
// video named a$&calc&.mp4 would have started calc there (kit lessons
// 3.19), and an assistant typed them into its shell. voiceoverfit's
// report.js writes its runs so.
const ESCAPED = new RegExp(String.raw`[\x60\p{Cc}\u{2028}\u{2029}${UNSHOWN}]`, "gu");
const paramsJson = (object) => JSON.stringify(object).replace(ESCAPED, (ch) => [...Array(ch.length).keys()].map((k) => `\\u${ch.charCodeAt(k).toString(16).padStart(4, "0")}`).join(""));
const paramsCode = (object) => `\`${paramsJson(object)}\``;

// How a reader makes such a run: the program as the run was started (see
// programOf) with --params-once and the file the reader writes, a command
// that names no input.
const runWith = (program) => code(`${program || NPX} --params-once <that file>`);
// Said once where CAPTIONS.md gives a run, and in a refusal that gives one.
const runsLine = (program) => `Each run given here is written as its parameters, a JSON object: write it to a new file and run ${runWith(program)} from the folder this run was started in, which reads that file and removes it once it takes the parameters, before any other work. The paths in it are given from that folder.`;
const makeWith = (program) => `write it to a new file and run ${runWith(program)} from the folder this run was started in, as its paths are given from there`;

// launch-film's check of the captioned video, as launch-film 0.6.5 takes
// it: its parameters, which a reader writes to a new file, and npx with
// that version, so the run is the one this release was made for (kit
// lessons 9.2). The version is said here alone; SKILL.md and the README
// give the same and no other, as a test holds.
const LAUNCH_FILM = "launch-film@0.6.5";
const checkLine = (film) => `launch-film's check measures the result, its size, frame rate, length, black and still stretches, loudness and peaks: write ${paramsCode({ command: "check", film: fromStart(film) })} to a new file and run ${code(`npx -y ${LAUNCH_FILM} --params-once <that file>`)} from the folder this run was started in.`;

// The options of a run as its parameters, with `more` in their place: the
// run's own (`o`, as the command line or the parameters gave them, with
// the files they named), every path given from the folder the run was
// started in (see fromStart), the places as text with commas, and each
// other option only where it is not its default. `o`: { video, words,
// places, style, lines, maxChars, size, position, box, libass, brand,
// fonts, font, highlight, soundTracks }.
function optionsParams(o, { subtitles = false } = {}) {
  const p = {};
  if (o.places && o.places.length) p.for = o.places.join(",");
  if (o.style && o.style !== "karaoke") p.style = o.style;
  if (o.lines !== undefined && o.lines !== 2) p.lines = o.lines;
  if (o.maxChars !== undefined && !(subtitles && o.maxChars === 42)) p["max-chars"] = o.maxChars;
  if (o.size !== undefined && (o.sizeGiven || o.size !== (o.style === "word" ? 9.5 : 6.5))) p.size = o.size;
  if (o.position && o.position !== "bottom") p.position = o.position;
  if (o.box) p.box = true;
  if (!subtitles && o.libass) p.libass = true;
  if (!subtitles && o.soundTracks) p["sound-tracks"] = o.soundTracks.map((n) => n + 1).join(",");
  if (o.brand) p.brand = fromStart(o.brand);
  if (o.fonts) p.fonts = fromStart(o.fonts);
  if (o.font) p.font = o.font;
  if (o.highlight) p.highlight = o.highlight;
  return p;
}

// The subtitles run that makes the files again from the words of `words`
// into `out`, with the run's video and options.
function subtitlesParams(options, words, out) {
  const o = options || {};
  return { command: "subtitles", words: fromStart(words), ...(o.video ? { video: fromStart(o.video) } : {}), ...optionsParams(o, { subtitles: true }), out: fromStart(out) };
}

// The captioning run that makes the video again with the words of `words`
// into `out`, with the run's video and options and `more` over them, as a
// font in the place of the run's. The words are on the video's own clock, as
// those of its words.json are, unless `more` has the run's wordsFrom.
function captionParams(options, words, out, more = {}) {
  const o = { ...(options || {}), ...more };
  return { ...(o.video ? { video: fromStart(o.video) } : {}), ...(words ? { words: fromStart(words) } : {}), ...(more.wordsFrom ? { "words-from": more.wordsFrom } : {}), ...optionsParams(o), out: fromStart(out) };
}

// The font captions.ass names, for the subtitles report: { name, more },
// the name as the sentence gives it and what follows it. libass and the
// players that read ASS size a font by its own heights, so a font asked
// for by name is sized for the one this machine gives for it.
function assFontText(f) {
  const look = f.look;
  const m = f.libassFont || null;
  if (!look.family) return { name: "Arial, as captions.ass asks for it by name", more: "" };
  if (look.from === "fonts.css") return { name: `${md(look.family)} from fonts.css`, more: [f.assFamily && !sameName(f.assFamily, look.family) ? `captions.ass names it ${md(f.assFamily)}, the family name in its file, which players find a font by.` : "", thinner(f, "", md)].filter(Boolean).join(" ") };
  if (m && sameName(m.family, look.family)) return { name: `${md(look.family)}, as installed on this machine`, more: "" };
  if (m) return { name: md(look.family), more: `${md(look.family)} was asked for by name, and this machine does not have it: captions.ass is sized for ${md(m.family)}${m.style ? ` ${md(m.style)}` : ""}, which fontconfig gives for that name, so a player with another font for it draws the captions larger or smaller.` };
  return { name: md(look.family), more: `${md(look.family)} was asked for by name, and captions.ass is sized for Arial's heights: nothing here says what this machine gives for that name.` };
}

// Where a font of fonts.css is, which is on no machine's list of fonts,
// for the captions.ass row of a table: its folder, from the folder of
// captions.ass, and the ass filter that is given that folder as its
// fontsdir, run there. Whether the filter draws the font from that folder
// depends on the ffmpeg that runs it, as one whose FreeType reads no WOFF2
// opens none of the WOFF2 files easyfontkit saves (the README's Limits),
// so the row says nothing of it. libass passes over a file whose name
// starts with a dot in a folder, and ffmpeg reads more than a path out of a
// folder with one of \ : , ; ' [ ] in it, as the colon of another drive on
// Windows, so there the row gives the folder alone. A player needs the font
// installed.
function fontsWhere(f) {
  if (!f.assFonts) return "";
  const cell = (text) => code(shown(text)).replace(/\|/g, "\\|");
  // The filter names the folder by a tag alone, and the folder is named in
  // words beside it, so no folder's name stands in an ffmpeg command one
  // copies, where 0.1.7 put a folder of plain letters into the filter.
  const filter = "ass=captions.ass:fontsdir=<that folder>:shaping=complex";
  // A \ is an escape in a filter, and Windows takes a / as well.
  const folder = process.platform === "win32" ? f.assFonts.replace(/\\/g, "/") : f.assFonts;
  const alone = /[\\:,;'[\]]/.test(folder) || facesAt(f.look).some((x) => path.basename(x.file).startsWith("."));
  // Where Chrome drew the captions, libass's letters are thinner than its,
  // and a subtitles run says so where it says what captions.ass draws.
  const thin = !f.subtitlesOnly && f.drawnWith !== "libass" ? thinner(f, "in captioned.mp4", cell) : "";
  return `; its font is a file of fonts.css in ${cell(folder)} from this folder${alone ? "" : `, the folder ffmpeg's ass filter takes as its fontsdir, as ${cell(filter)} run in this folder does`}, and a player needs the font installed${thin ? `. ${thin.replace(/\.$/, "")}` : ""}`;
}

// That libass draws a variable font file of fonts.css at its default
// weight, as captions.ass is drawn, and what the letters come out thinner
// than, if anything; "" for a font of fixed weights, or where libass draws
// no letter with it. `name` writes the file's name.
function thinner(f, than = "", name = (text) => text) {
  const face = f.look.from === "fonts.css" && setsAny(f) ? variableFace(f.look) : null;
  if (!face) return "";
  return `libass draws ${name(face.name || path.basename(face.file))}, a file of the weights ${face.weight[0]} to ${face.weight[1]}, at its default weight, not at ${f.look.weight}, so the letters come out thinner${than ? ` than ${than}` : ""}.`;
}

// How captioned.mp4's sound was written, from its tracks, each { copied,
// from }: "sound copied as it was", "sound made AAC", and for several
// tracks which were made AAC, by number and the codec they had. Of several of
// the video's as one, first among them, which ones it is, { tracks }.
function soundText(tracks = []) {
  if (!tracks.length) return "no sound";
  const [one, ...others] = tracks;
  if (one.tracks && one.tracks.length > 1) return `sound tracks ${list(one.tracks.map(String))} as one, made AAC${others.length ? `, with ${others.length > 1 ? `${others.length} others` : "another"} beside it, switched off` : ""}`;
  const made = tracks.map((t, i) => ({ ...t, n: i + 1 })).filter((t) => !t.copied);
  if (tracks.length === 1) return made.length ? "sound made AAC" : "sound copied as it was";
  if (!made.length) return `${tracks.length} sound tracks, copied as they were`;
  if (made.length === tracks.length) return `${tracks.length} sound tracks, made AAC`;
  return `sound copied as it was, ${made.length === 1 ? "track" : "tracks"} ${list(made.map((t) => `${t.n} (${t.from})`))} made AAC`;
}

// The places as the subject of a sentence, with its verb.
const placesLeave = (places) => (places.length === 1 ? `${places[0].name} leaves` : `${list(places.map((z) => z.name))} leave`);

const STYLE_WORDS = {
  karaoke: "the karaoke style (each caption whole, the spoken word lit)",
  line: "the line style (each caption whole)",
  word: "the word style (one word at a time)",
};

function marginsText(zone) {
  const r = zone.reference;
  const m = r.margins;
  const column = r.column ? `, buttons ${r.column.width} px wide from ${r.column.from} px down` : "";
  return `top ${m.top}, bottom ${m.bottom}, left ${m.left}, right ${m.right} px of a ${r.width}x${r.height} ${zone.screen ? "screen" : "frame"}${column}`;
}

// What fontconfig gives for a name libass asks for, as a sentence, or
// that libass does not say.
const givenFor = (m) => (m ? `fontconfig, which libass looks fonts up through on Linux, gives ${md(m.family)}${m.style ? ` ${md(m.style)}` : ""} for that name.` : "libass draws with what this machine gives for that name and does not say which font that is.");

// What captions.ass sets in other fonts than its own: the letters its font
// lacks, each in the font fontconfig gives for it, sized to the same em.
function fallbackLine(f) {
  const fb = f.assFallbacks || [];
  if (!fb.length) return "";
  const n = fb.reduce((a, b) => a + b.letters, 0);
  const where = `in ${list(fb.map((x) => md(x.family)))}, which fontconfig gives for ${n === 1 ? "it" : "them"}, at the size that makes ${n === 1 ? "it a" : "them"} ${f.layout.fontPx} px ${n === 1 ? "letter" : "letters"} too.`;
  if (setsNone(f)) return `The font has none of the ${plural(n, "letter", "letters")}: captions.ass sets ${n === 1 ? "it" : "them"} ${where}`;
  // Where the video shows boxes too, the font lacks more letters than these.
  return `captions.ass sets ${boxedIn(f) ? "" : "the "}${plural(n, "letter", "letters")} the font lacks ${where}`;
}

// Whether the font captions.ass names sets any letter of the captions,
// and whether it sets none and other fonts set them all, with no letter
// libass showed as a box.
const setsAny = (f) => !f.assLetters || f.assLetters.own > 0;
const setsNone = (f) => !setsAny(f) && (f.assFallbacks || []).length > 0 && !boxedIn(f);

// Whether the video shows letters as boxes.
const boxedIn = (f) => (f.boxes || []).length > 0;

// The font the captions were drawn with: none named, the first of the
// common sans fonts this machine has, which Chrome found for Latin
// letters, and the fonts that drew the letters it lacks. The letters the
// video shows as boxes, which no font drew, are said after the font, and
// the letters counted after them are the others.
function fontLines(f) {
  const lines = [];
  const look = f.look;
  const drawn = (f.fontsDrawn || []).filter((x) => x.glyphs > 0);
  const total = drawn.reduce((a, b) => a + b.glyphs, 0);
  const libass = f.drawnWith === "libass";
  const m = libass ? f.libassFont || null : null;
  const fill = (fonts) => list(fonts.map((x) => (fonts.length > 1 ? `${md(x.family)} (${x.glyphs})` : md(x.family))));
  const filled = libass && fallbackLine(f) ? [`  ${fallbackLine(f)}`] : [];
  const boxed = boxedIn(f) ? [`  ${md(boxesText(f.boxes, f.drawnWith))}`] : [];
  const other = boxed.length ? "other " : "";
  const ofAll = boxed.length ? `of the other ${total}` : `of ${total}`;
  // The letters the fonts drew as a sentence names them, where one is left
  // beside the boxes, or is all there is: "the other letter", which "it"
  // stands for, and never "the other 1 letters".
  const one = total === 1;
  const it = one ? "it" : "them";
  const letters = `the ${other}${one ? "letter" : "letters"}`;
  const counted = one ? letters : `the ${other}${total} letters`;
  const lacksThem = (fonts) => `It ${one ? "does not have" : "has none of"} ${counted}, so Chrome drew ${it} with ${fill(fonts)}.`;
  if (!look.family) {
    if (libass) {
      lines.push(`- Font: Arial ${look.weight}, as captions.ass asks for it by name. ${m && sameName(m.family, "Arial") ? "This machine has it." : givenFor(m)}`, ...boxed, ...filled);
      return lines;
    }
    // Chrome did not say which font is the first of the list: the fonts
    // that drew, and none named as that one.
    const first = f.fontFirst || "";
    if (!first) {
      lines.push(`- Font: a common sans ${look.weight}, the first of the common sans fonts easycaptionkit asks for that this machine has.`, ...boxed);
      if (drawn.length) lines.push(`  Chrome drew ${counted} with ${fill(drawn)}.`);
      return lines;
    }
    lines.push(`- Font: ${md(first)} ${look.weight}, the first of the common sans fonts easycaptionkit asks for that this machine has.`, ...boxed);
    const own = drawn.find((x) => x.family === first);
    const others = drawn.filter((x) => x.family !== first);
    if (others.length) {
      const rest = total - (own ? own.glyphs : 0);
      lines.push(own ? `  Chrome drew ${own.glyphs} ${ofAll} letters with it, and the ${rest} it lacks with ${fill(others)}.` : `  ${lacksThem(others)}`);
    }
    lines.push(...lighterLines(look, others));
    return lines;
  }
  const files = `fonts.css (${look.faces.map((x) => md(x.name || x.file.split(/[\\/]/).slice(-2).join("/"))).join(", ")})`;
  if (look.from === "machine") {
    if (libass) {
      if (m && sameName(m.family, look.family)) lines.push(`- Font: ${md(look.family)} ${look.weight}, as installed on this machine.`);
      else if (m) lines.push(`- Font: ${md(look.family)} ${look.weight} was asked for by name, and this machine does not have it: ${givenFor(m)} Give easyfontkit's folder with --fonts to burn the real font.`);
      else lines.push(`- Font: ${md(look.family)} ${look.weight}, asked for by name. ${givenFor(m)}`);
      lines.push(...boxed, ...filled);
      return lines;
    }
    // Not on this machine: Chrome drew the letters with other fonts, or
    // drew every letter as a box, and its first font is another.
    const absent = !machineHas(f) && (drawn.length ? !drawn.some((x) => drewWith(x, look)) : boxed.length > 0);
    if (absent) {
      if (boxed.length) lines.push(`- Font: ${md(look.family)} ${look.weight} was asked for by name, and this machine does not have it. Give easyfontkit's folder with --fonts to burn the real font.`, ...boxed, ...(drawn.length ? [`  Chrome drew ${letters} with ${fill(drawn)}.`] : []));
      else lines.push(`- Font: ${md(look.family)} ${look.weight} was asked for by name, and this machine does not have it, so Chrome drew ${letters} with ${fill(drawn)}. Give easyfontkit's folder with --fonts to burn the real font.`);
      return lines;
    }
    if (drawn.length && !drawn.some((x) => drewWith(x, look))) {
      if (boxed.length) lines.push(`- Font: ${md(look.family)} ${look.weight}, as installed on this machine.`, ...boxed, `  ${lacksThem(drawn)}`, ...lighterLines(look, drawn));
      else lines.push(`- Font: ${md(look.family)} ${look.weight}, as installed on this machine. ${lacksThem(drawn)}`, ...lighterLines(look, drawn));
      return lines;
    }
    lines.push(`- Font: ${md(look.family)} ${look.weight}, as installed on this machine.`);
  } else if (libass && variableFace(look) && setsAny(f)) {
    const face = variableFace(look);
    lines.push(`- Font: ${md(look.family)}, from ${files}. That file holds the weights ${face.weight[0]} to ${face.weight[1]}, and libass draws such a file at its default weight, not at ${look.weight}, so the letters are thinner than Chrome draws them.`);
  } else lines.push(`- Font: ${md(look.family)} ${look.weight}, from ${files}.`);
  if (f.assFamily && !sameName(f.assFamily, look.family)) lines.push(`  captions.ass names it ${md(f.assFamily)}, the family name in its file, which libass and the players that read ASS find a font by.`);
  if (libass) lines.push("  libass drew the letters and does not say which font drew each.", ...boxed, ...filled);
  else lines.push(...boxed);
  if (!drawn.length) return lines;
  // A font file of fonts.css is the only web font on the page, and Chrome
  // names it by the family in the file, which fonts.css can call
  // otherwise.
  const own = drawn.filter((x) => drewWith(x, look));
  const others = drawn.filter((x) => !drewWith(x, look));
  if (!own.length) lines.push(`  Chrome ${!boxed.length ? "drew no letter" : one ? "did not draw the other letter" : "drew none of the other letters"} with the file of ${md(look.family)}: ${md(drawn[0].family)} drew ${it}.`);
  else if (!others.length) lines.push(boxed.length ? `  Chrome drew ${one ? "the other letter" : "all the other letters"} with it.` : "  Chrome drew every letter with it.");
  else {
    const mine = own.reduce((a, b) => a + b.glyphs, 0);
    lines.push(`  Chrome drew ${mine} ${ofAll} letters with it, and the ${total - mine} it lacks with ${fill(others)}.`);
  }
  lines.push(...lighterLines(look, others));
  return lines;
}

// A face lighter than the weight asked for, by its PostScript name, as a
// system's fallback gives a regular one: Noto Sans CJK JP's
// NotoSansCJKjp-Regular for letters asked for at 700.
const LIGHTER = /-(?:Thin|ExtraLight|UltraLight|Light|DemiLight|SemiLight|Book|Regular|Normal|Roman|Medium|W[0-5])$/i;

// The lines that say a font that filled in drew from a face lighter than
// the weight asked for: a family of the list, which Chrome matches with
// that weight, has no bolder face here; a font of the system's fallback,
// for letters no font of the list has, can come in its regular face though
// its bold is there.
function lighterLines(look, drawn) {
  if (look.weight < 600) return [];
  const listed = (x) => (look.listed || []).some((name) => sameName(name, x.family));
  return drawn
    .filter((x) => !x.custom && LIGHTER.test(x.postScriptName || ""))
    .map((x) => `  ${md(x.family)} drew its ${plural(x.glyphs, "letter", "letters")} from ${md(x.postScriptName)}, a face lighter than the ${look.weight} asked for, ${listed(x) ? "since Chrome found no bolder face of it on this machine" : "the face the system's fallback gave Chrome for letters no font of the list has"}, so they are thinner than the others.`);
}

// The fonts that drew every letter of the captions where the font asked
// for, by name or from fonts.css, drew none of them, as a Latin font draws
// no Japanese: the fonts Chrome drew them with, or with libass the fonts
// captions.ass sets them in. Letters that show as boxes, which no font
// drew, do not count. Their names, or [] when the font drew any letter, no
// font was asked for, or nothing says.
function drewNone(f) {
  if (f.drawnWith === "libass") return f.look.family && !setsAny(f) && (f.assFallbacks || []).length ? f.assFallbacks.map((x) => x.family) : [];
  const drawn = (f.fontsDrawn || []).filter((x) => x.glyphs > 0);
  if (!f.look.family || !drawn.length || drawn.some((x) => drewWith(x, f.look))) return [];
  return drawn.map((x) => x.family);
}

// Whether this machine has the font asked for by name, as far as Chrome
// says: it is the first of the list Chrome draws plain Latin letters with.
const machineHas = (f) => Boolean(f.fontFirst) && sameName(f.fontFirst, f.look.family);

// Whether a font Chrome drew with is the one asked for.
const drewWith = (x, look) => (look.from === "fonts.css" && x.custom) || x.family.toLowerCase() === look.family.toLowerCase();

// The spoken word as it was drawn: Chrome puts a color too dark for
// letters on a patch, libass in a thick border.
function highlightLine(look, style, drawnWith) {
  if (style === "line") return [];
  const ink = look.highlightInk === "#ffffff" ? "white" : "black";
  const dark = `since ${look.highlight} is too dark to read as letters on the outline`;
  const how = look.highlightMode !== "patch" ? `in ${look.highlight}` : drawnWith === "libass" ? `in ${ink} with a thick border of ${look.highlight}, ${dark}` : `on a patch of ${look.highlight}, in ${ink}, ${dark}`;
  const from = look.highlightFrom === "given" ? "the color given" : look.highlightFrom === "default" ? "the default" : look.highlightFrom;
  return [`- The spoken word: ${how} (${from}).`];
}

const STATUS = { open: "an open license", commercial: "a commercial license", unknown: "a license easyfontkit could not tell" };

// What the license section says of fonts that came with this machine.
const systemFonts = (names) => `${list(names.map(md))}, which came with this machine. easycaptionkit has no license facts for ${names.length === 1 ? "it" : "them"}; a system's fonts are licensed with the system.`;

function licenseSection(f) {
  const look = f.look;
  const lines = ["## Font license", ""];
  const l = look.license;
  const status = l ? (Object.hasOwn(STATUS, l.status) ? STATUS[l.status] : md(l.status)) : "";
  const read = l ? `easyfontkit read ${md(l.family)} as under ${status}${l.name ? `: ${md(l.name)}` : ""}${l.url ? ` (${mdAddress(l.url)})` : ""}` : "";
  const libass = f.drawnWith === "libass";
  // A font that drew none of the letters is in no copy of the video: the
  // ones that drew them are, whatever its license.
  const instead = drewNone(f);
  if (instead.length) {
    const which = boxedIn(f) ? "all but the boxes" : "them all";
    const drew = libass ? `captions.ass sets ${which} in` : `Chrome drew ${which} with`;
    // A font asked for by name that this machine has, or one from fonts.css, lacks the letters.
    const lacks = look.from === "fonts.css" || (libass ? f.libassFont && sameName(f.libassFont.family, look.family) : machineHas(f));
    const lead = read ? `${read}, but no letter of it is in the video` : `No letter of ${md(look.family)} is in the video`;
    lines.push(`${lead}, since ${lacks ? "it has none of these letters" : "this machine does not have it"}: ${drew} ${systemFonts(instead)}`);
    return lines;
  }
  if (!l) {
    // libass says nothing of what it drew with; fontconfig can say what
    // it gives for the name, and for the letters the font lacks.
    const m = libass ? f.libassFont || null : null;
    const filled = libass ? (f.assFallbacks || []).map((x) => x.family) : [];
    const byName = libass && look.from === "machine" && !(m && sameName(m.family, look.family));
    if (look.from === "fonts.css") lines.push(`fonts.json was not next to fonts.css, so there are no license facts for ${md(look.family)} here.`);
    else if (byName && m) lines.push(`The captions ask for ${md(look.family)} by name, and this machine does not have it: fontconfig gives ${md(m.family)}, which came with this machine. easycaptionkit has no license facts for it; a system's fonts are licensed with the system.`);
    else if (byName) lines.push(`The captions ask for ${md(look.family)} by name, and libass draws whatever this machine gives for that name. easycaptionkit has no license facts for it; a system's fonts are licensed with the system, and easyfontkit reads a site's from its own font files.`);
    else if (look.from === "machine") lines.push(`${md(look.family)} came from this machine by its name. easycaptionkit has no license facts for it; easyfontkit reads them from the site's own font files.`);
    // No font asked for: the one fontconfig gives for Arial, where it sets
    // any letter, and those it gives for the letters that one lacks.
    else if (m || filled.length) lines.push(`The captions use ${systemFonts([...new Set([...(m && setsAny(f) ? [m.family] : []), ...filled])])}`);
    else lines.push("The captions use a font that came with this machine. easycaptionkit has no license facts for it; a system's fonts are licensed with the system.");
    return lines;
  }
  lines.push(`${read}.`);
  if (l.copyright) lines.push("", `- Copyright: ${md(l.copyright)}`);
  if (l.maker) lines.push(`- Maker: ${md(l.maker)}`);
  if (l.basis) lines.push(`- How it was read: ${md(l.basis)}`);
  if (l.from) lines.push(`- The file came from ${md(l.from)}`);
  if (l.status !== "open") {
    lines.push("", `Captions burned into a video carry the font's letters into every copy of it, and whether that use is allowed is up to ${md(l.family)}'s license and the license the site holds, not easycaptionkit.`);
    if (l.free) lines.push(`easyfontkit found ${md(l.free.family)} (${md(l.free.from)}, ${md(l.free.license)}) as the closest free font. To burn it instead, install it on this machine and make the video again with it as the font: ${paramsCode(captionParams(f.rerun, (f.rerun || {}).words, f.out || ".", { font: l.free.family, wordsFrom: (f.rerun || {}).wordsFrom }))}.`);
  }
  return lines;
}

// Whether the words are a demo's steps, from steps.json or from a
// words.json made of them, which names steps.json as the format its words
// first came in or where they first came from. They were written, not
// heard: no speech-to-text gives them times, a word of one is changed, not
// misheard, and each step's words show while the step plays.
const fromSteps = (w) => [w.format, w.firstFormat, w.origin && w.origin.format].includes("steps");

function readingSection(f) {
  const r = f.reading;
  const lines = ["## Reading speed", ""];
  lines.push(`Median ${r.median} characters a second, the fastest caption ${r.fastest}. People read about ${r.comfort} comfortably; past ${r.limit} many cannot finish a caption before it goes.`);
  if (!r.fast.length) lines.push("", `No caption goes faster than ${r.limit} characters a second.`);
  else {
    lines.push("", `${plural(r.fast.length, "caption goes", "captions go")} faster than ${r.limit}:`, "");
    for (const c of r.fast.slice(0, 8)) lines.push(`- ${c.n} at ${clock(c.start)}, ${c.cps} a second: "${md(c.text)}"`);
    if (r.fast.length > 8) lines.push(`- and ${r.fast.length - 8} more, listed in captions.json`);
    // A demo has no speaker: its steps give the times. readSteps in
    // words.js spreads a step's words until the next step with words
    // starts, over ten seconds at most, and time in cues.js keeps the
    // step's last caption up after them when nothing comes sooner, 0.4 to
    // 1.2 s by its length, or on to the next caption when that starts
    // within 0.3 s more. So a wait after a step gives its words more time
    // only up to those ten seconds and that moment.
    const slower = fromSteps(f.source) ? "The times follow the demo's steps: a step's words are spread over the time until the next step with words starts, ten seconds at most, and its last caption stays a moment after them when nothing comes sooner. Fewer words in a step's note make them easier to read, and so does a wait after that step, up to those ten seconds and that moment, when the demo is recorded again." : "The times follow the speaker. Fewer words or a slower take make them easier to read.";
    lines.push("", slower);
  }
  return lines;
}

function wordsSection(f) {
  const w = f.source;
  const lines = ["## The words", ""];
  // Such words are drawn in the line style, which lights none (caption.js
  // drawnAs()): there the estimate moves only the cut of a line too long for
  // one caption.
  const off = f.style === "line" ? "no word is lit, and where a line too long for one caption is cut, the cut can come early or late" : "a lit word can come early or late";
  const steps = fromSteps(w);
  // Words with times of their own but for a few the file gives none, as
  // WhisperX gives a numeral none, which were placed between the words
  // around them: they have no times for whole lines, however few have
  // their own.
  const given = f.wordList || [];
  const own = given.filter((x) => x.timed).length;
  const placed = given.filter((x) => x.placed).length;
  const some = own > 0 && placed > 0 && own + placed === given.length;
  // Some words with their own time and some with their line's alone, as where
  // a segment of a speech-to-text JSON holds no words of its own.
  const spread = given.length - own - placed;
  const mixed = own > 0 && spread > 0 && !steps;
  const how = mixed ? `${own} with ${own === 1 ? "its" : "their"} own time${placed ? `, ${placed} with none, placed between the words around ${placed === 1 ? "it" : "them"},` : ""} and ${spread} with the time of ${spread === 1 ? "its" : "their"} whole line alone, spread over it by length, so ${off}. A speech-to-text JSON with a time for every word fixes that` : some ? `${own} with ${own === 1 ? "its" : "their"} own time and ${placed} with none of ${placed === 1 ? "its" : "their"} own, placed between the words around ${placed === 1 ? "it" : "them"}` : w.byWord ? "each with its own time" : steps ? "each step's words shown while the step plays, spread over that time by their length" : `with times for whole lines only, spread over their words by length, so ${off}. A speech-to-text JSON with word times fixes that`;
  // Where the words first came from: the file the folder's first run read,
  // unless that was a words.json of this kit too, as one taken from another
  // folder is, which names no source; then the format its words first came
  // in, which that words.json keeps.
  const origin = w.origin && w.origin.format !== "easycaptionkit" ? w.origin : null;
  const first = origin ? `, first read from ${md(origin.file)}` : w.firstFormat ? `, first read from ${FORMATS[w.firstFormat] || md(w.firstFormat)}` : "";
  // The words of a longer video say so where its file is named, as the runs
  // from words.json, whose times are this video's own, name no words-from.
  const begins = (from) => (from ? `, whose ${clockTime(from)} is where ${f.video ? "this video begins" : "these subtitles begin"}` : "");
  const part = Boolean(w.wordsFrom || (origin && origin.wordsFrom));
  lines.push(`${plural(w.count, "word", "words")} from ${md(w.file)} (${w.about}${first}${origin ? begins(origin.wordsFrom) : ""})${begins(w.wordsFrom)}, ${how}.`);
  const out = f.out || ".";
  const words = path.join(out, "words.json");
  // The run that reads them is given whole, with the video and the options
  // of the run, as its parameters, said in words first, so it still reads
  // as a call to make where the kit runs as a tool. It is code, so the
  // sentence's full stop is no part of what is copied, and its paths are
  // from the folder the run was started in, which is said once.
  const again = f.subtitlesOnly ? `make the subtitles again from it: ${paramsCode(subtitlesParams(f.rerun, words, out))}` : `make the video again from it: ${paramsCode(captionParams(f.rerun, words, out))}`;
  lines.push("", `words.json has them ${part ? `as read, with their times from ${f.video ? "this video's own" : "the subtitles' own"} beginning, so it is given without words-from` : "as read"}. ${steps ? "To change a word of a step" : "To fix a misheard word"}, edit its text there and ${again}. ${runsLine(f.rerun && f.rerun.program)}`);
  return lines;
}

function placesTable(f) {
  const lines = ["| Place | Margins | From | Read |", "| --- | --- | --- | --- |"];
  for (const z of f.places) lines.push(`| ${z.name} | ${marginsText(z)} | ${z.source} ([link](${z.url})) | ${z.read} |`);
  const notes = f.places.filter((z) => z.note);
  if (notes.length) lines.push("", ...notes.map((z) => `- ${z.name}: ${z.note}`));
  return lines;
}

function captionsMarkdown(f) {
  const v = f.output;
  const placeNames = list(f.places.map((z) => z.name));
  const L = f.layout;
  const lines = [`# Captions for ${md(f.video.file)}`, ""];
  lines.push(`${plural(f.cues.length, "caption", "captions")} in ${STYLE_WORDS[f.style]}, burned into captioned.mp4 clear of the buttons of ${placeNames}, and the same captions in captions.srt, captions.vtt and captions.ass. Made by ${f.tool}.`);
  lines.push("", "## Files", "", "| File | What it is |", "| --- | --- |");
  lines.push(`| captioned.mp4 | ${v.width}x${v.height}, ${v.fps} fps, ${v.duration} s, H.264 (${v.encoder}), ${soundText(v.audio)} |`);
  lines.push("| captions.srt | the captions as text with times, for the places that take a captions file (YouTube, LinkedIn, X, Vimeo) |");
  lines.push("| captions.vtt | the same in WebVTT, for the web's <track> and most players |");
  lines.push(`| captions.ass | the same with the font, the colors and the place, for players that read ASS and for ffmpeg's ass filter${fontsWhere(f)} |`);
  lines.push(`| words.json | the ${f.source.count} words as read, with their times |`);
  lines.push("| captions.json | everything in this file, for tools |");
  lines.push(`| sheet.png | a frame of captioned.mp4 for ${f.sheet === f.cues.length ? "each caption" : `${f.sheet} of the captions, spread over the video`} |`);
  lines.push("| safe-zones.png | a frame under each place's buttons, with the margins the captions keep out of |");
  if (f.timelineCopied) lines.push("| captioned.timeline.json | launch-film's timeline of the film, so its check finds the cuts |");
  lines.push("", "## Look", "");
  lines.push(...fontLines(f));
  lines.push(...highlightLine(f.look, f.style, f.drawnWith));
  lines.push(`- Size: ${L.fontPx} px letters, ${f.style === "word" ? "one word at a time" : `up to ${plural(L.lines, "line", "lines")} of up to ${L.maxChars} characters`}, ${f.look.box ? "white on a dark box" : "white with a black outline"}.`);
  lines.push("", "## Where the captions sit", "");
  // The rows the captions reach as Chrome drew them, not the band of the
  // pictures, which has room around them.
  const reach = f.reach ? ` Drawn, they reach from y ${f.reach.top} to ${f.reach.bottom} of the ${v.height} px picture, ${f.look.box ? "the box" : "outline and shadow"} included, and the safe space runs from y ${Math.round(L.safe.top)} to ${Math.round(v.height - L.safe.bottom)}.` : "";
  lines.push(`At the ${L.position} of the space ${f.places.length === 1 ? placesLeave(f.places) : "all the places leave"} free, centered, ${Math.round(L.side)} px in from each side.${reach} safe-zones.png shows the frame at ${clock(f.moment)}.`);
  lines.push("", ...placesTable(f));
  lines.push("", "The figures come from the apps' ad guides or are estimates, and apps change their screens. Look at safe-zones.png, and check one post on a phone before posting many.");
  lines.push("", ...readingSection(f));
  lines.push("", ...wordsSection(f));
  lines.push("", ...licenseSection(f));
  if (f.notes.length) lines.push("", "## Notes", "", ...f.notes.map((n) => `- ${md(n)}`));
  lines.push("", "## Next", "");
  lines.push(`- Look at sheet.png: ${f.sheet === f.cues.length ? "each caption on its frame" : `${f.sheet} of the ${f.cues.length} captions on their frames, spread over the video; captions.json has the time of every caption`}. Then safe-zones.png.`);
  lines.push(`- ${checkLine(path.join(f.out || ".", "captioned.mp4"))}`);
  return oneLineEach(lines);
}

// The lines of a report, each one line whatever the names in it: a font
// file's name from a fonts.css made elsewhere, a family name in a font
// file or one Chrome or fontconfig gives can hold a line break, which
// would start a heading or a list item of its own in the file agents read
// first, or an escape a terminal that prints it takes for a command.
const oneLineEach = (lines) => lines.map(shown).join("\n") + "\n";

function subtitlesMarkdown(f) {
  const L = f.layout;
  const lines = [`# Subtitles from ${md(f.source.file)}`, ""];
  const narrower = L.assMaxChars && L.assMaxChars < L.maxChars;
  lines.push(`${plural(f.cues.length, "caption", "captions")} of up to ${plural(L.lines, "line", "lines")} and ${L.maxChars} characters a line, in ${narrower ? `captions.srt and captions.vtt, and ${plural(L.assCues, "caption", "captions")} of up to ${L.assMaxChars} characters a line in captions.ass` : "captions.srt, captions.vtt and captions.ass"}. The video was not changed. Made by ${f.tool}.`);
  lines.push("", "## Files", "", "| File | What it is |", "| --- | --- |");
  lines.push("| captions.srt | the captions as text with times, for the places that take a captions file (YouTube, LinkedIn, X, Vimeo) |");
  lines.push("| captions.vtt | the same in WebVTT, for the web's <track> and most players |");
  lines.push(`| captions.ass | the same with the font, the colors and the place${f.video ? `, laid out for ${f.video.width}x${f.video.height}` : `, laid out for ${f.frame.width}x${f.frame.height}`}, for players that read ASS and for ffmpeg's ass filter${fontsWhere(f)} |`);
  lines.push(`| words.json | the ${f.source.count} words as read, with their times |`);
  lines.push("| captions.json | everything in this file, for tools |");
  lines.push("", ...readingSection(f));
  lines.push("", ...wordsSection(f));
  lines.push("", "## Where captions.ass puts them", "");
  const width = narrower ? `, up to ${L.assMaxChars} characters a line, what fits across the ${Math.round(L.textWidth)} px of safe space at that size` : `, up to ${L.maxChars} characters a line`;
  const font = assFontText(f);
  const more = [font.more, fallbackLine(f)].filter(Boolean).join(" ");
  lines.push(`At the ${L.position} of the space ${placesLeave(f.places)} free, ${L.fontPx} px letters in ${font.name}${width}.${more ? ` ${more}` : ""} No font goes with these files: a player draws captions.ass with the fonts of its own machine.`, "", ...placesTable(f));
  if (f.notes.length) lines.push("", "## Notes", "", ...f.notes.map((n) => `- ${md(n)}`));
  return oneLineEach(lines);
}

// The first frame of a video that shows a change at t, from the times of
// its frames: the first at or after the time the change is drawn at, t to
// the millisecond (Chrome's states) or to the hundredth (ASS). Past the
// last frame it is the number of frames.
function frameOf(times, step) {
  return (t) => {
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
}

function captionsJson(f) {
  const frames = Boolean(f.frameTimes && f.frameTimes.length);
  const frame = frames ? frameOf(f.frameTimes, f.frameStep || 0.001) : () => undefined;
  const L = f.layout;
  return {
    version: 1,
    tool: f.tool,
    video: f.video,
    output: f.output || null,
    words: f.source,
    style: f.style,
    drawnWith: f.drawnWith || null,
    look: {
      font: f.look.family || null,
      weight: f.look.weight,
      from: f.look.from,
      files: f.look.faces.map((x) => x.name || x.file),
      license: f.look.license,
      drawn: f.fontsDrawn || [],
      text: f.look.textColor,
      highlight: f.look.highlight,
      highlightFrom: f.look.highlightFrom,
      highlightMode: f.look.highlightMode,
      box: f.look.box,
    },
    layout: {
      width: L.frame.width,
      height: L.frame.height,
      position: L.position,
      fontPx: L.fontPx,
      lines: L.lines,
      maxChars: L.maxChars,
      side: round(L.side, 1),
      textWidth: round(L.textWidth, 1),
      safe: Object.fromEntries(Object.entries(L.safe).map(([k, x]) => [k, round(x, 1)])),
      band: f.band || null,
      reach: f.reach || null,
      ...(L.assMaxChars ? { ass: { maxChars: L.assMaxChars, cues: L.assCues } } : {}),
    },
    places: f.places.map((z) => ({
      place: z.key,
      name: z.name,
      margins: Object.fromEntries(Object.entries(z.margins).map(([k, x]) => [k, round(x, 1)])),
      column: z.column ? { from: round(z.column.from, 1), width: round(z.column.width, 1) } : null,
      reference: z.reference,
      source: z.source,
      ...(z.note ? { note: z.note } : {}),
      url: z.url,
      read: z.read,
    })),
    cues: f.cues.map((c) => ({
      n: c.n,
      start: round(c.start),
      end: round(c.end),
      ...(frames ? { startFrame: frame(c.start), endFrame: frame(c.end) } : {}),
      text: c.text,
      lines: c.lines,
      cps: round(c.cps, 1),
      words: f.wordList.slice(c.first, c.last + 1).map((w) => ({ text: w.text, start: round(w.start), end: round(w.end), ...(frames ? { frame: frame(Math.max(c.start, w.start)) } : {}) })),
    })),
    reading: f.reading,
    notes: f.notes,
    // The other files the run wrote, with their sizes.
    files: f.files || {},
  };
}

module.exports = { captionsMarkdown, subtitlesMarkdown, captionsJson, marginsText, drewWith, setsAny, setsNone, boxedIn, machineHas, captionsOf, lettersOf, boxesText, installText, arg, quote, code, clock, realOf, fromStart, namedFromStart, paramsJson, paramsCode, runWith, runsLine, makeWith, checkLine, LAUNCH_FILM, subtitlesParams, captionParams, programOf, NPX, fromSteps, shown, toJson, terminal, soundText };
