"use strict";

// How long a path a run takes can be, and the names it makes. Linux takes
// no path of 4096 bytes or more, as PATH_MAX counts the NUL that ends it.
// What a name may be is its disk's to say: 255 bytes on ext4, 255
// characters of UTF-16 on NTFS, on Linux too. So every path a run is
// given is held, as a whole path from the folder it starts in, to what
// leaves room for the longest path it then makes or reads inside it, and
// every name given in it to 255 characters of UTF-16, before any work, as
// the parameters are taken, so a --params-once file is left as it was and a
// dry run says what the run would: what a value says by itself in build()
// (givenRefusal), which looks at nothing but the values, and what the
// folder the run starts in makes of it right after (startRefusal). What the
// system takes in a path and its own disk in a name is asked once they are
// taken, still before any work and in a dry run too (diskRefusal). The
// folder a run starts in is there, so no name of it is held; one that was
// removed since is told before any path is made whole from it. A web address
// given where a file is read, with no file there by it, is no path: neither
// its length from that folder nor a part of it is held, and it is told as an
// address (caption.js notAddresses). Before 0.2.0 each path was held to 4096
// bytes as given: a folder of 4096 bytes was taken and its dry run said a run
// would work, an input of 4096 bytes was said to be no such file, and a
// folder of 4048 to 4095 bytes failed in Node's words once the run had made
// it, which stayed behind with the folders made above it.

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { cut } = require("./params");

const PATH_MOST = 4095;
// The most characters of a name given in a path, and the most bytes of a
// name the kit makes.
const NAME_MOST = 255;

// The work folder a run makes in its folder, .easycaptionkit-work-<pid>-
// and eight hex digits, with a pid of ten digits at most, as Windows
// numbers a process with 32 bits.
const WORK_NAME_MOST = ".easycaptionkit-work-".length + 10 + 1 + 8;
// The deepest path a run makes in its folder: a font file of the look, by
// its own name of 255 bytes at most, in the fonts folder of the work
// folder (caption.js fontsOfLook), /<work>/fonts/<name>. Every other file
// it writes is nearer: captioned.timeline.json in the work folder's new or
// .before, or in easycaptionkit-new-99 beside it.
const OUT_ROOM = 1 + WORK_NAME_MOST + "/fonts/".length + NAME_MOST;
const OUT_MOST = PATH_MOST - OUT_ROOM;
// The most a run's own names take there, the file above in the work
// folder's .before: the room asked of the system (longForDisk), so one with
// a lower bound than Linux's, as macOS, refuses no folder for a longer
// font's name than the look has.
const OWN_ROOM = 1 + WORK_NAME_MOST + "/.before/captioned.timeline.json".length;
// A folder a run makes by default is named from the file, -2 to -99 after
// the name where an earlier one is another file's (caption.js
// defaultFolder).
const DEFAULT_ROOM = OUT_ROOM + "-99".length;
// What a run reads in a kit's folder: brand/brand.json in a brand kit's,
// fonts.json in a font kit's.
const BRAND_MOST = PATH_MOST - "/brand/brand.json".length;
const FONTS_MOST = PATH_MOST - "/fonts.json".length;

const bytes = (text) => Buffer.byteLength(String(text), "utf8");

// A file's name as the name of a folder: its letters and digits in any
// script, lower case, the rest as dashes. Accents come off Latin letters
// only (café, şarkı); in other scripts the marks on a letter are part of
// it, as the voiced mark of a Japanese kana and the vowel signs of Hindi
// are, and a Korean syllable stays one letter, so the name a run prints is
// the one a person types. A name of more than 60 letters or 180 bytes is
// cut and ends in a short hash of the whole name, so two such files never
// share a folder, and easycaptionkit-subtitles- before it and -2 after it
// stay within the 255 bytes a disk takes for a name.
function slug(file) {
  const name = path.basename(file).replace(/\.[^.]+$/, "").normalize("NFC");
  const plain = (text) => text.normalize("NFKD").replace(/(\p{Script=Latin})\p{M}+/gu, "$1");
  const words = plain(plain(name).toLowerCase())
    .normalize("NFC")
    // Anything else is a dash, with any mark on it: a mark is kept only on
    // a letter or a digit.
    .replace(/(?:[^\p{L}\p{N}\p{M}]\p{M}*)+/gu, "-")
    .replace(/^\p{M}+/u, "")
    .replace(/^-+|-+$/g, "");
  if (!words) return "video";
  const letters = Array.from(words);
  if (letters.length <= 60 && bytes(words) <= 180) return words;
  let cut = "";
  for (const letter of letters.slice(0, 53)) {
    if (bytes(cut + letter) > 172) break;
    cut += letter;
  }
  return `${cut.replace(/-+$/, "")}-${crypto.createHash("sha1").update(name).digest("hex").slice(0, 6)}`;
}

