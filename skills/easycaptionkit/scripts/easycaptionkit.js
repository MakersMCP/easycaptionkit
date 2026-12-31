#!/usr/bin/env node
"use strict";

const path = require("node:path");
const version = require("./lib/version");
const { PLACES, PLACE_NAMES } = require("./lib/places");
const { drewWith, setsAny, setsNone, boxedIn, machineHas, shown, toJson, terminal, soundText, fromStart, namedFromStart } = require("./lib/report");
const { variableFace, sameName } = require("./lib/look");
const { spellingAt, paramsForm, takeParams, removedWords, cut, cutJson } = require("./lib/params");
const { BOUNDS, tooLong, givenRefusal, startRefusal, diskRefusal, defaultOut } = require("./lib/paths");
const { UNSHOWN } = require("./lib/unseen");
const { timeGiven, clockTime } = require("./lib/words");
const { tracksAsked } = require("./lib/tracks");

const USAGE = `Usage: easycaptionkit <video> --words <file> [options]
       easycaptionkit subtitles <words> [options]
       easycaptionkit styles [--json]
       easycaptionkit --params - | --params-once <file> | --params <file>

Burns captions into a video in the product's own fonts and colors, word by
word or line by line, clear of each app's buttons, and writes captions.srt,
captions.vtt and captions.ass to go with it. CAPTIONS.md says what was
made, how fast the captions read and how the font is licensed; sheet.png
and safe-zones.png show the result.

Options:
  --words <file>      the words and their times: a speech-to-text JSON
                      (OpenAI, whisper.cpp, WhisperX, ElevenLabs, Deepgram,
                      AssemblyAI, NeMo, Parakeet and others), an SRT or VTT
                      file, or easyscreenshotkit's steps.json
  --words-from <time> the words are those of a longer video, as a whole
                      talk's, and this one begins at that time of it, e.g.
                      12:30, 1:02:05.5 or 750: the --from a reframekit clip
                      was cut with. Not for words made from this video itself
  --style <name>      karaoke (the spoken word lit), line or word
                      (default: karaoke). Spoken words whose file times
                      whole lines only, as an SRT does, are drawn as line
  --for <places>      tiktok, reels, shorts, youtube, x, linkedin or square,
                      several with commas; the captions keep clear of the
                      buttons of all of them (default: from the video's shape)
  --brand <dir|file>  an easybrandkit folder or its brand.json: the spoken
                      word in its color, and its heading font by name when
                      there is no --fonts or --font
  --fonts <dir|file>  easyfontkit's folder or its fonts.css: the site's own
                      font files
  --font <family>     the font family to use, from fonts.css or this machine
  --highlight <color> the color of the spoken word, like #ffd23f (karaoke
                      and word styles)
  --position <where>  bottom, middle or top of the safe space (default:
                      bottom)
  --lines <n>         lines a caption can take, 1 to 3 (default: 2)
  --max-chars <n>     characters a line can take, 8 to 80 (default: what
                      fits the safe width, at most 42; 42 for subtitles)
  --size <n>          letter size in percent of the width of the phone or the
                      short side of the frame, 2 to 20 (default: 6.5, or 9.5
                      for the word style)
  --box               a dark box behind the words instead of an outline
  --libass            draw the captions with ffmpeg's libass instead of Chrome
  --sound-tracks <n>  which of the video's sound tracks captioned.mp4 has,
                      such as 2, or 1,2 for two as one (default: those a
                      player plays together, as one)
  --out <dir>         where to save (default: ./easycaptionkit-<video name>,
                      with -2 and on when that holds another video's captions)
  --dry-run           check the options and say what would be made; reads and
                      writes nothing
  --json              print captions.json instead of a summary
  -h, --help          show this help
  -v, --version       show the version

Subtitles writes captions.srt, captions.vtt, captions.ass, words.json,
captions.json and CAPTIONS.md, and changes no video. captions.ass is laid
out for the video given (else a phone when tiktok, reels or shorts is
named, a square for square alone, and a 16:9 frame for the rest), its
lines cut to what fits across it. Without --out it goes to
easycaptionkit-subtitles-<video name>, or <words name> with no video,
with -2 and on in the same way. Its options:
  --video <file>      the video, for its size and length
  --words-from <time> as above; without --video the subtitles go on from
                      there to the last word
  --for, --style, --lines, --max-chars (default 42), --size, --position,
  --brand, --fonts, --font, --highlight, --box, --out, --dry-run, --json

Styles lists the styles, the options and every place's margins; it
checks the values of the other options and leaves them out.

The options can come as one JSON object instead, alone on the command
line: --params - reads it from stdin, --params-once <file> reads it from
a file and removes the file once it takes them, before any other work,
leaving a file it refuses as it was, and --params <file> reads it and
keeps the file. Such a file is read only as a regular file, not a link,
owned by the user who runs easycaptionkit, which is not checked on
Windows. Its members are command (caption, subtitles or
styles; a caption when left out), video, words and each option by its
flag's name without the two dashes, as {"video": "demo.mp4", "words":
"transcript.json", "for": "tiktok,reels", "lines": 1, "box": true}: for
takes its places as text or as a list, words-from, lines, max-chars and
size a number or its text, sound-tracks those or a list, and a switch true
or false. On the command line -- ends the options: every word after it is a
file, also one whose name starts with a dash.

The captions are drawn by Chrome (or ffmpeg's libass with --libass) and
laid over the video by ffmpeg in one encode; the sound is copied, or made
AAC when MP4 players do not take it, when it is on one side alone, when its
two sides take each other away, or when a player gives several sound tracks
together, as a Mac's recorder can write the computer's sound and the
microphone, which captioned.mp4 has as one. A run replaces the files an
earlier run wrote in --out, and stops before any work when the folder holds
a file by one of those names that easycaptionkit did not write or that
changed since, or a words.json fixed by hand that the run does not read.
A subtitles run also stops at a folder that holds the captioned video of
an earlier run.

The video and the words are files on this machine, not addresses, so
download them first, and --brand and --fonts take what easybrandkit and
easyfontkit make from a site. The video is read as what it holds, whatever
it is called: the README names the kinds, and any other is refused, as a
playlist or another list of files is. Needs Node 22 or newer, ffmpeg 4.4 or
newer and Chrome, Chromium, Edge or Brave. Set FFMPEG_PATH and CHROME_PATH
to pick them, each as a whole path or a name on PATH, and FFPROBE_PATH for
an ffprobe that is not next to ffmpeg or on PATH. Nothing leaves your
machine.`;

