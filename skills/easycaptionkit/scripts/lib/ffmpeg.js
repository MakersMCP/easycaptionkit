"use strict";

// ffmpeg and ffprobe, the ones already on the machine: what the video is,
// what this ffmpeg can do, the one encode that lays the captions over the
// picture, and frames of the result to look at. Nothing is downloaded.

const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { track, kill, holds, wayTo, wayIn, writeFileIn } = require("./running");
const programs = require("./programs");
const { wholePath } = require("./program");
const { tell } = require("./media");
const { writerOf } = require("./matroska");
const { stillGiven, asGiven } = require("./files");
const { kindOf, isHdr, toBt709 } = require("./hdr");
const { storedTable, storedName, toStored } = require("./videocolor");
const { statedSound, statedEnd, lastStands, heardOf, inWords, SIDES, sidesSaid, sideOf, placed, wideOf, AAC_KEEPS, aacKeeps, ownSide, lopsided, onTwoSides, HELD, Clock, TO_METER, asOne, soundEnd, readable, unsure, noDecoder } = require("./tracks");
const { fieldsFound, linesTurned, madeWhole } = require("./fields");

const { exe } = programs;

// Where package managers put it, for an agent or app whose PATH is short.
const KNOWN = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/snap/bin"];

const INSTALL = "brew install ffmpeg, sudo apt install ffmpeg or winget install ffmpeg";

// ffmpeg as a run looks for it and asks it its version (see programs.find()).
const FFMPEG = {
  name: "ffmpeg",
  variable: "FFMPEG_PATH",
  args: ["-version"],
  answers: (stdout) => /^ffmpeg version\b/m.test(stdout),
  names: [exe("ffmpeg")],
  known: KNOWN,
  none: `easycaptionkit needs ffmpeg, and none was found. Install it (${INSTALL}) or set FFMPEG_PATH to one.`,
  advice: {
    variable: `Set FFMPEG_PATH to an ffmpeg that runs, or unset it and install one (${INSTALL}).`,
    found: `Install ffmpeg (${INSTALL}) or set FFMPEG_PATH to an ffmpeg that runs.`,
    late: "Run easycaptionkit again.",
  },
};

// ffprobe, which sits next to ffmpeg in every package: the one next to the
// ffmpeg at `ffmpeg`, when that is not ffmpeg's own file, else as ffmpeg is
// looked for.
const FFPROBE = (ffmpeg) => ({
  name: "ffprobe",
  variable: "FFPROBE_PATH",
  args: ["-version"],
  answers: (stdout) => /^ffprobe version\b/m.test(stdout),
  names: [exe("ffprobe")],
  known: KNOWN,
  first: () => (ffmpeg ? [{ file: path.join(path.dirname(ffmpeg), exe("ffprobe")), name: "ffprobe", where: `next to ${ffmpeg}`, next: true }].filter((place) => place.file !== ffmpeg) : []),
  none: `easycaptionkit needs ffprobe, and none was found ${ffmpeg ? `next to ${ffmpeg} or ` : ""}in a folder your PATH gives as a whole path. Install ffmpeg, which comes with ffprobe (${INSTALL}), or set FFPROBE_PATH to one.`,
  advice: {
    variable: `Set FFPROBE_PATH to an ffprobe that runs, or unset it and install ffmpeg, which comes with ffprobe (${INSTALL}).`,
    next: "Set FFPROBE_PATH to an ffprobe that runs.",
    found: `Install ffmpeg, which comes with ffprobe (${INSTALL}), or set FFPROBE_PATH to an ffprobe that runs.`,
    late: "Run easycaptionkit again.",
  },
});

// ffmpeg and ffprobe, each found and asked its version before any work,
// as { ffmpeg, ffprobe, version, places }: their files, what ffmpeg said,
// which capabilities() reads, and where each was found, for the words of
// a later failure. ffprobe is looked for next to the ffmpeg that answered.
// A program that cannot be started or does not answer as itself stops the
// run there, as programs.find() says, ffmpeg's first.
async function ready(limit = programs.LIMIT) {
  const ffmpeg = await programs.find(FFMPEG, limit);
  const ffprobe = await programs.find(FFPROBE(ffmpeg.file), limit);
  return { ffmpeg: ffmpeg.file, ffprobe: ffprobe.file, version: ffmpeg.stdout, places: { ffmpeg: ffmpeg.place, ffprobe: ffprobe.place } };
}

// ffprobe alone, for a run that reads a video and starts no ffmpeg: found
// and asked as ready() does, next to the ffmpeg the run would take, which
// is not run, so nothing at ffmpeg's path stops it. A relative path in
// FFMPEG_PATH is refused, as ready() refuses it, where that is how ffprobe
// is found: another ffprobe was taken there without a word.
async function readyProbe(limit = programs.LIMIT) {
  if (!process.env.FFPROBE_PATH) programs.wholeSetting(FFMPEG, "easycaptionkit needs ffprobe, which it looks for next to ffmpeg");
  const ffprobe = await programs.find(FFPROBE(programs.locate(FFMPEG)), limit);
  return { ffprobe: ffprobe.file, places: { ffprobe: ffprobe.place } };
}

// What ffmpeg prints once it has given up, after the lines that say why:
// how it stopped, which says nothing of the cause. ffmpeg 4.4 ends with
// the first ones and the bare text of the error, as "Invalid argument",
// ffmpeg 7 and newer with the others, and ffmpeg 8 says last that its
// encoder never opened and that it wrote nothing, after a filter that
// could not start, or that filtering failed, after the scaler said which
// frame it could not convert. ffmpeg 6.1 says it could not start a simple
// filtergraph, the one -vf gives, after the line that names the option
// its filter refused. Every version says it could not split its arguments
// after the line that names an option it does not know, as 9.0 does of
// -vsync.
const CLOSING = [
  /^Error splitting the argument list\b/,
  /^Could not open encoder before EOF/,
  /^Error while filtering\b/,
  /^Nothing was written into output file/,
  /^Conversion failed!?$/,
  /^Error while processing the decoded data/,
  /^Failed to inject frame into filter network/,
  /^Error reinitializing filters!?$/,
  /^Error initializing complex filters\.?$/,
  /^Error opening filters!?$/,
  /^Exiting normally/,
  /^Error initializing a simple filtergraph$/,
  /^(?:Invalid argument|Operation not permitted|Cannot allocate memory|Invalid data found when processing input|Unknown error occurred)$/,
  /^Error opening (?:input|output) files?\b/,
  /^Error selecting an encoder$/,
  /^Error closing file\b/,
  /^Error muxing a packet$/,
  /^Task finished with error code/,
  /^Terminating thread with return code/,
  /^Error initializing filters$/,
  /^Error : /,
];
// The words of a line that says what went wrong, as ffmpeg 8's "Impossible
// to convert between the formats supported by" two filters.
const WRONG = /error|\b(?:invalid|unable|cannot|can't|could not|couldn't|failed|not found|no such|unknown|unrecognized|not supported|impossible|denied|no space|refused|undefined)\b/i;
// The signals a program ends by when it crashes.
const CRASHES = new Set(["SIGSEGV", "SIGBUS", "SIGILL", "SIGABRT", "SIGFPE"]);

// Why ffmpeg or ffprobe failed, as words that follow "could not ...: ".
// By a signal: which one, and for SIGKILL, which the system sends a
// program when memory runs out, as on a machine running many jobs, what
// to do: fewer jobs at once, and a smaller video, but for a call that
// reads none (`video` false). Else the last line it printed that names
// what went wrong, without the closing lines and the "[name @ 0x...]" that
// starts a line, as "Error applying option 'color_primaries' to filter
// 'setparams'" in the place of ffmpeg's last line, "Error : Invalid
// argument". ffmpeg itself takes SIGTERM and SIGINT, ends with code 255,
// and says so only at a level -loglevel error leaves out: code 255 with
// nothing said is that. The lines are ffmpeg's own (ownLines()), and where
// none of those tells, any, as a library's in it.
function whyFailed({ code, signal, stderr, own }, who = "it", { video = true } = {}) {
  if (signal === "SIGKILL") return `${who} was stopped by SIGKILL, as the system stops a program when memory runs out. Run again with fewer jobs at once${video ? ", or with a smaller video" : ""}`;
  if (signal) return CRASHES.has(signal) ? `${who} crashed (${signal})` : `${who} was stopped by ${signal}`;
  const linesOf = (text) =>
    String(text || "")
      .split(/\r?\n|\r/)
      .filter((line) => line.trim() && !/^\s/.test(line))
      .map((line) => line.replace(/^(?:\[[^\]]*\]\s*)+/, "").trim())
      .filter(Boolean);
  const told = (lines) => {
    const telling = lines.filter((line) => !CLOSING.some((closing) => closing.test(line)));
    return telling.filter((line) => WRONG.test(line)).pop() || telling.pop();
  };
  const lines = linesOf(stderr);
  const said = told(linesOf(own)) || told(lines);
  if (said) return said;
  if (code === 255) return `${who} ended with code 255, as ffmpeg does when a signal such as SIGTERM or SIGINT stops it`;
  return lines.pop() || `${who} ended with code ${code} and said nothing`;
}

// ffmpeg 4.4 to 7 hold the path of a picture their image2 muxer writes in
// 1024 bytes, and cut a longer one there. Measured with frameAt, which
// writes with -update 1: ffmpeg 4.4.2 wrote a frame meant for a path of
// 1024 bytes as zone-frame.pn and one meant for 1033 bytes as zone, each
// the first 1023 bytes of its path, another name in the same folder, and
// one meant for a path of 1100 bytes, cut inside a folder's name, into the
// folder above as a file of that cut name, each ending with 0, where 8.0.1
// and 9.0.2 wrote each whole. Every picture the kit has ffmpeg write goes
// through image2 into the run's work folder, which is in the out folder:
// the frames frameAt takes for sheet.png and safe-zones.png, and the two
// plainPictures makes without Chrome. So a run into an out folder of 1000
// or 1100 bytes failed on 4.4.2 at its end, as ffmpeg "found none there",
// and left a file of a cut name in the out folder, or two folders above
// it. Such a picture, named in more than PICTURE_PATH_MOST bytes, goes to
// ffmpeg as ./<name>, with ffmpeg started in its folder, which stands on no
// command line: the same file whatever the version. ffmpeg itself is
// started by its whole path, as the run found it (programs.js), so no
// program in that folder is taken for it. No version cut the path of a video it read or
// wrote, as captioned.mp4 at 1114 bytes, which mov and mp4 open through
// ffmpeg's own reader of files, and the frames and the caption states
// ffmpeg reads go by their names from the work folder already.
const PICTURE_PATH_MOST = 1023;

// The arguments ffmpeg is given for `args`, and the folder it starts in:
// `cwd`, or the folder of a picture that goes by its name. The kit names
// each picture it writes, after -update 1, by its whole path, which goes
// as it is where it takes at most PICTURE_PATH_MOST bytes, and else as
// ./<name>, one of the kit's own, ffmpeg started in the picture's folder:
// the work folder, which plainPictures starts ffmpeg in anyway, to read the
// frames there by their names. In a folder the run holds (running.js) every
// file goes so, read or written, as run() starts ffmpeg in that very folder.
function forFfmpeg(args, cwd) {
  const at = args.indexOf("-update") + 2;
  const folder = at < 2 ? cwd : path.dirname(args[at]);
  if (folder && holds(folder)) return { args: args.map((arg) => (path.dirname(arg) === folder ? `./${path.basename(arg)}` : arg)), cwd: folder };
  if (at < 2 || Buffer.byteLength(args[at]) <= PICTURE_PATH_MOST) return { args, cwd };
  return { args: args.map((arg, i) => (i === at ? `./${path.basename(arg)}` : arg)), cwd: path.dirname(args[at]) };
}