// The folder a run makes by default for `options`, as a run names it.
const defaultOut = (options) => (options.command === "subtitles" ? `easycaptionkit-subtitles-${slug(options.video || options.words)}` : `easycaptionkit-${slug(options.video)}`);

// The bound of each path a run takes: the most bytes of its whole path,
// what it is and why that much.
const AS_FILE = { most: PATH_MOST, what: "a file", why: "the most a system takes" };
const BOUNDS = {
  file: AS_FILE,
  brand: { most: BRAND_MOST, own: PATH_MOST - BRAND_MOST, what: "a brand kit", why: "as a run reads brand/brand.json in it" },
  fonts: { most: FONTS_MOST, own: PATH_MOST - FONTS_MOST, what: "a font kit", why: "as a run reads fonts.json in it" },
  out: { most: OUT_MOST, own: OWN_ROOM, what: "a folder", why: `as a run makes files up to ${OUT_ROOM} bytes deeper in it` },
};

// The words for a path given as `label` past its bound, `n` bytes long.
const pastBound = (label, value, n, { most, what, why }) => `${label} takes ${what} whose whole path is at most ${most} bytes, ${why}; give one with a shorter path, as this one has ${n}: ${cut(value)}`;

// Why `value`, as it is given, is past its bound before it is read as a
// path, or "": a value of 60 MB is refused so, as no path is that long,
// with no whole path made of it.
const tooLong = (label, value, bound) => (bytes(value) > bound.most ? pastBound(label, value, bytes(value), bound) : "");

// A path's label where a name of it is told: "--out", "The video's path".
const named = (label) => `${label}${label.startsWith("The ") ? "'s path" : ""}`;

// A name like https://example.com/demo.mp4.
const ADDRESS = /^[a-z][a-z0-9+.-]*:\/\//i;
// Whether a web address is given where a run reads a file: a signed one can
// hold a part longer than a disk takes in a name, and is no less an
// address, so no name in it is told. In --out it is the name of a folder.
const isAddress = (value, bound) => bound !== BOUNDS.out && ADDRESS.test(value);

// Why the path `value` cannot be taken by what it holds itself, or "": it
// is past its bound as it is given, or a name in it is past NAME_MOST
// characters. `label` names it as the options do: "--out", or "The video".
function refusal(label, value, bound) {
  const early = tooLong(label, value, bound);
  if (early || isAddress(value, bound)) return early;
  // A name ends at the system's own separator: on Linux and macOS a \ is
  // a letter of it.
  const name = String(value)
    .split(path.sep === "\\" ? /[\\/]/ : "/")
    .find((part) => part.length > NAME_MOST);
  if (name) return `${named(label)} holds a name of ${name.length} characters, longer than the ${NAME_MOST} a disk takes for a name; give one with shorter names: ${cut(name)}`;
  return "";
}

// Why the disk of the path `value` does not take it, or "": the whole path,
// with the room a run takes in a folder (`own`), longer than the system
// takes, as macOS takes none of 1024 bytes, or a name in it longer than that
// disk takes. The disk is asked with lstat, which answers ENAMETOOLONG where
// making the file would and makes nothing; a name past a folder that is not
// there is not looked at, so each is asked for right under the nearest one
// that is. The system answers the same for a whole path, so one as long, but
// of names of one letter, is asked first.
function longForDisk(label, value, { own = 0 }) {
  const past = (file) => {
    try {
      fs.lstatSync(file);
      return false;
    } catch (err) {
      return err.code === "ENAMETOOLONG";
    }
  };
  const whole = path.resolve(String(value));
  const names = [];
  let at = whole;
  while (!fs.existsSync(at) && path.dirname(at) !== at) {
    names.unshift(path.basename(at));
    at = path.dirname(at);
  }
  const size = bytes(whole);
  const rest = size + own - bytes(at);
  if (past(`${at}${`${path.sep}a`.repeat(rest >> 1)}${"a".repeat(rest % 2)}`)) return `${named(label)} is ${size} bytes as a whole path${own ? `, ${size + own} with what a run ${own === OWN_ROOM ? "makes" : "reads"} in it` : ""}, longer than the system takes; give one with a shorter path: ${cut(value)}`;
  // A folder a run makes is made on that disk with every name in it. A file
  // it reads can be on another, as one that is not mounted now, so the first
  // name that is not there says all there is: the file is not there.
  const name = (own === OWN_ROOM ? names : names.slice(0, 1)).find((each) => past(path.join(at, each)));
  return name === undefined ? "" : `${named(label)} holds a name of ${bytes(name)} bytes, longer than its disk takes; give one with shorter names: ${cut(name)}`;
}