// Each option by its flag's name without the two dashes, as the parameters
// of --params name it too (see lib/params.js). video and words are a
// file's name in one command and a flag's value in the other.
const VALUED_NAMES = ["words", "words-from", "style", "for", "brand", "fonts", "font", "highlight", "position", "lines", "max-chars", "size", "sound-tracks", "out", "video"];
const SWITCH_NAMES = ["box", "libass", "dry-run", "json"];
const VALUED = new Set(VALUED_NAMES.map((n) => `--${n}`));
const SWITCHES = new Set(SWITCH_NAMES.map((n) => `--${n}`));
const COMMANDS = ["caption", "subtitles", "styles"];
const STYLES = ["karaoke", "line", "word"];
const POSITIONS = ["bottom", "middle", "top"];
// What no font's name holds: a control character, a line break, a character
// no screen shows (lib/unseen.js) and the signs that end a name where a run
// writes it.
const NO_FONT_HAS = new RegExp(String.raw`[\u{0}-\u{1f}\u{7f}-\u{9f}\u{2028}\u{2029}${UNSHOWN};{}<>]`, "u");
// The options that name a file or a folder, with the bound of each
// (lib/paths.js): a value past it as given is refused first, as only the
// parameters carry values this long; its whole path, and the names in it,
// once the options are built.
const PATHS = ["words", "brand", "fonts", "out", "video"];
const BOUND_OF = { words: BOUNDS.file, video: BOUNDS.file, brand: BOUNDS.brand, fonts: BOUNDS.fonts, out: BOUNDS.out };
// The places --for takes, as text with commas or as a list, bounded before
// the text is split or a list is read through: the seven names fit in it
// many times over. A list counts the bytes of its texts and a comma
// between each two.
const FOR_BYTES = 1024;

// The two readers of options, the command line's words (readArgv) and the
// parameters' JSON object (readObject), fill one record: the command, the
// raw values by option name, the switches, the files the run is of and the
// flags given, in order. build() checks that record and makes the options
// from it, so each value meets the same checks and the same words, and none
// goes back through a reader of words.
const record = (from) => ({ from, command: "caption", raw: new Map(), switches: new Set(), inputs: [], given: [], help: false, version: false });

function readArgv(argv) {
  const r = record("argv");
  // The command is the first word that is no option, and only subtitles or
  // styles: caption is no word here, so a video named caption is a video.
  let named = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    // Everything after -- is a file, also a name that starts with a dash or
    // one named subtitles or styles, as a glob of such names gives.
    if (arg === "--") {
      r.inputs.push(...argv.slice(i + 1));
      break;
    }
    const eq = arg.indexOf("=");
    const name = arg.startsWith("--") && eq > 0 ? arg.slice(0, eq) : arg;
    if (arg === "-h" || arg === "--help") r.help = true;
    else if (arg === "-v" || arg === "--version") r.version = true;
    else if (SWITCHES.has(arg)) {
      r.switches.add(arg.slice(2));
      r.given.push(arg);
    } else if (VALUED.has(name)) {
      const value = name !== arg ? arg.slice(eq + 1) : argv[++i];
      if (value === undefined || value === "" || (name === arg && /^--[a-z]/.test(value))) throw new Error(`${name} needs a value`);
      r.raw.set(name.slice(2), value);
      r.given.push(name);
    } else if (arg.startsWith("-") && arg.length > 1) throw new Error(`Unknown option: ${cut(eq > 0 ? arg.slice(0, eq) : arg)}`);
    else if (!named && !r.inputs.length && (arg === "subtitles" || arg === "styles")) {
      r.command = arg;
      named = true;
    } else r.inputs.push(arg);
  }
  return r;
}