// ffmpeg and ffprobe are started with their colors on, as in a terminal of 16
// colors, whatever the environment asks for: every message they print at
// -loglevel warning or error then starts with a color's code, and the
// "[name @ 0x...] " before one has a color of its own. In a word of a file's or
// in a name they print the escape character of such a code as a ?, so a line
// break there starts a line with no code. That line was read as one of ffmpeg's
// own, and "File 'x' already exists. Exiting." in it had a picture that was
// made refused.
const COLOR = /\x1b\[[\d;]*m/g;
const COLORED = /^(?:\x1b\[0m)?\x1b\[\d;3\dm/m;
const MESSAGE = /^(?:\x1b\[0m)?(?:(?:\x1b\[\d;3\dm\[[^\x1b\]]*\] \x1b\[0m)+|\x1b\[\d;3\dm(?!\[))/;
function inColor(env) {
  const colored = { ...env, AV_LOG_FORCE_COLOR: "1", TERM: "dumb" };
  for (const name of ["AV_LOG_FORCE_NOCOLOR", "AV_LOG_FORCE_256COLOR", "NO_COLOR"]) delete colored[name];
  return colored;
}
const plain = (said) => said.replace(COLOR, "");

// The lines of ffmpeg's own in what it printed, `said`, without their colors,
// for the files it was given by `names`: a line break in one of these, which it
// prints as it is, stands as the ? it prints for other control characters, so
// that the message that names the file is one line. With no color in what it
// printed, as from a program in ffmpeg's place, all lines that start at the
// left edge.
const BREAK = /\r\n|[\n\r\u2028\u2029]/;
function ownLines(said, names) {
  const own = COLORED.test(said) ? MESSAGE : /^\S/;
  let text = said;
  for (const name of names) {
    const printed = name.replace(/[\x01-\x07\x0e-\x1f]/g, "?");
    if (BREAK.test(name)) text = text.split(printed).join(printed.replace(/[\n\r\u2028\u2029]/g, "?"));
  }
  return text.split(BREAK).filter((line) => own.test(line)).map(plain).join("\n");
}

// Runs a program to its end, in the folder `cwd` when given, or in the
// folder of a picture it writes, which forFfmpeg names, with PATH's
// absolute folders alone on its PATH (program.js wholePath). `stderr` is what
// it printed without its colors, and `own` the lines of it that are its own. A
// run that prints nothing for `quiet` ms is stopped, so a stuck ffmpeg is an
// error, not a hang, unless what `busy` gives, as the size and the time of
// the file it writes, changed in that time: ffmpeg prints nothing while it
// writes a whole MP4 again to move its index to the front. With `binary`,
// stdout is the bytes it wrote, not text. The programs are the ones a run
// checked before any work, so one that cannot be started now says what
// the system said, or that the folder it was to run in is gone, never the
// system's code alone: Node throws some of those errors at once and gives
// the others a moment later.
function run(binary, given, { quiet = 120_000, onStdout = null, cwd: asked = undefined, busy = null, binary: bytes = false } = {}) {
  const { args, cwd } = forFfmpeg(given, asked);
  return new Promise((resolve, reject) => {
    const failed = (err) => {
      if (!/^spawn\b/.test(err.syscall || "")) return err;
      // A start that fails for want of the folder it runs in is no fault of
      // the program's.
      if (cwd && !programs.enterable(cwd)) return new Error(`${path.basename(binary)} could not be started in ${cwd}, a folder that is not there any more or may not be entered`);
      return programs.startFailure(binary, err);
    };
    let child;
    try {
      child = track(spawn(binary, args, { stdio: ["ignore", "pipe", "pipe"], cwd: cwd && wayIn(cwd), env: inColor(wholePath(process.env)) }));
    } catch (err) {
      reject(failed(err));
      return;
    }
    let stdout = "";
    const chunks = [];
    let said = "";
    let timer = null;
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(failed(err));
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, stdout: bytes ? Buffer.concat(chunks) : stdout, stderr: plain(said), own: ownLines(said, args.filter((_, i) => args[i - 1] === "-i")) });
    });
    // With no file descriptor left for them Node makes no pipes, and says
    // why a moment later.
    if (!child.stdout || !child.stderr) return;
    const arm = () => {
      clearTimeout(timer);
      const before = busy ? busy() : null;
      timer = setTimeout(() => {
        if (busy && busy() !== before) return arm();
        kill(child);
        reject(new Error(`${path.basename(binary)} stopped answering for ${Math.round(quiet / 1000)} s and was stopped`));
      }, quiet);
      timer.unref();
    };
    arm();
    child.stdout.on("data", (d) => {
      arm();
      if (onStdout) onStdout(String(d));
      else if (bytes) chunks.push(d);
      else stdout += d;
    });
    child.stderr.on("data", (d) => {
      arm();
      said = (said + d).slice(-40_000);
    });
  });
}

// Runs ffmpeg for the one file it writes, the last of `args`, and gives what
// run() does. A file the run wrote there before goes first, as the pictures of
// a Chrome that stopped halfway do, and -n writes over none that comes there
// after that, nor through a link to one, as others can put in the work folder
// where they may write in it too. ffmpeg 8 ends with code 0 where it stops for
// that, so its words tell.
const THERE = /^File '.*' already exists\. Exiting\.$/m;
async function runToFile(binary, args, options = {}) {
  fs.rmSync(wayTo(path.resolve(options.cwd || "", args[args.length - 1])), { force: true });
  const result = await run(binary, ["-hide_banner", "-nostdin", "-n", "-loglevel", "error", ...args], options);
  return result.code === 0 && THERE.test(result.own) ? { ...result, code: 1 } : result;
}

// ─── what the video is ────────────────────────────────────────────────────

// The arguments that open a video, { file, format, skip }, in every start of
// ffprobe and ffmpeg: the kind it was told as (media.js tell()), so that
// they read it with that one demuxer and open no other file, whatever its
// name or its contents say and whatever is put in its place meanwhile; the
// bytes every read passes before it, as the tags at its start; and its
// whole path, as they read a name like take1:final.mp4 as a protocol and
// its path.
const opening = ({ file, format, skip = 0 }) => [...(skip ? ["-skip_initial_bytes", String(skip)] : []), "-f", format, "-i", path.resolve(file)];

// The kind of the one video the run writes itself, captioned.mp4.
const OWN = { format: "mov", skip: 0 };

function ratio(text) {
  const m = /^(\d+(?:\.\d+)?)[:/](\d+(?:\.\d+)?)$/.exec(String(text || ""));
  if (!m) return NaN;
  const d = Number(m[2]);
  return d ? Number(m[1]) / d : NaN;
}

// Seconds from a Matroska DURATION tag, 00:00:06.000000000; 0 for none. Of two
// the one with no language behind its name: a clip ffmpeg cuts from a film takes
// the film's DURATION-eng with it, as mkvmerge wrote it for years, and gets a
// DURATION of its own.
function tagSeconds(tags) {
  const [key] = Object.keys(tags || {}).filter((k) => /^DURATION(?:-\w+)?$/i.test(k)).sort((a, b) => a.length - b.length);
  const m = key ? /^(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/.exec(String(tags[key]).trim()) : null;
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
}

// Whether ffmpeg has no decoder for a sound track that ffprobe leaves open (unsure() in
// tracks.js). It ends at once where it has none, and at the track's first sound else.
// One it could not be asked of is taken as described.
async function undecodedIn(bins, input, { index }) {
  const tried = await run(bins.ffmpeg, ["-hide_banner", "-nostdin", "-loglevel", "error", ...opening(input), "-map", `0:${index}`, "-frames:a", "1", "-f", "null", "-"]).catch(() => null);
  return Boolean(tried) && noDecoder(tried.own);
}
// Such a track's form by the four letters the file has for it, else ffmpeg's name of it.
const formOf = (s) => (/^[\w-]{4}$/.test(s.codec_tag_string || "") ? s.codec_tag_string : /^(?:none|unknown)?$/.test(s.codec_name || "") ? "" : s.codec_name);

// The first video stream as it is shown: turned upright when the file says
// it is rotated, and with square pixels. Its frame rate, the length the
// file states (0 where it states none), color and sound. Its kind is told by
// its own first bytes before ffprobe opens it, and one of none is refused
// (media.js); `kind` is that of a video the run wrote, OWN, which ffprobe
// reads from that video's folder, as ffmpeg does (forFfmpeg).
async function probe(file, bins, kind = null) {
  const whole = path.resolve(file);
  const ask = async ({ format, skip }) => {
    const result = await run(bins.ffprobe, ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", "-show_chapters", ...opening({ file: whole, format, skip })], { quiet: 60_000, cwd: kind ? path.dirname(whole) : undefined });
    return { format, skip, result };
  };
  const { format, skip, result } = await ask(kind || (await asGiven(() => tell(file))));
  // What it read, or why it could not, is of the file the run knows (files.js):
  // one that is being written over reads as cut short.
  stillGiven();
  const { code, stdout } = result;
  if (code !== 0) {
    // An ffprobe that has no such demuxer, as none before ffmpeg 9 has the
    // one of an animated WebP. It says so before it writes anything, where
    // one that opened the file has started its JSON.
    if (!stdout && /^Unknown input format/m.test(result.own)) throw new Error(`Cannot read ${file}: this ffmpeg cannot read a file of its kind: it has no ${format} demuxer${format === "webp_anim" ? ", as ffmpeg 9 has" : ""}. Turn it into an MP4 first`);
    if (!result.signal && /Invalid data found|could not find codec|moov atom not found/i.test(result.own)) throw new Error(`Cannot read ${file}: ffmpeg does not know it as a video, or it is cut short`);
    throw new Error(`Cannot read ${file}: ${whyFailed(result, "ffprobe")}`);
  }
  let info;
  try {
    info = JSON.parse(stdout);
  } catch {
    throw new Error(`Cannot read ${file}: ffprobe gave no answer`);
  }
  const streams = info.streams || [];
  const video = streams.find((s) => s.codec_type === "video" && !(s.disposition && s.disposition.attached_pic));
  if (!video) throw new Error(`${file} has no video stream${streams.some((s) => s.codec_type === "audio") ? ", only sound" : ""}`);
  let rotation = 0;
  for (const side of video.side_data_list || []) if (side.rotation !== undefined) rotation = Number(side.rotation) || 0;
  // It is counted against the clock there, and with it in the older tag.
  let clockwise = -rotation;
  if (!rotation && video.tags && video.tags.rotate) rotation = clockwise = Number(video.tags.rotate) || 0;
  clockwise = linesTurned(video.side_data_list, clockwise);
  rotation = ((Math.round(rotation / 90) * 90) % 360 + 360) % 360;
  const sar = ratio(video.sample_aspect_ratio);
  const square = !(sar > 0) || Math.abs(sar - 1) < 0.01;
  // What a file hides at the edges of its picture, as an iPhone's Live Photo does,
  // ffmpeg cuts off by itself from 7.1 on, and its ffprobe names it from then on.
  const hidden = (video.side_data_list || []).find((side) => side.side_data_type === "Frame Cropping") || {};
  let width = Number(video.width) - (Number(hidden.crop_left) || 0) - (Number(hidden.crop_right) || 0);
  let height = Number(video.height) - (Number(hidden.crop_top) || 0) - (Number(hidden.crop_bottom) || 0);
  if (!square) width = Math.round(width * sar);
  if (rotation === 90 || rotation === 270) [width, height] = [height, width];
  const avg = ratio(video.avg_frame_rate);
  const base = ratio(video.r_frame_rate);
  // The stream's own rate when the average is that to a thousandth: in a
  // millisecond time base, as a WebM has, frames sit up to a millisecond
  // off the rate's grid, and the average comes out as 24.003.
  const fps = avg > 0 && avg < 1000 ? (base > 0 && base < 1000 && Math.abs(avg - base) / base < 0.001 ? base : avg) : base > 0 && base < 1000 ? base : 30;
  const start = Number(info.format && info.format.start_time);
  const fileStart = Number.isFinite(start) ? start : 0;
  // How long the picture runs by what the file states, from where the file
  // starts, which ffmpeg takes as 0: its own stream's length from where
  // that stream starts, as Matroska and WebM keep it in a DURATION tag, a
  // picture that starts after the sound too; else the file's, which is its
  // longest stream's, the sound's as often as the picture's.
  const own = Number(video.duration) > 0 ? Number(video.duration) : tagSeconds(video.tags);
  const streamStart = Number(video.start_time);
  const stated = own > 0 ? (Number.isFinite(streamStart) ? streamStart : fileStart) + own - fileStart : Number(info.format && info.format.duration) || 0;
  const duration = stated > 0 ? stated : 0;
  // Every sound track by its number in the file, counted from 1, and whether the file
  // has it on. One this ffmpeg has no decoder for is left out beside one it has: it can
  // only be copied, and only AAC is.
  const sounds = streams
    .filter((s) => s.codec_type === "audio")
    .map((s, n) => ({ index: s.index, track: n + 1, codec: s.codec_name || "", samples: /^(?:unknown)?$/.test(s.sample_fmt || "") ? null : s.sample_fmt, channels: Number(s.channels) || 0, rate: Number(s.sample_rate) || 0, layout: s.channel_layout || "", on: Boolean(s.disposition && s.disposition.default), language: (s.tags && s.tags.language) || "", form: formOf(s) }));
  for (const one of sounds) if (unsure(one)) one.undecoded = await undecodedIn(bins, { file: whole, format, skip }, one);
  const audio = sounds.some(readable) ? sounds.filter(readable) : sounds;
  const tb = /^(\d+)\/(\d+)$/.exec(video.time_base || "");
  const chapters = Array.isArray(info.chapters) ? info.chapters.length : 0;
  return {
    file: whole,
    name: file,
    // Its kind and what comes before it, for opening().
    format,
    skip,
    // The stream to caption by its number in the file: a cover picture
    // stored as a video stream can come before it.
    index: video.index,
    // The stream's time base, which every frame's time is a whole number of.
    timeBase: tb && Number(tb[1]) > 0 && Number(tb[2]) > 0 ? `${tb[1]}:${tb[2]}` : "",
    codec: video.codec_name || "",
    fieldOrder: video.field_order || "",
    stored: { width: Number(video.width), height: Number(video.height) },
    width,
    height,
    // The size written: H.264 in 4:2:0 needs even sides.
    out: { width: width - (width % 2), height: height - (height % 2) },
    rotation,
    clockwise,
    // Whether ffmpeg turns the picture, mirrors it or cuts its edges off by itself,
    // before any filter of the kit's (see burn()).
    moved: rotation !== 0 || (video.side_data_list || []).some((side) => side.rotation !== undefined || side.side_data_type === "Frame Cropping"),
    sar: square ? 1 : sar,
    pixFmt: video.pix_fmt || "",
    fps,
    // The stream's base rate, as ffmpeg writes it: 30/1, 30000/1001.
    baseRate: base > 0 && /^\d+\/\d+$/.test(video.r_frame_rate || "") ? video.r_frame_rate : "",
    duration,
    // Whether that length is the picture's own or the file's.
    statedBy: own > 0 ? "stream" : duration > 0 ? "file" : "",
    // The picture's own length and the file's as they stand there, 0 where
    // it has none, and the streams beside the picture that run in time (see
    // matroskaEnd()).
    own,
    whole: Number(info.format && info.format.duration) || 0,
    // Whether ffmpeg wrote the file with no DURATION of its picture, as it does
    // into a pipe. One with a language behind its name is an older film's.
    piped: format === "matroska" && !(video.tags && video.tags.DURATION) && /^Lavf/.test(writerOf(whole, skip)),
    beside: streams.filter((s) => s !== video && s.codec_type !== "attachment" && !(s.disposition && s.disposition.attached_pic)).map((s) => s.index),
    // Where the file starts, which ffmpeg takes as 0.
    start: fileStart,
    frames: Number(video.nb_frames) || Math.round(duration * fps),
    color: {
      range: video.color_range === "pc" ? "pc" : video.color_range === "tv" ? "tv" : "",
      space: video.color_space || "",
      transfer: video.color_transfer || "",
      primaries: video.color_primaries || "",
    },
    hdr: /smpte2084|arib-std-b67/.test(video.color_transfer || ""),
    audio,
    sounds,
    chapters,
    // What the captioned video leaves out: the file's own tags, other than
    // the ones every muxer writes, its cover picture, as yt-dlp
    // --embed-thumbnail and podcast tools store it, its other video tracks,
    // its subtitle and data tracks and the files attached to a Matroska
    // file, as its fonts. A chapter list is kept, and MP4 keeps it in a text
    // track of its own, which is no data track of the file's.
    left: {
      tags: Object.keys((info.format && info.format.tags) || {}).filter((key) => !/^(?:major_brand|minor_version|compatible_brands|encoder)$/i.test(key)),
      covers: streams.filter((st) => st.codec_type === "video" && st.disposition && st.disposition.attached_pic).length,
      videos: streams.filter((st) => st.codec_type === "video" && st !== video && !(st.disposition && st.disposition.attached_pic)).length,
      subtitles: streams.filter((st) => st.codec_type === "subtitle").length,
      data: streams.filter((st) => st.codec_type === "data" && !(chapters && st.codec_tag_string === "text")).length,
      attachments: streams.filter((st) => st.codec_type === "attachment").length,
      sounds: sounds.filter((one) => !audio.includes(one)).map(({ track, form }) => ({ track, form })),
    },
  };
}

// The video to caption: what probe says of it, and how long its picture
// and its sound run, read from the times of their packets, which ffprobe
// reads without decoding them, from the start ffmpeg takes as 0. The last
// frame runs as long as its packet says, as a screen recording that ends
// on a still screen holds its last frame for seconds, or as long as the
// video's frames do on average. A WebM a browser recorded (Chrome's
// MediaRecorder) states no length, and is as long as its frames and its
// sound run. A file cut short, as an interrupted download or copy leaves
// it, states the whole length, and so can a header written to claim more:
// where every stream, the sound too, ends more than half a second before
// it, the captions end where the last frame starts, which can be cut short
// itself. A note says so. A Matroska file or a WebM of a picture alone that
// is not cut short is as long as it states, its last frame standing to the
// end (matroskaEnd()). Elsewhere the picture runs to the length the
// file states for it, or further where its frames do, and where the sound
// runs on more than half a second past it, the captions go on to the end
// of the sound. { ...probe, duration, frames, times, picture: { start,
// end, last, stands, still, brief }, sound, soundPast, notes }: times are the
// frames', last is where the last frame starts, stands how long the file says
// it is shown, 0 where it does not say, still is matroskaEnd()'s, and brief the
// seconds it is given where the file leaves it none.
// A run that writes the video gives `sounds`, { asked, log }, and gets soundsOf()'s
// tracks beside them, with those captioned.mp4 has as its audio.
async function readVideo(file, bins, sounds = null) {
  const v = await probe(file, bins);
  if (sounds && sounds.asked) refuseTracks(v.sounds, sounds.asked, file);
  const { video: own, ends, spans, broken } = await packetsOf(v, bins);
  const notes = [];
  // A sound track that holds nothing, as a recorder that no sound came to
  // leaves one, is none.
  const there = v.audio.filter((a) => ends.has(a.index));
  // A picture that is one frame, as a cover, says nothing of where the sound ends.
  const shown = own.count > 1 && own.last ? own.last.pts + (own.last.dur > 0 ? own.last.dur : 0) - v.start : null;
  const chosen = sounds && v.audio.length ? await soundsOf(v, there, ends, bins, { ...sounds, shown, spans }) : null;
  if (!own.times.length) {
    if (v.duration > 0) return { ...v, ...chosen, times: new Float64Array(0), picture: { start: 0, end: v.duration, last: 0 }, sound: 0, soundPast: false, notes };
    throw new Error(`Cannot read ${file}: it states no length, and ffprobe found no times for its frames. Write it again with them, as ffmpeg -i <file> -c copy <new file> does, and caption that`);
  }
  const times = own.times.sort();
  const first = times[0];
  const lastStart = times[times.length - 1];
  const step = times.length > 1 ? (lastStart - first) / (times.length - 1) : 1 / v.fps;
  const zero = Math.min(v.start, first);
  // A recorder that names no rate says nothing of how long its last frame is shown, and
  // ffprobe gives it no length or makes up a thousandth of a second. It gets a step of the
  // video's, and where one was made up a tenth of a second at most (burn()): a player shows
  // no frame at the end of a silent video that stands for no time there.
  const brief = v.statedBy !== "stream" && times.length > 1 && step > 0.0015 && !(own.last.dur > 0.0015) ? (own.last.dur > 0 ? Math.min(step, 0.1) : step) : 0;
  const framesEnd = lastStart + (brief || (own.last.dur > 0 ? own.last.dur : step)) - zero;
  const { audio } = chosen || { audio: there };
  let sound = 0;
  for (const a of audio) sound = Math.max(sound, ends.get(a.index) - zero);
  // Every frame counts, the ones with no time too.
  const found = { ...v, audio, ...chosen, frames: Math.max(own.count, times.length), times: times.map((t) => t - zero), sound };
  const last = lastStart - zero;
  const { stated, still } = v.format === "matroska" ? matroskaEnd(v, { zero, framesEnd, broken, alone: !v.beside.some((i) => ends.has(i)) }) : { stated: v.duration, still: false };
  if (still) return { ...found, duration: stated, picture: { start: first - zero, end: stated, last, stands: Math.max(0, own.last.dur || 0), still }, soundPast: false, notes };
  if (stated > 0 && Math.max(framesEnd, sound) < stated - 0.5) {
    const cut = Math.max(last, step);
    notes.push(`The video says it is ${stated.toFixed(2)} s long, and its frames end at ${cut.toFixed(2)} s${sound > 0 ? ` and its sound at ${sound.toFixed(2)} s` : ""}, as in a file cut short by an interrupted download or copy, so the captions end there.`);
    return { ...found, duration: cut, picture: { start: first - zero, end: cut, last }, soundPast: false, notes };
  }
  // The length the file states for the picture itself, where its frames
  // end within half a second of it, the shorter of the two; else the
  // longer, as a still last frame a player holds to it, or frames that
  // run past what the header says.
  let end = framesEnd;
  if (v.statedBy === "stream") end = Math.abs(framesEnd - stated) <= 0.5 ? Math.min(framesEnd, stated) : Math.max(framesEnd, stated);
  const soundPast = sound > end + 0.5;
  // A browser's recording says nothing of that, and ffprobe makes up a length
  // for its last frame, often a thousandth of a second. ffmpeg -c copy gives
  // such a recording a rate, and a length that still ends with the start of
  // its last frame.
  const said = own.last.dur > 0 ? own.last.dur : 0;
  const stands = v.format === "matroska" && stated > 0 ? Math.min(said, Math.max(0, stated - last)) : said;
  if (!(v.duration > 0)) notes.push(`The video states no length, as a recording a browser saved often does, so its length was read from its frames: ${end.toFixed(2)} s.`);
  return { ...found, duration: soundPast ? sound : end, picture: { start: first - zero, end, last, stands, brief }, soundPast, notes };
}

// ─── its sound tracks ─────────────────────────────────────────────────────

// Refuses the sound tracks a run was told to take, `asked`, counted from 0, where
// the video has no such one, or this ffmpeg does not read it.
function refuseTracks(tracks, asked, file) {
  const past = asked.filter((n) => n >= tracks.length).map((n) => n + 1);
  if (past.length) throw new Error(`--sound-tracks asks for ${inWords(past)}, and ${file} has ${tracks.length > 1 ? `${tracks.length} sound tracks` : tracks.length ? "one sound track" : "no sound track"}`);
  const unread = asked.filter((n) => !readable(tracks[n])).map((n) => n + 1);
  if (unread.length) throw new Error(`--sound-tracks asks for ${inWords(unread)}, which this ffmpeg does not read in ${file}`);
}

// Which of a video's sound tracks captioned.mp4 has, of those that hold something,
// `there`: { audio, every, there, played, asked, levels, one, late, off }. `played` are the ones
// a player gives (tracks.js), or the ones asked for. One of them goes into the file as it is,
// and so do the others where none was asked for, as ever. Several are measured,
// `levels`, and one in which nothing is heard is left out where another is: those
// that are left go in as one, `one`, { tracks, seconds, gain }. The others stay `off`,
// their places in the file, wherever theirs says on, as ffmpeg writes no groups of
// tracks that stand for one another, and a player would give them all together. Of
// several, one whose times jump (`spans`) to long after where the picture (`shown`) and
// the others end is heard as far as those go, and `ends` says so from then on: `late`,
// { tracks, till }. A track heard on one side alone, or whose sides take each other
// away, has its `side`, and is written on both, as `one` where it is the only one.
async function soundsOf(v, there, ends, bins, { asked = null, shown = null, spans = new Map(), log = () => {} }) {
  const played = asked ? there.filter((a) => asked.includes(a.track - 1)) : playedOf(v, there);
  const rest = asked ? [] : there.filter((a) => !played.includes(a));
  let heard = played;
  let levels = null;
  let one = null;
  let late = null;
  if (played.length) {
    if (played.length > 1) log(`Listening to the video's ${played.length} sound tracks`);
    // On the clock ffmpeg gives the file, which starts at 0 where it starts.
    const past = soundEnd(played.map(({ index }) => {
      const { begin = 0, pause = 0 } = spans.get(index) || {};
      return { begin: begin - v.start, end: ends.get(index) - v.start, pause };
    }), shown);
    const till = (tracks) => Math.max(0, ...tracks.map((a) => ends.get(a.index) - v.start)) || v.duration;
    if (played.length > 1) {
      if (past.late.length) late = { tracks: past.late.map((n) => played[n].track), till: past.end };
      for (const n of past.late) ends.set(played[n].index, past.end + v.start);
      await findSides(v, played, till(played), bins);
      const said = await loudnessOf(v, played, till(played), bins);
      levels = said.levels;
      if (levels.some((level) => level !== null)) heard = played.filter((_, n) => levels[n] !== null);
      // Added as they are they can go over full scale: the sum's true peak goes
      // to 1 dB under it at most.
      if (heard.length > 1) one = { tracks: heard, seconds: till(heard), gain: Math.min(0, -1 - said.peak) };
      // One track whose times jump is copied as it is, and nothing of it made anew.
    } else if (!past.late.length) await findSides(v, played, till(played), bins);
    if (heard.length === 1 && heard[0].side) one = { tracks: heard, seconds: till(heard), gain: 0 };
  }
  const audio = there.filter((a) => heard.includes(a) || rest.includes(a));
  const written = one ? [null, ...rest] : audio;
  return { audio, every: v.audio, there, played, asked, levels, one, late, off: written.map((a, i) => (a && a.on && !heard.includes(a) ? i : -1)).filter((i) => i >= 0) };
}

// Gives each of some sound tracks of two channels its `side`, where it is on one of the two
// alone or they take each other away (tracks.js sideOf()), and says of a left and a right
// one that they belong on `both` where one of them holds next to nothing (lopsided()), over
// the first `seconds`. No reading that fails stops a run for it: such a track is heard as
// it is.
async function findSides(v, tracks, seconds, bins) {
  const loud = tracks.map(() => NaN);
  for (const [n, a] of tracks.entries()) {
    const own = ownSide(a, tracks);
    if (!own && wideOf(a) !== 2) continue;
    stillGiven();
    const result = await run(bins.ffmpeg, ["-hide_banner", "-nostdin", "-loglevel", "info", "-nostats", "-progress", "pipe:1", ...opening(v), "-map", `0:${a.index}`, "-af", [placed(a), `atrim=end=${seconds.toFixed(6)}`, own && onTwoSides({ channels: 1 }), SIDES].filter(Boolean).join(","), "-f", "null", "-"], { onStdout: () => {} });
    stillGiven();
    const levels = result.code === 0 ? sidesSaid(result.stderr) : [];
    if (levels.length === 4 && own) loud[n] = levels[0];
    else if (levels.length === 4) a.side = sideOf(levels);
  }
  for (const a of lopsided(tracks, loud)) a.both = true;
}

// What the index of an MP4 or a MOV says of its tracks, as one of the readers of
// tracks.js takes it from there, or null.
function indexSays(reader, v) {
  let fd = null;
  try {
    fd = fs.openSync(v.file, "r");
    return reader(fd);
  } catch {
    // Read as one that says nothing.
    return null;
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

// The ones of `there` a player gives together, by what the index of an MP4 or a MOV
// says. Any other kind of file says at most which one is meant, and gives that one,
// or the first.
function playedOf(v, there) {
  const stated = v.format === "mov" && v.sounds.length > 1 ? indexSays(statedSound, v) : null;
  const says = stated && stated.length === v.sounds.length ? ({ track }) => stated[track - 1] : ({ on }) => ({ on, group: 1 });
  return heardOf(there, there.map(says)).map((n) => there[n]);
}

// asOne()'s graph with each track read from an input of its own, the file opened
// once more for each from the input number `first` on: { inputs, from, graph }, with
// the input of each. From one input ffmpeg holds all it reads of the picture and of
// the other tracks until a track that begins late has its first sound: 7.8 GB for a
// voice 28 minutes into a video, where this took 0.9. Any other kind of file is read
// from the one input: of an MPEG-TS, ffmpeg counts an input's times from the first of
// the streams it reads there, and each track would begin at 0.
function oneSound(v, { tracks, seconds }, first) {
  const apart = v.format === "mov" || v.format === "matroska";
  const from = tracks.map((_, n) => (apart ? first + n : 0));
  const graph = asOne(tracks, { seconds, inputs: from });
  return { inputs: apart ? tracks.flatMap(() => opening(v)) : [], from, graph };
}

// How loud each of several sound tracks is in the video, in LUFS, null for one in which
// nothing is heard, and the true peak of them as one, in dBTP, over their first `seconds`:
// { levels, peak }, from one pass over the file.
async function loudnessOf(v, tracks, seconds, bins) {
  const { inputs, from, graph } = oneSound(v, { tracks, seconds }, 0);
  const meters = [
    `${graph};[one]ebur128=framelog=verbose:peak=true[sum]`,
    ...tracks.map((a, n) => `[${from[n]}:${a.index}]${[placed(a), `atrim=end=${seconds.toFixed(6)}`, onTwoSides({ ...a, side: null, own: ownSide({ ...a, both: false }, tracks) }), TO_METER, "ebur128=framelog=verbose"].filter(Boolean).join(",")}[m${n}]`),
  ].join(";");
  const maps = ["sum", ...tracks.map((_, n) => `m${n}`)].flatMap((name) => ["-map", `[${name}]`]);
  stillGiven();
  // It tells its progress, so that a long one is not taken for a stuck one.
  const result = await run(bins.ffmpeg, ["-hide_banner", "-nostdin", "-loglevel", "info", "-nostats", "-progress", "pipe:1", ...(inputs.length ? inputs : opening(v)), "-filter_complex", meters, ...maps, "-f", "null", "-"], { onStdout: () => {} });
  stillGiven();
  if (result.code !== 0) throw new Error(`ffmpeg could not listen to the sound tracks of ${path.basename(v.name)}: ${whyFailed(result)}`);
  // Each meter says its own at the end, under its name, which has its place in
  // the graph: the sum's stands first. ffmpeg 4.4 sets the graph up twice, and the
  // meters of the first say theirs before, of nothing. On Windows a line ends with a
  // \r too.
  const last = new Map([...result.stderr.replace(/\r/g, "").matchAll(/^\[Parsed_ebur128_(\d+) @ [^\]\n]*\] Summary:\n((?: .*\n|\n)*)/gm)].map((m) => [Number(m[1]), m[2]]));
  const said = [...last].sort((a, b) => a[0] - b[0]).map(([, text]) => text);
  if (said.length !== tracks.length + 1) throw new Error(`ffmpeg could not listen to the sound tracks of ${path.basename(v.name)}: its meter said nothing`);
  // Of silence it says -inf, or a number at the foot of its scale.
  const number = (text, name) => Number((new RegExp(`${name}:\\s*(-?\\d[\\d.]*)`).exec(text) || [0, -Infinity])[1]);
  const [sum, ...each] = said;
  return { levels: each.map((text) => (number(text, "I") > -70 ? number(text, "I") : null)), peak: number(sum, "Peak") };
}

// Where a Matroska file or a WebM says that its picture ends, from the start
// ffmpeg takes as 0, and whether its last frame is `still` there: { stated,
// still }. A stream's DURATION tag is the second it ends at, counted from the
// file's 0, as ffmpeg writes it, or how long it runs from its first frame, as
// mkvmerge does, which differs where the picture starts late: the one its
// frames end closer to is meant. The file's own length counts from 0 as well.
//
// A file with a picture alone that states a length more than half a second
// past its frames, and that ffprobe read to its end, is as long as it says: a
// web app writes the length of a screen recording in once it is over, where
// the browser wrote a frame only when the screen changed, and nothing says how
// long the last of them stands. Not so a file that is broken (packetsOf()), one
// ffmpeg wrote into a pipe, as what makes a clip on a server may have it do, as
// it leaves the length of the film it read in there, however short a part of it
// the clip is, and one that states over STILL_MOST more, as a wrong header can
// state days. A tag that says more than the whole file does is such a film's too.
const STILL_MOST = 3600;
function matroskaEnd(v, { zero, framesEnd, broken, alone }) {
  const near = (ends) => ends.reduce((best, end) => (Math.abs(framesEnd - end) < Math.abs(framesEnd - best) ? end : best));
  const file = v.whole > 0 ? v.whole - Math.max(0, zero) : 0;
  const tag = v.own > 0 ? near([v.own - Math.max(0, zero), v.duration]) : file;
  const stated = file > 0 && tag > file + 0.5 ? file : tag;
  const still = alone && !v.piped && !broken && stated > framesEnd + 0.5 && stated <= framesEnd + STILL_MOST;
  return { stated, still };
}

// What a program prints, handed to `take` a line at a time as it comes,
// so nothing keeps the whole of it: an onStdout for run, and an end that
// hands over a last line with no line break after it.
function byLine(take) {
  let rest = "";
  return {
    onStdout(text) {
      const lines = (rest + text).split("\n");
      rest = lines.pop();
      for (const line of lines) take(line);
    },
    end() {
      if (rest) take(rest);
      rest = "";
    },
  };
}

// Numbers kept as they come, eight bytes each, in a typed array that
// grows: a ten-hour video has two million frames.
function numbers() {
  let kept = new Float64Array(4096);
  let n = 0;
  return {
    push(value) {
      if (n === kept.length) {
        const more = new Float64Array(n * 2);
        more.set(kept);
        kept = more;
      }
      kept[n++] = value;
    },
    done: () => kept.slice(0, n),
  };
}

// The packets of a video, probe()'s, read without decoding them, as ffmpeg
// shows and plays them, a line of ffprobe's at a time, so a long video
// takes no more than its frames' times: of its video stream, the times of
// its packets, in seconds, how many it has with a time and without, and
// its last packet's time and length, NaN where it gives none; of every
// other stream that holds any, where its last packet ends, -Infinity where
// none of them has a time to be shown at, where its first one begins, and
// the longest time from the start of one to that of the next; and whether
// the file is `broken`, one that ffprobe's reader of Matroska says anything
// of, as it does of a file cut off anywhere and of one whose bytes go wrong
// part way, and of no whole one. { video: { times, count, last: { pts, dur } },
// ends: Map(stream index => seconds), spans: Map(stream index => { begin,
// pause }), broken }. A packet an MP4's edit
// list discards is left out: a cut made without encoding again, as ffmpeg
// -ss with -c copy and LosslessCut make it, keeps the frames from the
// keyframe before the cut, at times before 0, and no player shows them. A
// packet with no time to be shown at, as an AVI gives a B-frame's, has the
// time it is decoded at, which ffmpeg gives that frame too.
async function packetsOf(v, bins) {
  const times = numbers();
  let count = 0;
  let last = null;
  let tail = 0;
  let before = false;
  const ends = new Map();
  const spans = new Map();
  const clocks = new Map(v.audio.map(({ index, codec, rate }) => [index, new Clock({ codec, rate })]));
  const lines = byLine((line) => {
    const [stream, pts, dts, dur, flags] = line.split(",");
    if (!/^\d+$/.test(stream || "")) return;
    const i = Number(stream);
    if (i !== v.index && !ends.has(i)) ends.set(i, -Infinity);
    const hidden = /D/.test(flags || "");
    if (i === v.index && hidden) before = false;
    if (hidden) return;
    const t = Number.isFinite(parseFloat(pts)) ? parseFloat(pts) : parseFloat(dts);
    const length = parseFloat(dur);
    if (i === v.index) count++;
    if (!Number.isFinite(t)) return;
    if (i !== v.index) {
      ends.set(i, Math.max(ends.get(i), t + (length > 0 ? length : 0)));
      if (clocks.has(i)) clocks.get(i).take(t, length);
      const { begin = t, at = t, pause = 0 } = spans.get(i) || {};
      spans.set(i, { begin, at: t, pause: Math.max(pause, t - at) });
    } else {
      times.push(t);
      tail = length;
      before = last !== null && t < last.pts;
      if (!before) last = { pts: t, dur: length };
    }
  });
  stillGiven();
  const result = await run(bins.ffprobe, ["-v", "error", "-show_entries", "packet=stream_index,pts_time,dts_time,duration_time,flags", "-of", "csv=p=0", ...opening(v)], { quiet: 120_000, onStdout: lines.onStdout });
  lines.end();
  stillGiven();
  if (result.code !== 0) throw new Error(`Cannot read the frames of ${path.basename(v.name)}: ${whyFailed(result, "ffprobe")}`);
  // How a sound track that lacks some of itself is kept beside the picture where it is
  // made anew.
  for (const a of v.audio) a.fill = clocks.get(a.index).fill();
  // What stands beside a packet of an MP4 or a MOV is not always how long its
  // picture is shown.
  if (last && v.format === "mov") last.dur = lastStands({ at: last.pts, own: last.dur, tail, before }, indexSays(statedEnd, v)) || last.dur;
  return { video: { times: times.done(), count, last }, ends, spans, broken: /^\[[^\]\n]*matroska,webm @ [^\]\n]+\] /m.test(result.own) };
}

// Every frame's time in the one video stream of a video the run wrote, in
// order, read from its packets without decoding them, a line at a time, from
// that video's folder, as probe() reads it.
async function frameTimes(file, bins) {
  const times = numbers();
  const lines = byLine((line) => {
    const t = parseFloat(line);
    if (Number.isFinite(t)) times.push(t);
  });
  const result = await run(bins.ffprobe, ["-v", "error", "-select_streams", "v:0", "-show_entries", "packet=pts_time", "-of", "csv=p=0", ...opening({ file, ...OWN })], { quiet: 120_000, onStdout: lines.onStdout, cwd: path.dirname(path.resolve(file)) });
  lines.end();
  if (result.code !== 0) throw new Error(`Cannot read the frames of ${path.basename(file)}: ${whyFailed(result, "ffprobe")}`);
  return times.done().sort();
}

// The frame rate frame times show, and whether it varies: frames that all
// come within a millisecond and a half of a steady beat do not vary, as in
// a millisecond time base; `stated` is the rate the stream gives, taken
// when the times agree with it to a thousandth.
function rateOf(times, stated = 0) {
  if (times.length < 2) return { fps: stated, variable: false };
  let low = Infinity;
  let high = -Infinity;
  for (let i = 1; i < times.length; i++) {
    const step = times[i] - times[i - 1];
    low = Math.min(low, step);
    high = Math.max(high, step);
  }
  const fps = (times.length - 1) / (times[times.length - 1] - times[0]);
  return { fps: stated > 0 && Math.abs(fps - stated) / stated < 0.001 ? stated : fps, variable: high - low > 0.0015 };
}

// The rate most of a video's frames come at, from their times.
function mostRate(v) {
  const steps = numbers();
  for (let i = 1; i < v.times.length; i++) if (v.times[i] - v.times[i - 1] > 0.0005) steps.push(v.times[i] - v.times[i - 1]);
  const sorted = steps.done().sort();
  return sorted.length ? 1 / sorted[Math.floor(sorted.length / 2)] : v.fps > 0 ? v.fps : 30;
}

// The steady rate to give a video, as ffmpeg writes a rate: its stream's
// base rate, where that is a usual rate from 24 to 60 and no less than the
// rate most of its frames come at. Else a usual rate of 24 or more: the
// first of 24, 25 and 30 that repeats each frame the same number of
// times, as 24 does for a still picture at 1 or 2 frames a second and 30
// at 10 or 15, or the nearest of 24, 25, 30, 50 and 60 at or above the
// rate most frames come at.
function steadyRate(v) {
  const most = mostRate(v);
  const base = ratio(v.baseRate);
  if (base >= 23.9 && base <= 60 && base >= most * 0.98) return { rate: v.baseRate, fps: base };
  const whole = [24, 25, 30].find((r) => most < 23.9 && Math.abs(r / most - Math.round(r / most)) < 0.01);
  const floor = Math.min(Math.max(most, 24), 60);
  const near = whole || [24, 25, 30, 50, 60].filter((r) => r >= floor * 0.98).reduce((best, r) => (Math.abs(Math.log(r / floor)) < Math.abs(Math.log(best / floor)) ? r : best));
  return { rate: String(near), fps: near };
}

// How many seconds to move a video's frames by before they go to a steady
// `fps` a second, each to the place nearest to it: 0, or up to a quarter of
// a place where they fall half way between two, as Matroska has them at 24
// a second beside AAC, whose lead is 21 ms. There a time rounded to a
// millisecond falls to either side, so one place would get two frames and
// drop one, and the next would show the one before again. `per` is how many
// of the video's frames a place has, or how often they stand alike to the
// places; uneven times stand to them in no way, and stay.
function nudgeOf(times, fps) {
  for (let per = 1; per <= 8; per++) {
    let [x, y] = [0, 0];
    // The angle is 0 half way between two places.
    for (const t of times) {
      const angle = 2 * Math.PI * per * (t * fps - 0.5);
      x += Math.cos(angle);
      y += Math.sin(angle);
    }
    if (Math.hypot(x, y) < 0.5 * times.length) continue;
    const off = Math.atan2(y, x) / (2 * Math.PI);
    return Math.abs(off) < 0.25 ? ((off > -1e-4 ? 0.25 : -0.25) - off) / (per * fps) : 0;
  }
  return 0;
}

// How late a caption can come or go on the video's own frames before the
// video is given more: a tenth of a second, a third of a spoken word.
const LATE = 0.1;

// Whether captioned.mp4 needs frames the video does not have. The captions
// show on the video's own frames, so where the video holds a frame long (a
// screen recording that writes a frame only when the picture changes, a
// still last frame), has few frames a second (a still picture over a
// podcast's sound), starts after its sound, or ends before it, a caption
// or a lit word that comes or goes there shows late, or on no frame at
// all. Where any does by more than a tenth of a second, the video gets
// frames at a steady rate: { rate, fps, nudge, lost, end, last, latest,
// captions, held, few, start, past, still }, with how many frames are left
// out as the next comes on the same place, latestOf's latest, how many
// captions would have come or gone late, the longest a frame held among
// them, the frames a second of a video whose frames all come at one low
// rate, whether a caption came before the picture starts or after it ends,
// and whether the last frame stands on to an end that nothing but the
// file's length tells (matroskaEnd()): ffmpeg would end the picture with
// that frame, so such a video gets the frames with no late caption too;
// else null. `states` are the caption states.
function fillFor(v, states) {
  const times = v.times || [];
  if (!times.length) return null;
  const { rate, fps } = steadyRate(v);
  // The first frame at or after t, as its index; past the last, the count.
  const at = (t) => {
    let lo = 0;
    let hi = times.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (times[mid] >= t - 0.0005) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  };
  const late = new Set();
  let held = 0;
  let start = false;
  let past = false;
  for (const s of states) {
    for (const t of [s.from, s.to]) {
      if (t >= v.duration - 0.001) continue;
      const i = at(t);
      // The frame it shows on: the next, or past the last none before the
      // picture ends, and none at all after it.
      const next = i < times.length ? times[i] : t < v.picture.end - 0.001 ? v.picture.end : Infinity;
      if (next - t <= LATE) continue;
      late.add(s.cue);
      if (i === 0) start = true;
      else if (next === Infinity) past = true;
      // The frame before holds to the next, or past the last to the end of the picture.
      else held = Math.max(held, next - times[i - 1]);
    }
  }
  const still = Boolean(v.picture.still);
  if (!late.size && !still) return null;
  // Frames that all come at one rate, each held as long as the others: a
  // video of few frames a second.
  const own = mostRate(v);
  const few = held > 0 && !rateOf(times).variable && held <= 1.5 / own ? round3(own) : 0;
  const nudge = nudgeOf(times, fps);
  const place = (t) => Math.floor((t + nudge) * fps + 0.5);
  const lost = times.reduce((n, t, i) => n + (i > 0 && place(t) === place(times[i - 1]) ? 1 : 0), 0);
  return { rate, fps, nudge, lost, end: v.duration, last: v.picture.last, latest: latestOf(v, fps, nudge, own), captions: late.size, held, few, start, past, still };
}

// The latest time a frame is given at a steady `fps` a second, the middle of
// the last place before the end, where the video's last frame would come
// after that place and be cut off with the end; else 0. A browser's recording
// has it so: its picture ends where its last screen starts, and that screen
// is what is left standing there. A video that has its last frame stand as
// long as its others do, at the `own` rate, says where it ends, and ends there.
function latestOf(v, fps, nudge, own) {
  if (!(v.picture.stands < 0.9 / own)) return 0;
  const places = Math.round(v.duration * fps);
  const place = Math.floor((v.picture.last + nudge) * fps + 0.5);
  return places > 0 && place >= places ? (places - 0.5) / fps : 0;
}

const round3 = (value) => Math.round(value * 1000) / 1000;

// ─── what this ffmpeg can do ──────────────────────────────────────────────

// What this ffmpeg can do: its version number, from what it said when
// ready() asked it, and its filters and encoders, each asked of it and
// read only once it ended well (see programs.probe()), so an ffmpeg that
// fails or is stopped when asked is said to, not taken for one with no
// H.264 encoder, no overlay filter or no libass.
async function capabilities(bins, version) {
  const asked = (args, what) => programs.probe(FFMPEG, bins.places.ffmpeg, ["-hide_banner", ...args], what);
  const [filters, encoders, setts] = await Promise.all([asked(["-filters"], "its filters"), asked(["-encoders"], "its encoders"), asked(["-h", "bsf=setts"], "about its setts filter")]);
  // 4.4 is the oldest ffmpeg the kit is tried on: Ubuntu 22.04's. A build
  // from git says no number and is newer.
  const v = /ffmpeg version n?(\d+)\.(\d+)/.exec(version);
  const atLeast = (major, minor) => !v || Number(v[1]) > major || (Number(v[1]) === major && Number(v[2]) >= minor);
  if (!atLeast(4, 4)) throw new Error(`ffmpeg 4.4 or newer is needed, and this one is ${v[1]}.${v[2]}. Install a newer one (brew install ffmpeg, or a static build) or set FFMPEG_PATH to it.`);
  const hasFilter = (name) => new RegExp(`^\\s*\\S+\\s+${name}\\s`, "m").test(filters);
  const hasEncoder = (name) => new RegExp(`^\\s*V\\S*\\s+${name}\\s`, "m").test(encoders);
  let encoder = null;
  // No B-frames: with them the file starts behind an edit list, and a tool
  // that reads frames without it is two frames off the captions' times.
  if (hasEncoder("libx264")) encoder = { name: "libx264", args: ["-c:v", "libx264", "-preset", "medium", "-crf", "18", "-profile:v", "high", "-bf", "0"] };
  else if (hasEncoder("h264_videotoolbox")) encoder = { name: "h264_videotoolbox", args: ["-c:v", "h264_videotoolbox", "-q:v", "65", "-profile:v", "high", "-bf", "0"] };
  else if (hasEncoder("libopenh264")) encoder = { name: "libopenh264", args: ["-c:v", "libopenh264", "-b:v", "12M"] };
  else if (hasEncoder("h264_mf")) encoder = { name: "h264_mf", args: ["-c:v", "h264_mf", "-b:v", "12M"] };
  // Whether x264 here writes 10 bits, which an HDR video needs to stay HDR.
  const tenBit = Boolean(encoder && encoder.name === "libx264" && /yuv420p10le/.test(await asked(["-h", "encoder=libx264"], "about its libx264")));
  const setparams = hasFilter("setparams");
  return {
    // -fps_mode came in 5.1, in the place of -vsync.
    fpsMode: atLeast(5, 1),
    // Whether it can be told how long a frame of the file it writes is shown: 4.4 cannot.
    setsLength: /^ +-duration /m.test(setts),
    // What leaves out a turn that the picture's frames alone name (see burn()). 6.1 builds
    // the filter graph again, whatever -reinit_filter says, at each frame that begins or
    // ceases to name one: with a turn of 0 given for the whole picture, every frame names that.
    noTurn: ["-noautorotate", ...(v && v[1] === "6" && v[2] === "1" ? ["-display_rotation", "0"] : [])],
    overlay: hasFilter("overlay"),
    libass: hasFilter("ass"),
    setparams,
    // The names setparams takes for each of its options.
    colorNames: setparams ? optionNames(await asked(["-h", "filter=setparams"], "about its setparams filter")) : {},
    encoder,
    tenBit,
    aac: /^\s*A\S*\s+aac\s/m.test(encoders),
  };
}

// The names each option of a filter takes, from its help: { option:
// Set(name) }. An option's line gives its type in angle brackets, and the
// names it takes follow it, each with its number.
function optionNames(help) {
  const names = {};
  let at = null;
  for (const line of String(help).split("\n")) {
    const option = /^\s+([\w-]+)\s+<\w+>/.exec(line);
    const constant = /^\s+(\S+)\s+-?\d+\s/.exec(line);
    if (option) names[option[1]] = at = new Set();
    else if (constant && at) at.add(constant[1]);
    else at = null;
  }
  return names;
}

// ─── the encode ───────────────────────────────────────────────────────────

// A path as an option's value inside a filter graph, escaped twice: for
// the option parser (backslash, quote and colon), then for the graph
// parser (backslash, quote, brackets, comma and semicolon), which takes
// the first escapes off again before the option parser sees the value.
// Both take the spaces, tabs and line breaks that are not escaped off the
// ends of a value, so a folder whose name ends in a space keeps it only
// when it is escaped for each. A backslash separates folders only on
// Windows; elsewhere it is a letter of a name, escaped like the others.
const filterPath = (p, platform = process.platform) =>
  (platform === "win32" ? String(p).replace(/\\/g, "/") : String(p))
    .replace(/[\\': \t\n\r]/g, "\\$&")
    .replace(/[\\'[\],; \t\n\r]/g, "\\$&");

// What the frames of a picture need to be whole ones, where it is interlaced, as a
// camcorder's or a TV channel's can be, each of them two fields of every other line, taken
// one after the other (fields.js); else null.
const twoFields = (v, bins) =>
  fieldsFound(v, async (how, level) => {
    const { stdout, stderr } = await run(bins.ffmpeg, ["-hide_banner", "-nostdin", "-nostats", "-loglevel", level, "-noautorotate", ...opening(v), "-map", `0:${v.index}`, ...how], { quiet: 60_000 });
    return `${stdout}\n${stderr}`;
  });

// What makes a whole picture of each frame of such a video, which captioned.mp4 holds.
const fieldsChain = (v) => (v.interlaced ? `${madeWhole(v.clockwise, { ...v.interlaced, scaled: () => (v.moved ? "" : `scale=${v.stored.width}:${v.stored.height}:interl=-1,`) })},` : "");

// The video's picture made ready for the captions: square pixels, an even
// size (H.264 in 4:2:0 needs one) and 4:2:0, in 8 bits, or 10 for HDR.
// ffmpeg has already turned a rotated video upright by then. A picture in
// full range, as some phones and screen recorders write it, stays in full
// range: ffmpeg 4.4 takes a full range 4:2:0 picture to TV range on its way
// to yuv420p while its tag goes on saying full range, and the video comes
// out pale. A picture stored as RGB is converted with the matrix the
// captions take, in TV range, where ffmpeg 4.4 took BT.601 whatever the
// size and said nothing, and a YCgCo one first with the colorspace filter,
// which no scaler converts it with. `color` is colorOf's. A scale to the size
// it has comes before the rest: it leaves a frame of that size as it is, and
// brings one of another size or pixel format to the first one's (see burn()).
// Where the picture loses the last column or row of an odd side, that is cut
// off before anything of it is converted: halved to 4:2:0 at the odd size its
// colors slide off beside its lines, and the colorspace filter takes no odd
// size.
function prepareChain(v, deep = false, color = colorOf(v)) {
  const odd = v.width !== v.out.width || v.height !== v.out.height;
  const kept = v.sar === 1 && !v.moved ? `${v.width}:${v.height}` : "";
  const before = kept && (color.recode || odd);
  // A picture's frames can name a turn of their own, see burn().
  const steps = v.moved ? [] : ["sidedata=mode=delete:type=DISPLAYMATRIX"];
  if (before) steps.push(`scale=${kept}`, ...(/^yuv/.test(v.pixFmt || "") ? [`format=${v.pixFmt}`] : []));
  if (odd && v.sar === 1) steps.push(`crop=${v.out.width}:${v.out.height}:0:0`);
  if (color.recode) steps.push(color.recode);
  const how = color.rgb ? `out_color_matrix=${color.matrix}:out_range=tv` : color.range === "pc" ? "in_range=pc:out_range=pc" : "";
  if (v.sar !== 1) steps.push(`scale=${v.out.width}:${v.out.height}${how ? `:${how}` : ""},setsar=1`);
  else {
    const scale = [before ? "" : kept, how].filter(Boolean).join(":");
    if (scale) steps.push(`scale=${scale}`);
  }
  steps.push(deep ? "format=yuv420p10le" : "format=yuv420p");
  return steps.join(",");
}

// The kind of colors a video has that the captions' own are turned into
// (videocolor.js): HDR, Display P3 or BT.2020, or null where they are those of
// BT.709 or near them.
const kindOfColors = (v) => kindOf({ primaries: v.color.primaries, transfer: v.color.transfer });

// The color tags ffmpeg 8's scaler converts a picture with, as ffprobe
// names them, found on ffmpeg 8.0 one value at a time. It converts no frame
// tagged otherwise to another pixel format: not a phone's full range, 4:2:2
// or 10 bits to the 4:2:0 the captions go on, and not captioned.mp4 to the
// JPEG or PNG of a picture. Primaries or a transfer ffprobe calls reserved,
// the log transfers log100 and log316 and such matrices as YCgCo and ICtCp
// are not among them. ffmpeg 4.4 converts them all.
const CONVERTED = {
  color_primaries: new Set(["bt709", "bt470m", "bt470bg", "smpte170m", "smpte240m", "film", "bt2020", "smpte428", "smpte431", "smpte432", "jedec-p22", "ebu3213"]),
  color_trc: new Set(["bt709", "bt470m", "bt470bg", "smpte170m", "smpte240m", "linear", "iec61966-2-4", "bt1361e", "iec61966-2-1", "bt2020-10", "bt2020-12", "smpte2084", "smpte428", "arib-std-b67"]),
  colorspace: new Set(["gbr", "bt709", "fcc", "bt470bg", "smpte170m", "smpte240m", "bt2020nc"]),
};

// The pixel formats that store a picture as RGB, its red, green and blue,
// rather than as luma and color differences: QuickTime Animation, PNG or
// FFV1 in a MOV or MKV, an animated PNG or GIF, libx264rgb and VP9's
// gbrp. ffprobe tags such a picture's matrix gbr, or names none.
const RGB_FORMATS = /^(?:[0a]?(?:rgb|bgr)|gbr|bayer_|x2(?:rgb|bgr)|pal8)/;

// What a picture in a pixel format holds, from the format's name: { rgb,
// bits, chroma }, whether it is RGB, the bits of each value, and how its
// color is sampled against its luma: 4:4:4, 4:2:2, 4:2:0, 4:1:1, 4:4:0 or
// 4:1:0, "" for gray. yuv444p12le is 12 bits and 4:4:4, p010le 10 bits
// and 4:2:0, nv12 8 bits and 4:2:0, y210le 10 bits and 4:2:2.
function pixelFormat(name) {
  const n = String(name || "");
  const rgb = RGB_FORMATS.test(n);
  let bits = 8;
  for (const pattern of [/^yuva?\d+p(\d+)(?:le|be)$/, /^(?:gray|ya)(\d+)(?:le|be)$/, /^gbra?p(\d+)(?:le|be)$/, /^x2(?:rgb|bgr)(\d+)(?:le|be)$/, /^p\d(\d\d)(?:le|be)?$/, /^y2(\d\d)(?:le|be)?$/]) {
    const m = pattern.exec(n);
    if (m) {
      bits = Number(m[1]);
      break;
    }
  }
  if (/^(?:v210|nv20|xv30|v30x)/.test(n)) bits = 10;
  if (/^xv36/.test(n)) bits = 12;
  if (/^(?:rgba?|bgra?)(?:48|64)/.test(n)) bits = 16;
  const chroma = rgb ? "4:4:4" : /^(?:gray|ya|mono)/.test(n) ? "" : /444|nv24|nv42|^p4\d\d|^xv|^v30x|^vuy|^ayuv|^uyva/.test(n) ? "4:4:4" : /422|nv16|nv20|^p2\d\d|^y2\d\d|^v210|^yuyv|^yvyu|^uyvy/.test(n) ? "4:2:2" : /440/.test(n) ? "4:4:0" : /411/.test(n) ? "4:1:1" : /410/.test(n) ? "4:1:0" : "4:2:0";
  return { rgb, bits, chroma };
}

// The matrices the colorspace filter converts a picture from, on 4.4 and
// 8, that no scaler converts it from: YCgCo.
const RECODED = new Set(["ycgco"]);

// The color matrix and range the captions are converted with, so a
// brand color lands on the same color in the video: the video's own, or
// what players assume for its size when it says nothing. `params` are the
// video's color tags for setparams, each by a name setparams takes
// (`names`, from capabilities): ffprobe names a value no standard gives,
// as 3, "reserved", which setparams does not take, and such a tag is not
// written. The matrix is always written, so captioned.mp4 says what it
// holds wherever it goes: the video's own, or where it names none, is
// stored as RGB or was converted, the one the captions were converted
// with. `retag` is for setparams first in a chain: a tag the scaler
// converts with is left as it is, and the others are unknown while the
// picture is worked on, or for a matrix the one the captions are
// converted with, until `params` gives them back where setparams takes
// their names. A matrix or a range the video does not name is the one
// the captions take there too: ffmpeg 7.1 and newer give the overlay's
// two pictures one matrix, and take a picture that names none for
// BT.601, so the captions of an HD video were converted to BT.601 where
// the chain has no scaler, and the video's own picture to BT.709 where it
// has one. A matrix tagged reserved is the one tag ffmpeg 8 does not
// let a frame carry into its filters at all, "Invalid color space", so
// `input` gives the video, as it is read, the matrix the captions are
// converted with in its place, by the name ffmpeg's -colorspace takes.
// `rgb` says the picture is stored as RGB and goes to the matrix the
// captions take in TV range, `recode` is the colorspace filter that takes
// a YCgCo one there first, and `kept` names a matrix ffmpeg converts no
// color into, which captioned.mp4 keeps, so the captions' colors are
// coded for another. `stand` is the matrix the captions take by the name
// ffmpeg gives it, and `header` the YCbCr Matrix line captions.ass gives
// players for the video: its own matrix and range where that is BT.601 or
// BT.709, named or taken for its size, else None, with which a player
// converts the colors of captions.ass with the video's own matrix.
function colorOf(v, names = {}) {
  const rgb = RGB_FORMATS.test(v.pixFmt || "") || v.color.space === "gbr";
  const space = rgb ? "" : v.color.space || "";
  // Where the matrix is not named: BT.2020 for BT.2020's colors or HDR,
  // else as players take it for the lines the picture is stored with, also
  // where it is turned as it is shown, or some of them are hidden.
  const usual = ({ height }) => (height >= 720 ? "bt709" : "bt601");
  const size = /bt2020/.test(v.color.primaries || "") || v.hdr ? "bt2020" : usual(v.stored || v);
  const matrix = rgb ? size : /bt2020/.test(space) ? "bt2020" : /bt709/.test(space) ? "bt709" : /smpte170m|bt470bg|bt601/.test(space) ? "bt601" : size;
  const range = !rgb && v.color.range === "pc" ? "pc" : "tv";
  const takes = (option, value) => Boolean(value) && value !== "unknown" && (names[option] && names[option].size ? names[option].has(value) : !/^reserved/.test(value));
  const stand = { bt709: "bt709", bt601: "smpte170m", bt2020: "bt2020nc" }[matrix];
  const odd = (option, value) => Boolean(value) && value !== "unknown" && !CONVERTED[option].has(value);
  const recoded = RECODED.has(space);
  const unnamed = !rgb && (!space || space === "unknown");
  // A player such as Chrome goes by the lines of a file that names the matrix
  // alone. Where captioned.mp4 has others than the video is stored with, by
  // which it would be read another way, it names the other two as well.
  const all = unnamed && size !== "bt2020" && usual(v.out || v) !== size;
  const params = [];
  // The colorspace filter tags what it converts BT.709: a primaries or a
  // transfer the video does not name goes back to unknown.
  for (const [option, value] of [["color_primaries", v.color.primaries], ["color_trc", v.color.transfer]]) {
    if (takes(option, value)) params.push(`${option}=${value}`);
    else if (all) params.push(`${option}=${stand}`);
    else if (recoded) params.push(`${option}=unknown`);
  }
  const kept = space && !recoded && odd("colorspace", space) && takes("colorspace", space) ? space : "";
  params.push(`colorspace=${kept || (takes("colorspace", space) && !recoded ? space : stand)}`);
  params.push(`range=${range}`);
  const retag = [odd("color_primaries", v.color.primaries) && "color_primaries=unknown", odd("color_trc", v.color.transfer) && "color_trc=unknown", (odd("colorspace", space) || unnamed) && `colorspace=${stand}`, !rgb && !v.color.range && `range=${range}`].filter(Boolean).join(":");
  const input = /^reserved/.test(space) ? ["-colorspace", stand] : [];
  // Only the matrix changes: the primaries and the transfer it is told are
  // the same on both sides, whatever the video's are.
  const recode = recoded ? `colorspace=iprimaries=bt709:itrc=bt709:ispace=${space}:irange=${range}:primaries=bt709:trc=bt709:space=${stand}:range=${range}` : "";
  const plain = !rgb && !recoded && !kept && matrix !== "bt2020" && !/^reserved/.test(space);
  const header = plain ? matrixLine(matrix, range) : "None";
  return { matrix, range, params: params.join(":"), retag, input, rgb, recode, kept, stand, header };
}

// A track whose channels no AAC holds by a number (tracks.js AAC_KEEPS) is brought to the
// nearest of those that have all of them: two at the sides are those behind there, and what
// the track has not is silent. Versions of ffmpeg choose differently out of a list of all.
// What goes before the encoder, as options of output `i`.
function forAac(a, i) {
  const said = (/channel_layout=(\S+)$/.exec(placed(a)) || [, a.layout || ""])[1];
  if (aacKeeps({ layout: said })) return [];
  const bass = /LFE|^\d+\.[1-9]/.test(said);
  const four = /^quad|^5\.0|^FL\+FR(?:\+FC)?\+(?:BL\+BR|SL\+SR)$/.test(said);
  const to = bass ? "5.1|7.1" : four ? "5.0" : /^3\.0\(back\)$|^FL\+FR\+BC$/.test(said) ? "4.0" : AAC_KEEPS.join("|");
  return [`-filter:a:${i}`, [placed(a), a.channels === 1 ? "pan=mono|c0=c0" : `aformat=channel_layouts=${to}`].filter(Boolean).join(",")];
}

// Each sound stream kept as it is where it is AAC, as Apple's players find no
// sound in an MP4 whose sound is an MP3,
// else made AAC at the same rate: { args, notes, tracks, inputs, graph }, with how each
// track was written, in the order they are, as { copied, from }, from the
// codec it had. Several that a player gives together are one, first, made by
// asOne() (`v.one`, soundsOf()), whose { tracks } are their numbers in the video.
// It is made from `inputs`, numbered from `first` on, by `graph`, which goes on the
// end of the picture's: beside one of its own, ffmpeg 8.0.1 stood still for good in
// one run of four.
//
// The coder of ffmpeg's AAC encoder is named. The one ffmpeg 9.1 takes by itself codes
// one frame for ever where a sound begins behind silence (its issue 25580), as a voice
// or a click does. ffmpeg 5 to 9.0 take this one by themselves.
function audioArgs(v, caps, first = 1) {
  const args = [];
  const notes = [];
  const tracks = [];
  const { one = null, off = [], asked = null } = v;
  let made = { inputs: [], graph: "" };
  if (one) {
    if (!caps.aac) throw new Error("The video's sound tracks play together, and this ffmpeg has no AAC encoder to write them as one. Give the number of one of them, as --sound-tracks 1");
    const { inputs, graph } = oneSound(v, one, first);
    // The two sides of a track added can go over full scale too, for a moment.
    const held = one.tracks.length === 1 && one.tracks[0].side !== "against" ? `,${HELD}` : "";
    made = { inputs, graph: `;${graph};[one]volume=${one.gain.toFixed(2)}dB${held}[sound]` };
    args.push("-map", "[sound]", "-c:a:0", "aac", "-aac_coder:a:0", "twoloop", "-b:a:0", "256k", "-disposition:a:0", "default");
    // Their language, where they all state the same: three letters and no more.
    const [language] = one.tracks.map((a) => a.language);
    if (/^[a-z]{3}$/.test(language) && one.tracks.every((a) => a.language === language)) args.push("-metadata:s:a:0", `language=${language}`);
    const numbers = one.tracks.map((a) => a.track);
    tracks.push({ copied: false, ...(numbers.length > 1 ? { tracks: numbers } : { from: one.tracks[0].codec, ...(asked ? { tracks: numbers } : {}) }) });
  }
  for (const a of one ? v.audio.filter((a) => !one.tracks.includes(a)) : v.audio) {
    const i = tracks.length;
    args.push("-map", `0:${a.index}`);
    if (a.codec === "aac") {
      // A copy passes over every packet until the first one marked as a key
      // one, and some files mark none of their sound.
      args.push(`-c:a:${i}`, "copy", `-copyinkf:a:${i}`);
      tracks.push({ copied: true, from: a.codec, ...(asked ? { tracks: [a.track] } : {}) });
    } else {
      if (!caps.aac) throw new Error(`The sound is ${a.codec}, of which only AAC is copied, and this ffmpeg has no AAC encoder to make it so`);
      const wide = wideOf(a);
      const bitrate = wide > 2 ? "384k" : wide === 1 ? "128k" : "192k";
      args.push(...forAac(a, i), `-c:a:${i}`, "aac", `-aac_coder:a:${i}`, "twoloop", `-b:a:${i}`, bitrate);
      notes.push(`${v.audio.length > 1 ? `Sound track ${a.track}` : "The sound"} (${a.codec}) was made AAC at ${bitrate}, at the same rate, ${a.codec === "mp3" ? "since QuickTime Player and an iPhone play no mp3 in an MP4" : "as only AAC is copied"}.`);
      tracks.push({ copied: false, from: a.codec, ...(asked ? { tracks: [a.track] } : {}) });
    }
  }
  for (const i of off) args.push(`-disposition:a:${i}`, "0");
  return { args, notes, tracks, ...made };
}

// The filter that draws an ASS file with libass: ffmpeg's ass filter, with
// libass's complex shaping, through HarfBuzz. The subtitles filter sets
// libass to its simple shaping, in which an Arabic letter takes its joined
// form only from a font that has the presentation forms, which Noto Kufi
// Arabic has not, so its letters come out as boxes, and Devanagari and
// Bengali letters join into no conjuncts.
const libassFilter = (ass, fontsDir = "") => `ass=filename=${filterPath(ass)}${fontsDir ? `:fontsdir=${filterPath(fontsDir)}` : ""}:shaping=complex`;

// The YCbCr Matrix line of an ASS file for a picture in the matrix (bt601,
// bt709 or bt2020) and range given: TV.709, PC.601. BT.2020 has no such
// name, and None has a player, or ffmpeg's ass filter, convert the colors
// with the picture's own matrix.
const matrixLine = (matrix, range) => (matrix === "bt2020" ? "None" : `${range === "pc" ? "PC" : "TV"}.${matrix === "bt709" ? "709" : "601"}`);

// Kr and Kb of each matrix, which give its luma and color differences.
const LUMA = { bt601: [0.299, 0.114], bt709: [0.2126, 0.0722], bt2020: [0.2627, 0.0593] };

// The color to give an ass filter that converts every color as BT.601
// does, for `hex` to come out as it is coded in `matrix`: { hex, shown },
// shown being the color the video then shows. That is `hex` itself, but
// for a color whose coding in `matrix` would need one past what RGB
// holds, as a pure green on an HD video would, which comes out duller.
function as601(hex, matrix) {
  const code = (c, [kr, kb]) => {
    const y = kr * c[0] + (1 - kr - kb) * c[1] + kb * c[2];
    return [y, (c[2] - y) / (2 * (1 - kb)), (c[0] - y) / (2 * (1 - kr))];
  };
  const decode = ([y, u, v], [kr, kb]) => {
    const r = y + 2 * (1 - kr) * v;
    const b = y + 2 * (1 - kb) * u;
    return [r, (y - kr * r - kb * b) / (1 - kr - kb), b];
  };
  const bytes = (c) => c.map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255));
  const text = (c) => `#${c.map((x) => x.toString(16).padStart(2, "0")).join("")}`;
  const rgb = [1, 3, 5].map((i) => parseInt(String(hex).slice(i, i + 2), 16) / 255);
  const given = bytes(decode(code(rgb, LUMA[matrix] || LUMA.bt601), LUMA.bt601));
  const shown = bytes(decode(code(given.map((x) => x / 255), LUMA.bt601), LUMA[matrix] || LUMA.bt601));
  return { hex: text(given), shown: text(shown) };
}

// Whether this ffmpeg's ass filter converts the colors of an ASS file with
// the matrix and range it is told, as ffmpeg 8 does by its YCbCr Matrix
// line and 7 by the tags of the frames it draws on, rather than every color
// as BT.601 does, in TV range or, on a yuvj420p picture, in full range, as
// 4.4 to 6 do: a red square drawn under PC.709 on a frame tagged BT.709 and
// full range has a luma of 54 then, and of 81 where BT.601 is taken. Asked
// once of each ffmpeg, in the folder `dir`.
const follows = new Map();
async function libassFollows(bins, dir, caps) {
  if (follows.has(bins.ffmpeg)) return follows.get(bins.ffmpeg);
  const file = path.join(dir, "matrix.ass");
  writeFileIn(file, ["[Script Info]", "ScriptType: v4.00+", "PlayResX: 16", "PlayResY: 16", "YCbCr Matrix: PC.709", "", "[V4+ Styles]", "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding", "Style: Square,Arial,10,&H000000FF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1", "", "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text", "Dialogue: 0,0:00:00.00,0:00:05.00,Square,,0,0,0,,{\\pos(0,0)\\p1}m 0 0 l 16 0 16 16 0 16{\\p0}", ""].join("\n"));
  const tags = caps.setparams ? ",setparams=colorspace=bt709:range=pc" : "";
  // An ffmpeg that cannot say is taken to convert as BT.601 does, the way
  // that comes out right on every ass filter, a very saturated color aside.
  let result = { code: -1 };
  try {
    result = await run(bins.ffmpeg, ["-hide_banner", "-nostdin", "-loglevel", "error", "-f", "lavfi", "-i", `color=c=black:s=16x16:r=1:d=1,format=yuv420p${tags}`, "-vf", "ass=filename=matrix.ass", "-frames:v", "1", "-f", "rawvideo", "-"], { cwd: dir, quiet: 30_000, binary: true });
  } catch {
    // Not kept: the next run asks again.
  }
  fs.rmSync(wayTo(file), { force: true });
  const luma = result.code === 0 && result.stdout.length >= 256 ? result.stdout[8 * 16 + 8] : -1;
  const answer = Math.abs(luma - 54) <= 3;
  if (result.code === 0) follows.set(bins.ffmpeg, answer);
  return answer;
}

// The font files of the folder `fontsDir` that this ffmpeg's libass cannot
// use, as [{ name, line }]: each of `names`, the files the kit put there,
// that libass says it could not open, or opened and could not read the
// names of, and the words it said it in. libass then draws a font of the
// machine's in its place, and says so only at a level -loglevel error
// leaves out: the static builds of ffmpeg BtbN makes have a FreeType that
// reads no WOFF2 file, and the files easyfontkit saves are WOFF2 files
// where the site's are. So libass is asked once, in the folder `dir`, with
// the fonts folder the burn gives it and nothing to draw, and says what it
// could not use as its filter starts. An ffmpeg that ends otherwise than
// with code 0 and names no file may have ended before that, as it opens
// its input first, so it stops the run with how it ended, as the burn
// would: one built without its lavfi device says "Unknown input format:
// 'lavfi'". So does one that cannot be started, or prints nothing for two
// minutes. One the system stops as memory runs out is told to run fewer
// jobs at once alone, as this call reads a small color source and the
// font files, and no video.
async function libassUnopened(bins, dir, fontsDir, names) {
  if (!names.length) return [];
  const file = path.join(dir, "fonts.ass");
  // libass 0.15, Ubuntu 22.04's, makes no track of a file without styles,
  // and ffmpeg 4.4 then ends with code 1.
  writeFileIn(file, "[Script Info]\nScriptType: v4.00+\n\n[V4+ Styles]\n");
  try {
    // The fonts folder by its name from `dir`, where ffmpeg runs, as the
    // burn gives it.
    const result = await run(bins.ffmpeg, ["-hide_banner", "-nostdin", "-loglevel", "warning", "-f", "lavfi", "-i", "color=c=black:s=16x16:r=1:d=1", "-vf", libassFilter("fonts.ass", path.relative(dir, fontsDir)), "-frames:v", "1", "-f", "null", "-"], { cwd: dir });
    const unopened = unopenedOf(result.own, names);
    if (!unopened.length && (result.code !== 0 || result.signal)) throw new Error(`ffmpeg failed when asked whether libass can use the font files of fonts.css: ${whyFailed(result, "it", { video: false })}`);
    return unopened;
  } finally {
    fs.rmSync(wayTo(file), { force: true });
  }
}

// Which of the font files `names` libass said it could not use, in ffmpeg's
// own lines, `own`: as libass 0.15 to 0.17 say it, "Error opening
// memory font 'inter.woff2'" for one it could not open, and "Error getting
// metadata for embedded font 'inter.ttf'" for one whose names it could not
// read, as a file with no family name, which it passes over. Once for each
// time ffmpeg starts the filter, read by the words after the
// "[Parsed_ass_0 @ 0x...]" that starts the line. [{ name, line }], with
// those words.
function unopenedOf(own, names) {
  const said = new Map();
  for (const line of String(own || "").split(/\r?\n|\r/)) {
    const words = line.replace(/^(?:\[[^\]]*\]\s*)+/, "").trim();
    const m = /^Error (?:opening memory font|getting metadata for embedded font) '(.*)'$/.exec(words);
    if (m) said.set(m[1], words);
  }
  return names.filter((name) => said.has(name)).map((name) => ({ name, line: said.get(name) }));
}

// How libass draws a video's captions, from colorOf's colors and whether
// the ass filter follows the matrix it is told (libassFollows): { header,
// matrix, tint, full }. header is the burn's YCbCr Matrix line and matrix
// the one the picture is tagged with as the filter gets it, by ffmpeg's
// name, which ffmpeg 8 and 7 convert by: the picture's own. Where the
// filter takes BT.601 whatever it is told, both say BT.601, `tint` gives
// the color to write for each color, the one whose BT.601 coding is its
// coding in the picture's own matrix, and `full` says a full range picture
// goes to the filter as yuvj420p, the one picture 4.4 draws full range
// colors on.
function assColors(color, follow) {
  if (follow) return { header: matrixLine(color.matrix, color.range), matrix: color.stand, tint: null, full: false };
  return { header: matrixLine("bt601", color.range), matrix: "smpte170m", tint: color.matrix === "bt601" ? null : (hex) => as601(hex, color.matrix).hex, full: color.range === "pc" };
}

// The video's frames at a steady rate, `fill.rate` (30/1, 30000/1001),
// from 0 to `fill.end`, each frame repeated until the next comes: the first
// from 0 when the picture starts later, and the last to the end, past
// where the frames stop. fps pads the start; tpad holds the last frame
// whether or not fps already ran it to the end of its own duration, and
// trim ends the picture where the captions do. Where the frames fall half
// way between two places of that rate, they are moved off the middle first
// (nudgeOf).
//
// Each frame goes to the place nearest to it. fps does that by itself, but
// rounds the end of the picture as it rounds a frame, and gives the last
// frame out only where that end falls in a later place than the frame. A
// recording of a browser's does not say how long a frame is shown, so its
// picture ends where its last frame starts, or a few milliseconds after it,
// and its last screen was left out, with the one before it standing to the
// end, as was the second of two last frames that share a place, in a film of
// 120 frames a second at 60. So every frame is moved on by half a place and
// rounded down, which is the same place, and the end is rounded up. The
// microsecond has a frame half way between two places go to the later one, as
// fps has it, and never start a place on the very time that the end would round
// up to. A file's own clock can be too coarse to hold half a place, so ffmpeg's
// comes first.
// `fill.latest` keeps a last frame that would come after the end before it.
function fillChain(fill) {
  const moved = `PTS+${(0.5 / fill.fps + fill.nudge).toFixed(6)}/TB+1`;
  const time = fill.latest ? `'min(${moved},${fill.latest.toFixed(6)}/TB)'` : moved;
  return `settb=AVTB,setpts=${time},fps=fps=${fill.rate}:start_time=0:round=down:eof_action=pass,tpad=stop_mode=clone:stop_duration=${Math.max(0, fill.end - fill.last + 1).toFixed(3)},trim=end=${fill.end.toFixed(3)},`;
}

const gcd = (a, b) => (b ? gcd(b, a % b) : a);

// The time base, as settb takes it, that holds every frame's time of a
// picture in the time base `base` (1:30, 1001:30000) and every
// millisecond, the times the caption states change at: 1 over the least
// common multiple of its denominator and 1000. The overlay reads the
// states in the time base of the picture they go over, rounded to the
// nearest of its steps, so in one as coarse as a frame (a picture given
// frames at a steady rate, an AVI, an MP4 whose timescale is its frame
// rate) a change came up to half a frame early. "" when the base is not
// known, or no finer one fits a time base's numbers.
function fineBase(base) {
  const m = /^(\d+)[:/](\d+)$/.exec(String(base || ""));
  if (!m || !Number(m[1]) || !Number(m[2])) return "";
  const den = Number(m[2]) / gcd(Number(m[1]), Number(m[2]));
  const fine = (den / gcd(den, 1000)) * 1000;
  return fine <= 2 ** 31 - 1 ? `1/${fine}` : "";
}

// The time base of the frames at a steady rate (30/1, 30000/1001, 24),
// one over the rate.
const rateBase = (rate) => {
  const m = /^(\d+)(?:\/(\d+))?$/.exec(String(rate));
  return m ? `${m[2] || 1}:${m[1]}` : "";
};

// Lays the captions over the video in one pass. Two ways:
// - overlay: the caption states Chrome drew, in one animated PNG that
//   shows each for its duration, read as one stream and laid at y.
// - libass: the ASS file drawn by libassFilter, on a picture tagged with
//   the matrix `assMatrix` and the range the captions take, which ffmpeg 7
//   converts their colors with, and with `assFull` as yuvj420p, for an ass
//   filter that draws full range colors on no other picture (assColors).
// The captions show on the video's own frames. Where it has too few for
// them, as fillFor says, `fill` gives it frames at a steady rate first.
async function burn({ bins, caps, video: v, output, overlay = null, ass = null, assMatrix = "", assFull = false, fontsDir = "", fill = null, onProgress = null, quiet = 180_000 }) {
  if (!caps.encoder) throw new Error("This ffmpeg has no H.264 encoder (libx264, VideoToolbox, OpenH264 or Media Foundation), so it cannot write the captioned MP4");
  const color = colorOf(v, caps.colorNames);
  // An HDR video stays HDR where x264 writes 10 bits.
  const deep = v.hdr && caps.tenBit;
  const kind = kindOfColors(v);
  const { brief = 0 } = v.picture || {};
  // A picture that changes its size, its pixel format or its color tags on the way, as
  // a recorded call's does or two clips joined as they are, has ffmpeg build the filter
  // graph again from that frame on. Chrome's captions, read to their end long before,
  // were gone then, and the rest of the video had none. So the graph is kept, and
  // prepareChain brings each frame to the first one's size. Where ffmpeg turns or cuts
  // the picture by itself the graph is built again as before: its filter for that reads
  // past the end of a frame smaller than the first, and ffmpeg crashes.
  // A turn that the picture's frames name and the file does not, a message in an H.264
  // stream or the Exif of a motion JPEG, players leave out, and ffmpeg from 6.1 on
  // follows: a damaged one in a recording of a TV channel turns the picture by any
  // angle. It is left out here too, and prepareChain takes it off the frames, or
  // captioned.mp4 would name it.
  const inputs = [...color.input, ...(v.moved ? [] : ["-reinit_filter:v", "0", ...caps.noTurn]), ...opening(v)];
  // Tags the scaler converts with, before anything converts the picture.
  const retag = caps.setparams && color.retag ? `setparams=${color.retag}` : "";
  const first = `[0:${v.index}]${retag ? `${retag},` : ""}${fieldsChain(v)}${fill ? fillChain(fill) : ""}${prepareChain(v, deep, color)}`;
  let graph;
  // The animated PNG goes by its name, with ffmpeg in its folder, so
  // nothing in the folder's path (a % that names a numbered sequence, say)
  // is taken for more than a name. No frame is held back to a rate. So do
  // captions.ass and its fonts folder for libass, from the work folder
  // they are in, so the out folder's name, which the work folder's path
  // holds, stands in no filter graph on ffmpeg's command line (the owner's
  // rule I3: an outside name reaches ffmpeg only as a whole path).
  const cwd = overlay ? path.dirname(overlay.file) : ass ? path.dirname(ass) : undefined;
  if (overlay) {
    if (kind) writeFileIn(path.join(cwd, storedName(kind)), storedTable(kind));
    inputs.push("-f", "apng", "-max_fps", "0", "-i", path.basename(overlay.file));
    // A time base the states' milliseconds and the picture's frames both
    // fall on, so each change shows from the first frame at or after it.
    const fine = fineBase(fill ? rateBase(fill.rate) : v.timeBase);
    graph =
      `${first}${fine ? `,settb=${fine}` : ""}[m];` +
      `[1:v]format=rgba,${kind ? `${toStored(kind)},` : ""}scale=out_color_matrix=${color.matrix}:out_range=${color.range},format=${deep ? "yuva420p10le" : "yuva420p"}[c];` +
      `[m][c]overlay=x=0:y=${overlay.y}:eof_action=pass:format=${deep ? "yuv420p10" : "yuv420"}${caps.setparams ? `,setparams=${color.params}` : ""}[v]`;
  } else {
    const tag = caps.setparams ? `,setparams=colorspace=${assMatrix || color.stand}:range=${color.range}` : "";
    const full = assFull && !deep;
    graph = `${first}${tag}${full ? ",scale=in_range=pc:out_range=pc,format=yuvj420p" : ""},${libassFilter(path.basename(ass), fontsDir ? path.relative(cwd, fontsDir) : "")}${full ? ",scale=in_range=pc:out_range=pc,format=yuv420p" : ""}${caps.setparams ? `,setparams=${color.params}` : ""}[v]`;
  }
  const encoder = deep ? caps.encoder.args.map((a) => (a === "high" ? "high10" : a)) : caps.encoder.args;
  const sound = audioArgs(v, caps, overlay ? 2 : 1);
  const args = [
    ...inputs,
    ...sound.inputs,
    "-filter_complex", `${graph}${sound.graph}`,
    "-map", "[v]",
    ...sound.args,
    ...encoder,
    // Every frame at its own time: in the video's own time base, not moved
    // onto a grid of the frame rate, which a variable rate is not on. Or,
    // where it was given frames at a steady rate, at that rate.
    ...(fill ? ["-r", fill.rate, ...(caps.fpsMode ? ["-fps_mode:v", "cfr"] : ["-vsync", "cfr"])] : v.timeBase ? ["-enc_time_base:v", v.timeBase, ...(caps.fpsMode ? ["-fps_mode:v", "vfr"] : ["-vsync", "vfr"])] : []),
    // The last frame's length, where the file leaves it none (readVideo()): by itself
    // ffmpeg gives it what it takes for a frame's, down to a thousandth of a second.
    ...(!fill && brief && caps.setsLength ? ["-bsf:v", `setts=pts=PTS:dts=DTS:duration='if(eq(NEXT_PTS,NOPTS),${brief.toFixed(6)}/TB,DURATION)'`] : []),
    "-pix_fmt", deep ? "yuv420p10le" : "yuv420p",
    // The file's own tags go (a phone's say where it was recorded); each
    // sound track keeps its own, its language among them, and the
    // chapters stay.
    "-map_metadata:g", "-1", "-map_chapters", "0",
    "-metadata", "comment=Captioned with easycaptionkit",
    "-movflags", "+faststart",
    "-progress", "pipe:1", "-nostats",
    output,
  ];
  let reported = -1;
  // After the last frame, +faststart writes the whole file again with its
  // index first and prints nothing until it is done, a minute and more for
  // a video of tens of GB: while the file still grows or changes, ffmpeg
  // is at work.
  const target = path.resolve(cwd || "", output);
  const written = () => {
    try {
      const s = fs.statSync(target);
      return `${s.size} ${s.mtimeMs}`;
    } catch {
      return "";
    }
  };
  const encode = () => runToFile(bins.ffmpeg, args, {
    quiet,
    busy: written,
    cwd,
    onStdout: (text) => {
      const m = /out_time_us=(\d+)/.exec(text);
      if (!m || !onProgress) return;
      const share = Math.min(1, Number(m[1]) / 1e6 / v.duration);
      const step = Math.floor(share * 10);
      if (step > reported) {
        reported = step;
        onProgress(share);
      }
    },
  });
  stillGiven();
  const result = await encode();
  stillGiven();
  if (result.code !== 0) throw new Error(`ffmpeg could not write ${path.basename(output)}: ${whyFailed(result)}`);
  // `frameTags` are for frameAt: `retag`, as captioned.mp4 has the tags
  // setparams gave back, and for an SDR video `untag`, which leaves its
  // primaries and transfer out of a picture of a frame. The PNG encoder
  // writes them into the PNG (cICP, cHRM and gAMA), and Chrome converts
  // the colors by them, darker or lighter than players show the video.
  // `wide` is the kind of an SDR video in Display P3 or BT.2020, whose frame is
  // turned into the colors a PNG that names none is shown in.
  const untag = caps.setparams && !v.hdr ? "color_primaries=unknown:color_trc=unknown" : "";
  return { notes: sound.notes, tracks: sound.tracks, color, deep, frameTags: { retag: retag ? color.retag : "", untag, wide: isHdr(kind) ? null : kind } };
}

// One frame of a video the run wrote, scaled to `width`, as JPEG or PNG.
// -update 1 writes the name as it is: a % in it is not a frame number. A
// frame whose path is long goes by its name from its folder (forFfmpeg),
// so the run names both files by their whole paths: the captioned video
// in the work folder and the frame there. `retag` gives setparams the tags
// the scaler converts with, as burn does, `wide` the kind of colors it turns
// into ordinary ones, by a filter that takes even sides alone, and `untag`, last, the
// tags the picture written leaves out.
async function frameAt(bins, file, t, output, { width = 0, retag = "", untag = "", wide = null } = {}) {
  const size = [...(width ? [`${wide ? width - (width % 2) : width}:-2:flags=lanczos`] : []), ...(wide ? ["out_color_matrix=bt709:out_range=tv"] : [])].join(":");
  const steps = [...(retag ? [`setparams=${retag}`] : []), ...(size ? [`scale=${size}`] : []), ...(wide ? [toBt709(wide)] : []), ...(untag ? [`setparams=${untag}`] : [])];
  const scale = steps.length ? ["-vf", steps.join(",")] : [];
  const result = await runToFile(bins.ffmpeg, ["-ss", Math.max(0, t).toFixed(3), ...opening({ file, ...OWN }), "-frames:v", "1", ...scale, "-q:v", "3", "-update", "1", output], { quiet: 60_000 });
  if (result.code !== 0) throw new Error(`ffmpeg could not take a frame at ${t.toFixed(2)} s: ${whyFailed(result)}`);
  if (!fs.existsSync(output)) throw new Error(`ffmpeg could not take a frame at ${t.toFixed(2)} s: it found none there`);
  return output;
}

module.exports = { FFMPEG, FFPROBE, ready, readyProbe, onPath: programs.onPath, OWN, probe, readVideo, twoFields, packetsOf, frameTimes, rateOf, steadyRate, fillFor, capabilities, audioArgs, burn, frameAt, run, runToFile, whyFailed, optionNames, colorOf, prepareChain, filterPath, libassFilter, kindOfColors, fineBase, matrixLine, as601, libassFollows, libassUnopened, unopenedOf, assColors, pixelFormat };