// The paths of a caption or a subtitles run's options with the bound of
// each: the video and the words, --brand, --fonts and --out.
function pathsOf(options) {
  const subtitles = options.command === "subtitles";
  return [
    [subtitles ? "The words file" : "The video", subtitles ? options.words : options.video, BOUNDS.file],
    [subtitles ? "--video" : "--words", subtitles ? options.video : options.words, BOUNDS.file],
    ["--brand", options.brand, BOUNDS.brand],
    ["--fonts", options.fonts, BOUNDS.fonts],
    ["--out", options.out, BOUNDS.out],
  ].filter(([, value]) => value !== undefined);
}

// Why the paths of a caption or a subtitles run's options cannot be taken by
// what they hold themselves, or "": one of pathsOf. Nothing but the options
// is looked at, the folder the run starts in neither: build() asks this, and
// makersmcp asks build() whether a hosted job's parameters are ones the kit
// takes, from another folder than the job starts in.
function givenRefusal(options) {
  for (const [label, value, bound] of pathsOf(options)) {
    const why = refusal(label, value, bound);
    if (why) return why;
  }
  return "";
}

// Why no run can start in the folder this one was started in, or "": it was
// removed since, its own path is longer than the system names, or the
// system does not give it, as macOS where the terminal has no permission
// for the folder. A run names files from it, and ended in Node's words
// there, with whole paths too, once its files were made, after a dry run
// that said it would work.
function folderRefusal() {
  try {
    process.cwd();
    return "";
  } catch (err) {
    if (err.code === "ENOENT") return "The folder easycaptionkit was started in is not there any more: run it from one that is there";
    if (["ENOBUFS", "ERANGE", "ENAMETOOLONG"].includes(err.code)) return "The folder easycaptionkit was started in has a path longer than the system takes: run it from a folder nearer the root";
    return `The system does not give the path of the folder easycaptionkit was started in (${err.code || err.message}): run it from another folder`;
  }
}

// Why a caption or a subtitles run with these options cannot start in the
// folder it was started in, or "": that folder itself; the whole path one
// of pathsOf has from there, past its bound; or, without --out, that of the
// folder a run makes there by default.
function startRefusal(options) {
  const why = folderRefusal();
  if (why) return why;
  for (const [label, value, bound] of pathsOf(options)) {
    // A file can be there all the same, below a folder called https:.
    if (isAddress(value, bound) && !fs.existsSync(String(value))) continue;
    const size = bytes(path.resolve(String(value)));
    if (size > bound.most) return pastBound(label, value, size, bound);
  }
  if (options.out !== undefined) return "";
  const whole = path.resolve(defaultOut(options));
  const most = PATH_MOST - DEFAULT_ROOM;
  if (bytes(whole) > most) return `The folder a run makes here by default has a whole path of ${bytes(whole)} bytes, and a run takes one of ${most} at most, as it makes files up to ${OUT_ROOM} bytes deeper in it and -2 to -99 after its name where an earlier one holds another file's captions; give --out a folder with a shorter path: ${cut(whole)}`;
  return "";
}

// Why the disk does not take one of the paths of a caption or a subtitles
// run's options, or the folder a run makes by default, or "": asked once the
// parameters are taken, before any work and in a dry run too. A file with
// such a name was said not to be there, and a folder failed as it was made.
function diskRefusal(options) {
  for (const [label, value, bound] of pathsOf(options)) {
    const why = isAddress(value, bound) ? "" : longForDisk(label, value, bound);
    if (why) return why;
  }
  return options.out === undefined ? longForDisk("The folder a run makes here by default", defaultOut(options), BOUNDS.out) : "";
}

module.exports = { PATH_MOST, NAME_MOST, WORK_NAME_MOST, OUT_ROOM, OUT_MOST, OWN_ROOM, DEFAULT_ROOM, BRAND_MOST, FONTS_MOST, BOUNDS, ADDRESS, slug, defaultOut, tooLong, givenRefusal, startRefusal, diskRefusal };