// What each member of the parameters takes: the command, a file the run is
// of or a flag's value (video and words), a text, a number or a text of
// one, the places as text or a list, the sound tracks as they are given, which
// lib/tracks.js reads, or a switch. A Map, so __proto__,
// constructor and toString are no members (kit lessons 3.5).
const NUMBERS = new Set(["words-from", "lines", "max-chars", "size"]);
const MEMBERS = new Map([["command", "command"], ...VALUED_NAMES.map((n) => [n, n === "video" || n === "words" ? "file" : n === "sound-tracks" ? "given" : n === "for" ? "list" : NUMBERS.has(n) ? "number" : "text"]), ...SWITCH_NAMES.map((n) => [n, "switch"])]);

// A value of the parameters as a message shows it: as JSON writes it, a
// number as JavaScript writes it, cut.
const asGiven = (value) => (typeof value === "number" ? cut(String(value), 60) : cutJson(value, 60));

function readObject(object) {
  const r = record("params");
  // The command first, whatever the order of the members: it says whether
  // video and words are the file the run is of or a flag's value.
  if (Object.hasOwn(object, "command")) {
    if (typeof object.command !== "string" || !COMMANDS.includes(object.command)) throw new Error(`command takes caption, subtitles or styles, not ${asGiven(object.command)}`);
    r.command = object.command;
  }
  for (const [name, value] of Object.entries(object)) {
    if (name === "command") continue;
    if (name === "help" || name === "version") throw new Error(`--${name} is not an option of the parameters; see easycaptionkit --${name}`);
    const kind = MEMBERS.get(name);
    if (!kind) throw new Error(/^-/.test(name) ? `Unknown option: ${cut(name)}; the parameters name each option by its flag without the two dashes` : `Unknown option: --${cut(name)}`);
    // The video a caption is of, and the words subtitles are made of, as
    // the command line gives them first; else a flag's value.
    const own = (name === "video" && r.command === "caption") || (name === "words" && r.command === "subtitles");
    const label = own ? name : `--${name}`;
    // A NUL ends a name for the system and is in no option's value.
    const strings = typeof value === "string" ? [value] : Array.isArray(value) ? value.filter((v) => typeof v === "string") : [];
    if (strings.some((s) => s.includes("\0"))) throw new Error(`${label} holds a NUL character, which no file's name and no option's value holds`);
    if (kind === "switch") {
      if (typeof value !== "boolean") throw new Error(`${label} takes true or false, not ${asGiven(value)}`);
      if (value) {
        r.switches.add(name);
        r.given.push(label);
      }
    } else if (own) {
      if (typeof value !== "string") throw new Error(`${name} takes a file's path, not ${asGiven(value)}`);
      r.inputs = [value];
    } else {
      if (value === "") throw new Error(`${label} needs a value`);
      if (kind === "given") {
        r.raw.set(name, value);
        r.given.push(label);
        continue;
      }
      // --for takes its places as text or as a list; words-from, lines,
      // max-chars and size a finite number as well; every other option text
      // alone, as a highlight of 123456 would read as a color.
      const list = kind === "list" && Array.isArray(value) && value.every((v) => typeof v === "string");
      if (!(typeof value === "string" || list || (kind === "number" && typeof value === "number" && Number.isFinite(value)))) throw new Error(`${label} takes ${kind === "list" ? "a text or a list of texts" : kind === "number" ? "a text or a finite number" : "a text"}, not ${asGiven(value)}`);
      // A number as JavaScript writes it, as a flag's value is read.
      r.raw.set(name, typeof value === "number" ? String(value) : list ? [...value] : value);
      r.given.push(label);
    }
  }
  return r;
}

function build(r) {
  const { command } = r;
  const raw = Object.assign(Object.create(null), Object.fromEntries(r.raw));
  const options = { help: r.help, version: r.version, json: r.switches.has("json"), dryRun: r.switches.has("dry-run"), box: r.switches.has("box"), libass: r.switches.has("libass"), command, style: "karaoke", position: "bottom", lines: 2 };
  // An example run as the run itself came: a command line after flags, the
  // parameters' object after the parameters, which a reader writes to a file.
  const example = (argv, object) => (r.from === "params" ? object : argv);
  // Bounded before any work.
  const bytes = (value) => Buffer.byteLength(String(value));
  for (const key of PATHS) {
    const why = raw[key] === undefined ? "" : tooLong(`--${key}`, raw[key], BOUND_OF[key]);
    if (why) throw new Error(why);
  }
  if (command !== "styles") {
    for (const input of r.inputs) {
      const why = tooLong(command === "subtitles" ? "The words file" : "The video", input, BOUNDS.file);
      if (why) throw new Error(why);
    }
  }
  if (raw["words-from"] !== undefined) {
    // 0 is where the words begin by themselves.
    const from = timeGiven("--words-from", raw["words-from"]);
    if (from > 0) options.wordsFrom = from;
  }
  if (raw.style !== undefined) {
    options.style = raw.style.toLowerCase();
    if (!STYLES.includes(options.style)) throw new Error("--style takes karaoke, line or word");
  }
  if (raw.position !== undefined) {
    options.position = raw.position.toLowerCase();
    if (!POSITIONS.includes(options.position)) throw new Error("--position takes bottom, middle or top");
  }
  if (raw.for !== undefined) {
    const takes = `--for takes ${PLACE_NAMES.join(", ")}, several with commas`;
    const list = Array.isArray(raw.for);
    let size = -1;
    for (const item of list ? raw.for : [raw.for]) if ((size += bytes(item) + 1) > FOR_BYTES) break;
    if (size > FOR_BYTES) throw new Error(`${takes}, and was given more than the ${FOR_BYTES} bytes a list of them takes`);
    const places = [];
    const unknown = [];
    for (const item of list ? raw.for : raw.for.split(",")) {
      const place = item.trim().toLowerCase();
      if (!place) continue;
      if (PLACE_NAMES.includes(place)) places.push(place);
      else unknown.push(place);
    }
    if (!places.length || unknown.length) throw new Error(`${takes}${unknown.length ? `, not ${cut(unknown.join(", "))}` : ""}`);
    options.places = [...new Set(places)];
  }
  if (raw.lines !== undefined) {
    options.lines = Number(raw.lines);
    if (!Number.isInteger(options.lines) || options.lines < 1 || options.lines > 3) throw new Error("--lines takes 1, 2 or 3");
  }
  if (raw["max-chars"] !== undefined) {
    options.maxChars = Number(raw["max-chars"]);
    if (!Number.isInteger(options.maxChars) || options.maxChars < 8 || options.maxChars > 80) throw new Error("--max-chars takes a whole number from 8 to 80");
  }
  options.size = options.style === "word" ? 9.5 : 6.5;
  if (raw.size !== undefined) {
    options.size = Number(raw.size);
    options.sizeGiven = true;
    if (!(options.size >= 2 && options.size <= 20)) throw new Error("--size takes 2 to 20, a percent of the phone's width or the frame's short side");
  }
  if (raw["sound-tracks"] !== undefined) {
    options.soundTracks = tracksAsked(raw["sound-tracks"]);
    if (!options.soundTracks) throw new Error("--sound-tracks takes the numbers of the video's sound tracks, counted from 1, such as 2 or 1,2");
  }
  if (raw.highlight !== undefined) {
    if (!/^#?(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(raw.highlight.trim())) throw new Error(`--highlight takes a color like #ffd23f, not ${cut(raw.highlight)}`);
    options.highlight = raw.highlight.trim();
  }
  if (raw.font !== undefined) {
    options.font = raw.font.trim().replace(/^["']|["']$/g, "");
    if (!options.font || options.font.length > 100 || NO_FONT_HAS.test(options.font)) throw new Error("--font takes a font family name, like Inter");
  }
  for (const key of PATHS) if (raw[key] !== undefined) options[key] = raw[key];
  if (options.help || options.version) return options;
  // styles reads no file and writes none: of the other options it checks
  // the values, as above, and leaves them out, so a run's options can be
  // given to it as they are.
  if (command === "styles") {
    if (r.inputs.length) throw new Error("styles takes no file");
    return options;
  }
  if (command === "subtitles") {
    if (r.inputs.length !== 1) throw new Error(`Give one words file, for example: ${example("easycaptionkit subtitles transcript.json", '{"command": "subtitles", "words": "transcript.json"}')}`);
    if (options.words !== undefined) throw new Error("subtitles takes the words file as its argument, without --words");
    if (options.libass) throw new Error("--libass is for burning captions into a video; subtitles changes no video");
    if (options.soundTracks) throw new Error("--sound-tracks is for the sound of a captioned video; subtitles changes no video");
    options.words = r.inputs[0];
    if (options.maxChars === undefined) options.maxChars = 42;
    return held(options);
  }
  if (options.video !== undefined) throw new Error("--video is for subtitles; give the video as the first argument");
  if (r.inputs.length !== 1) throw new Error(`Give one video, for example: ${example("easycaptionkit demo.mp4 --words transcript.json", '{"video": "demo.mp4", "words": "transcript.json"}')}`);
  if (options.words === undefined) throw new Error("Give --words, the words and their times: a speech-to-text JSON, an SRT or VTT file, or steps.json");
  options.video = r.inputs[0];
  return held(options);
}

// The options of a caption or a subtitles run, once each path in them, as it
// is given, leaves room for what the run makes or reads inside it, and no
// name given in one is longer than 255 characters; else refused before any
// work (lib/paths.js), a dry run too.
function held(options) {
  const why = givenRefusal(options);
  if (why) throw new Error(why);
  return options;
}

// The options build() made, once the folder the run starts in is there and
// each path in them has room as a whole path from there; else refused with
// them, a dry run too, and a --params-once file is left. build() itself
// looks at no folder: it says of the parameters alone whether they are ones
// the kit takes. What the system and its own disk take is asked once the
// parameters are taken (main).
function startable(options) {
  const why = options.help || options.version || options.command === "styles" ? "" : startRefusal(options);
  if (why) throw new Error(why);
  return options;
}

// The options a command line gives.
const parse = (argv) => build(readArgv(argv));

const sec = (t) => `${t.toFixed(2)} s`;
const list = (items) => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

// The places a dry run names: those given, or those of the video's shape.
// Subtitles with no video lay captions.ass out on a frame of their own,
// and its places are known: the frame's, each once.
function placesOf(options) {
  if (options.command === "subtitles" && !options.video) {
    const { frameFor } = require("./lib/caption");
    const { defaultPlaces, captionLayout } = require("./lib/places");
    const frame = frameFor(options.places);
    const keys = options.places || defaultPlaces(frame.width, frame.height);
    const zones = captionLayout(frame.width, frame.height, keys, { style: options.style, size: options.size, lines: options.lines }).zones;
    return { keys: zones.map((z) => z.key), text: `${list(zones.map((z) => z.name))}, on a ${frame.width}x${frame.height} frame`, frame };
  }
  return { keys: options.places || "from the video's shape", text: options.places ? list(options.places.map((p) => PLACES[p].name)) : "the places that fit the video's shape", frame: null };
}

function dryRun(options) {
  // The folder's name comes from the file's name alone, and an address is
  // told by its name and whether a file has it, as the run tells it, so the
  // call checked here is not refused there: nothing is read.
  const { notAddresses } = require("./lib/caption");
  const { video, words, brand, fonts } = options;
  notAddresses(options.command === "subtitles" ? { words, video, brand, fonts } : { video, words, brand, fonts });
  const places = placesOf(options);
  const out = options.out || defaultOut(options);
  const plan = {
    ok: true,
    dryRun: true,
    command: options.command,
    video: options.video || null,
    words: options.words,
    ...(options.wordsFrom ? { wordsFrom: options.wordsFrom } : {}),
    style: options.style,
    places: places.keys,
    ...(places.frame ? { frame: places.frame } : {}),
    position: options.position,
    lines: options.style === "word" ? 1 : options.lines,
    maxChars: options.maxChars || "what fits the safe width, at most 42",
    size: options.size,
    brand: options.brand || null,
    fonts: options.fonts || null,
    font: options.font || null,
    highlight: options.highlight || null,
    box: options.box,
    ...(options.soundTracks ? { soundTracks: options.soundTracks.map((n) => n + 1) } : {}),
    drawWith: options.command === "subtitles" ? null : options.libass ? "libass" : "chrome",
    out,
  };
  if (options.json) return toJson(plan, 2);
  const lines = [];
  // The names given, each on the line it is said on.
  const where = shown(out);
  const also = options.out ? "" : ` (or ${where}-2 and on, when that folder holds the captions of another file by that name${options.wordsFrom && !options.video ? ", or of another part of this one" : ""})`;
  if (options.command === "subtitles") lines.push(`Would write captions.srt, captions.vtt, captions.ass, words.json, captions.json and CAPTIONS.md from ${shown(options.words)} into ${where}${also}.`);
  else lines.push(`Would caption ${shown(options.video)} with the words in ${shown(options.words)} into ${where}/captioned.mp4${also}, with captions.srt, captions.vtt, captions.ass, words.json, captions.json, sheet.png, safe-zones.png and CAPTIONS.md.`);
  if (options.wordsFrom) lines.push(`  Words     from ${clockTime(options.wordsFrom)} on, where ${options.video ? "this video begins" : "the subtitles begin"}`);
  const width = options.maxChars ? `of up to ${options.maxChars} characters` : "of what fits the safe space, up to 42 characters";
  lines.push(`  Style     ${options.style}${options.style === "word" ? ", one word at a time" : `, up to ${options.lines} ${options.lines === 1 ? "line" : "lines"} ${width}`}, ${options.size}% letters`);
  lines.push(`  Places    ${places.text}, at the ${options.position}`);
  const lit = options.style === "line" ? "" : options.highlight ? `the spoken word in ${options.highlight}` : options.brand ? `the spoken word in a color from ${shown(options.brand)}` : "the spoken word in yellow";
  const font = options.font ? `in ${options.font}` : options.fonts ? `in the fonts from ${shown(options.fonts)}` : "";
  lines.push(`  Look      ${["white", "bold", options.box ? "on a dark box" : "outlined", font, lit].filter(Boolean).join(", ")}`);
  if (options.soundTracks) lines.push(`  Sound     the video's sound ${options.soundTracks.length > 1 ? "tracks" : "track"} ${list(options.soundTracks.map((n) => n + 1))}${options.soundTracks.length > 1 ? ", as one" : ""}`);
  // A --params-once file was read, and removed.
  lines.push("", "No video or words were read, and nothing was written: this was a dry run.");
  return lines.join("\n");
}

function stylesText(json) {
  const styles = {
    karaoke: "Each caption whole, one or more lines, with the word being spoken lit in the highlight color. The usual look on TikTok, Reels and Shorts. It takes a time for each word.",
    line: "Each caption whole, in one color. For YouTube, LinkedIn and anything people watch with the sound off for longer.",
    word: "One word at a time, bigger, lit in the highlight color. For short, quick clips; --position middle puts it in the middle of the safe space. It takes a time for each word.",
  };
  const fields = {
    "--style": "karaoke, line or word; spoken words whose file times whole lines only, as an SRT does, are drawn as line",
    "--for": `${PLACE_NAMES.join(", ")}: the apps whose buttons the captions keep clear of`,
    "--position": "bottom, middle or top of the space every place leaves free",
    "--lines": "1 to 3 lines a caption (karaoke and line)",
    "--max-chars": "characters a line, 8 to 80; by default what fits the width at the size, at most 42",
    "--size": "letters as a percent of the phone's width, or of the frame's short side, 2 to 20",
    "--brand": "an easybrandkit folder or its brand.json: its button, link or logo color lights the spoken word, and its heading font is asked for by name when there is no --fonts or --font",
    "--fonts": "easyfontkit's folder or its fonts.css: the site's own font files, its heading font first",
    "--font": "a family from fonts.css or this machine",
    "--highlight": "the spoken word's color; a dark one lights the word on a patch of it, or in a thick border of it with --libass",
    "--box": "a dark box behind each line instead of the outline",
  };
  const places = PLACE_NAMES.map((key) => {
    const p = PLACES[key];
    const entries = p.screen ? [["screen", p]] : Object.entries(p.shapes).filter(([, v]) => typeof v !== "string");
    return { place: key, name: p.name, zones: entries.map(([shape, z]) => ({ shape, size: z.screen ? `${z.screen.width}x${z.screen.height}` : `${z.frame.width}x${z.frame.height}`, margins: z.margins, column: z.column || null, source: z.source, ...(z.note ? { note: z.note } : {}), url: z.url, read: z.read })) };
  });
  if (json) return toJson({ styles, fields, places }, 2);
  const lines = ["Styles", ""];
  for (const [name, about] of Object.entries(styles)) lines.push(`  ${name.padEnd(8)} ${about}`);
  lines.push("", "Fields", "");
  for (const [name, about] of Object.entries(fields)) lines.push(`  ${name.padEnd(12)} ${about}`);
  lines.push("", "Places and their margins, in pixels of the screen or frame named", "");
  for (const p of places) {
    for (const z of p.zones) {
      const m = z.margins;
      lines.push(`  ${`${p.place}${p.zones.length > 1 ? ` (${z.shape})` : ""}`.padEnd(22)} ${z.size}: top ${m.top}, bottom ${m.bottom}, left ${m.left}, right ${m.right}${z.column ? `, buttons ${z.column.width} wide from ${z.column.from} down` : ""}`);
      lines.push(`  ${"".padEnd(22)} from ${z.source}, read ${z.read}`);
      if (z.note) lines.push(`  ${"".padEnd(22)} ${z.note}`);
    }
  }
  return lines.join("\n");
}

// What a run made, for the terminal: the folder and CAPTIONS.md named from
// the folder the run was started in, as the commands CAPTIONS.md gives
// name them (see report's fromStart).
function summary({ dir, facts: f }) {
  const lines = [];
  const L = f.layout;
  if (f.subtitlesOnly) {
    lines.push(`Wrote ${f.cues.length} ${f.cues.length === 1 ? "caption" : "captions"} from ${shown(f.source.file)}${f.source.wordsFrom ? `, from ${clockTime(f.source.wordsFrom)} on,` : ""} to ${namedFromStart(dir)}: captions.srt, captions.vtt, captions.ass, words.json, captions.json and CAPTIONS.md`);
  } else {
    const o = f.output;
    lines.push(`Captioned ${shown(f.video.file)} in ${namedFromStart(dir)}`);
    lines.push(`  Captions  ${f.cues.length} in the ${f.style} style${f.style === "word" ? "" : `, up to ${L.lines} ${L.lines === 1 ? "line" : "lines"} of ${L.maxChars} characters`}, ${L.fontPx} px`);
    if (f.source.wordsFrom) lines.push(`  Words     from ${shown(f.source.file)}, from ${clockTime(f.source.wordsFrom)} on, where this video begins`);
    lines.push(`  Places    ${list(f.places.map((z) => z.name))}, at the ${L.position}`);
    const drawn = (f.fontsDrawn || []).filter((x) => x.glyphs > 0);
    const libass = f.drawnWith === "libass";
    // libass draws a name with what this machine gives for it, which
    // fontconfig can say.
    const m = libass ? f.libassFont || null : null;
    let font;
    // The first font of the list, or the fonts that drew the captions
    // where it has none of their letters, as a Latin one has none of
    // Japanese.
    const firstDrew = drawn.some((x) => x.family === f.fontFirst);
    // With libass, the letters the font lacks are in the fonts captions.ass
    // sets them in, which can be all of them, as Japanese over a Latin font.
    const fallbacks = libass ? f.assFallbacks || [] : [];
    const none = libass && setsNone(f);
    // Where letters show as boxes, which a note names, the fonts named
    // drew the others, and the font lacks more letters than they drew.
    const boxed = boxedIn(f);
    const them = boxed ? "all but the boxes" : "them";
    const the = boxed ? "" : "the ";
    if (!f.look.family) font = libass ? `Arial, asked for by name${m && !sameName(m.family, "Arial") ? ` (fontconfig gives ${m.family})` : ""}` : f.fontFirst ? (drawn.length && !firstDrew ? `${f.fontFirst}, which has none of these letters: ${list(drawn.map((x) => x.family))} drew ${them}` : f.fontFirst) : drawn.length ? `a common sans (${list(drawn.map((x) => x.family))} drew it)` : "a common sans";
    else if (libass && variableFace(f.look) && setsAny(f)) font = `${f.look.family} from fonts.css, which libass draws at its variable file's default weight, not at ${f.look.weight}`;
    else if (libass && f.look.from === "machine") font = `${f.look.family} ${f.look.weight}, asked for by name${!m ? "; libass draws whatever this machine gives for that name" : sameName(m.family, f.look.family) ? "" : ` (not on this machine: fontconfig gives ${m.family})`}`;
    else font = `${f.look.family} ${f.look.weight}${f.look.from === "fonts.css" ? " from fonts.css" : ""}`;
    // libass found it by the name captions.ass gives it, the one in its file.
    const renamed = libass && f.look.from === "fonts.css" && f.assFamily && !sameName(f.assFamily, f.look.family);
    if (renamed) font += `, which captions.ass names ${f.assFamily}, as its file does`;
    const families = list(fallbacks.map((x) => x.family));
    const set = fallbacks.reduce((a, b) => a + b.letters, 0);
    if (none) font += `, ${renamed ? "and which" : "which"} has none of these letters: captions.ass sets them in ${families}`;
    else if (fallbacks.length) font += `; captions.ass sets ${the}${set} ${set === 1 ? "letter" : "letters"} it lacks in ${families}`;
    const missing = drawn.length && f.look.family && !drawn.some((x) => drewWith(x, f.look));
    const why = f.look.from !== "machine" ? "its file drew nothing" : machineHas(f) ? "it has none of these letters" : "not on this machine";
    // With Chrome, the fonts that drew the letters the font lacks, where
    // it drew some itself, as CAPTIONS.md counts them.
    const own = libass ? [] : drawn.filter((x) => (f.look.family ? drewWith(x, f.look) : x.family === f.fontFirst));
    const others = own.length ? drawn.filter((x) => !own.includes(x)) : [];
    const rest = others.reduce((a, b) => a + b.glyphs, 0);
    const filled = others.length ? `; Chrome drew ${the}${rest} ${rest === 1 ? "letter" : "letters"} it lacks with ${list(others.map((x) => (others.length > 1 ? `${x.family} (${x.glyphs})` : x.family)))}` : "";
    // Every letter a box: the font asked for by name drew none of them either.
    const gone = !libass && boxed && !drawn.length && f.look.family && f.look.from === "machine" && !machineHas(f);
    lines.push(`  Font      ${font}${missing ? ` (${why}: ${list(drawn.map((x) => x.family))} drew ${them})` : gone ? " (not on this machine)" : filled}`);
    if (f.style !== "line") lines.push(`  Lit word  ${f.look.highlightMode !== "patch" ? f.look.highlight : libass ? `in a thick border of ${f.look.highlight}` : `on a patch of ${f.look.highlight}`}`);
    lines.push(`  Video     captioned.mp4, ${o.width}x${o.height}, ${o.fps} fps, ${sec(o.duration)}, ${soundText(o.audio)}`);
  }
  const r = f.reading;
  lines.push(`  Reading   median ${r.median} characters a second${r.fast.length ? `, ${r.fast.length} ${r.fast.length === 1 ? "caption" : "captions"} faster than ${r.limit}` : `, none faster than ${r.limit}`}`);
  for (const note of f.notes) lines.push(`  Note      ${shown(note)}`);
  const md = shown(fromStart(path.join(dir, "CAPTIONS.md")));
  lines.push("", f.subtitlesOnly ? `Read ${md} for the details.` : `Read ${md}, then look at sheet.png and safe-zones.png.`);
  // Each line one line, as CAPTIONS.md's are, whatever the font names in it.
  return lines.map(shown).join("\n");
}

async function main() {
  // First, before any write: when a write to stdout or stderr fails, as
  // when whatever reads it went away (EPIPE: a pipe into head or true), a
  // terminal was closed (EIO) or the disk is full (ENOSPC, /dev/full), the
  // run goes on quietly to its end, its files in place, and ends with its
  // own exit code, instead of failing half way in Node's trace of an
  // unhandled error. Touching both streams also makes a pipe's descriptor
  // not wait, as writeAll() needs to give up on a reader that never reads
  // (lib/params.js).
  for (const stream of [process.stdout, process.stderr]) stream.on("error", () => {});
  const argv = process.argv.slice(2);
  let options;
  let form = null;
  // Asked for JSON by --json before any --, or by json in the parameters.
  let json = (argv.includes("--") ? argv.slice(0, argv.indexOf("--")) : argv).includes("--json");
  // A run made with one of the parameters' spellings, which a program or an
  // assistant writes: its refusals come without the usage of the flags.
  const params = spellingAt(argv, VALUED) >= 0;
  try {
    // The parameters as one JSON object, read and taken before any other
    // work: readObject and build check their values' forms and open
    // nothing, startable their paths from the folder the run starts in, and
    // a --params-once file goes once they are taken, before any file, folder
    // or program is looked at, and stays, as the refusal says, where the kit
    // refuses them (lib/params.js takeParams()).
    form = paramsForm(argv, VALUED);
    if (form) {
      options = await takeParams(form, (object) => {
        json = object.json === true;
        return startable(build(readObject(object)));
      });
    } else options = startable(parse(argv));
  } catch (err) {
    // Asked for JSON, a caller reading stdout gets it for a wrong argument
    // too, as for any other failure. The usage of the flags follows on
    // stderr after a run made with flags, for the person who typed them,
    // and not after one made with the parameters. The process ends once
    // both are written, so a reader that reads slowly gets all of a
    // refusal, where an exit here cut stdout at 64 KiB.
    if (json) process.stdout.write(toJson({ ok: false, error: err.message }) + "\n");
    process.stderr.write(params ? `easycaptionkit: ${terminal(shown(err.message))}\n` : `easycaptionkit: ${terminal(shown(err.message))}\n\n${USAGE}\n`);
    process.exitCode = 2;
    return;
  }
  if (options.help) return void process.stdout.write(`${USAGE}\n`);
  if (options.version) return void process.stdout.write(`${version}\n`);
  if (options.command === "styles") return void process.stdout.write(`${stylesText(options.json)}\n`);
  // A call the kit refuses, or a run that fails, says why with code 1, as
  // JSON on stdout too with --json, which writes every character that acts
  // on a terminal as an escape; the terminal gets the message on one line.
  // A --params-once file was removed once its parameters were taken, and
  // the message says so (lib/params.js removedWords()). The process ends
  // once the words are written, as a reader that reads slowly gets all of
  // them.
  const refuse = (err) => {
    const message = removedWords(err.message, form);
    if (options.json) process.stdout.write(toJson({ ok: false, error: message }) + "\n");
    process.stderr.write(`easycaptionkit: ${terminal(shown(message))}\n`);
    process.exitCode = 1;
  };
  // A path the system does not take, or one with a name its own disk does
  // not take, is refused before any work, in a dry run too (lib/paths.js
  // diskRefusal()).
  const untaken = diskRefusal(options);
  if (untaken) return refuse(new Error(untaken));
  if (options.dryRun) {
    try {
      return void process.stdout.write(`${options.json ? dryRun(options) : terminal(dryRun(options))}\n`);
    } catch (err) {
      return refuse(err);
    }
  }
  const log = options.json ? () => {} : (line) => process.stderr.write(`${terminal(line)}\n`);
  // The kit's own listeners for signals come once the parameters are taken,
  // as takeParams() holds SIGINT, SIGTERM and SIGHUP across the removal of a
  // --params-once file.
  const { captionVideo, makeSubtitles, stopOnSignals, stopped, began } = require("./lib/caption");
  stopOnSignals({ json: options.json });
  try {
    const { programOf } = require("./lib/report");
    // The commands the run prints start with the program as it was started.
    const common = { ...options, log, program: programOf() };
    const result = options.command === "subtitles" ? await makeSubtitles(options.words, common) : await captionVideo(options.video, common);
    process.stdout.write(options.json ? toJson(result.captions, 2) + "\n" : terminal(summary(result)) + "\n");
  } catch (err) {
    // Ctrl-C stops the whole process group, and ffmpeg or Chrome can end
    // before this process hears its own signal: a run that failed after it
    // began gives that signal a moment to come, and a stopped run has said
    // so and ends by it. A signal that came while the run waited for its
    // words is heard once the process turns to what came in.
    await new Promise((resolve) => setImmediate(resolve));
    if (began()) await new Promise((resolve) => setTimeout(resolve, 200));
    if (stopped()) return;
    refuse(err);
  }
}

// The process ends once main's last words are written, or 10 s after the
// reader last took any of them (lib/params.js endInTime()).
if (require.main === module) main().finally(() => require("./lib/params").endInTime());

module.exports = { parse, readArgv, readObject, build, summary, dryRun, stylesText, USAGE };
