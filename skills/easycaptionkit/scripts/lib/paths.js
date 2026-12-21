"use strict";

// How long a path a run takes can be, and the names it makes. Linux takes
// no path of 4096 bytes or more, as PATH_MAX counts the NUL that ends it.
// What a name may be is its disk's to say: 255 bytes on ext4 and APFS, 255
// characters of UTF-16 on NTFS, on Linux too. So every path a run is
// given is held, as a whole path from the folder it starts in, to what
// leaves room for the longest path it then makes or reads inside it, and
// every name given in it to the 255 characters no disk goes past, before
// any work: in build(), as the parameters are taken, so a --params-once
// file is left as it was and a dry run says what the run would. What its
// own disk takes in a name is asked once they are taken, still before any
// work and in a dry run too (diskRefusal). The folder a run starts in is
// there, so no name of it is held. Until 0.2.0 each path was held to 4096
// bytes as given: a folder of 4096 bytes was taken and its dry run said a
// run would work, an input of 4096 bytes was said to be no such file, and
// a folder of 4048 to 4095 bytes failed in Node's words once the run had
// made it, which stayed behind with the folders made above it.

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { cut } = require("./params");

const PATH_MOST = 4095;
// The most characters of a name given in a path, and the most bytes of a
// name the kit makes, which every disk but eCryptfs's then takes.
const NAME_MOST = 255;

// The work folder a run makes in its folder, .easycaptionkit-work-<pid>-
// and eight hex digits, with a pid of ten digits at most, as Windows
// numbers a process with 32 bits.
const WORK_NAME_MOST = ".easycaptionkit-work-".length + 10 + 1 + 8;
// The deepest path a run makes in its folder: a font file of the look, by
// its own name of 255 bytes at most, in the fonts folder of the work
// folder (caption.js fontsOfLook), /<work>/fonts/<name>. Every other file
// it writes is nearer: captioned.timeline.json in the work folder, in its
// .before, or in easycaptionkit-new-99 beside it.
const OUT_ROOM = 1 + WORK_NAME_MOST + "/fonts/".length + NAME_MOST;
const OUT_MOST = PATH_MOST - OUT_ROOM;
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
  brand: { most: BRAND_MOST, what: "a brand kit", why: "as a run reads brand/brand.json in it" },
  fonts: { most: FONTS_MOST, what: "a font kit", why: "as a run reads fonts.json in it" },
  out: { most: OUT_MOST, what: "a folder", why: `as a run makes files up to ${OUT_ROOM} bytes deeper in it` },
};

// The words for a path given as `label` past its bound, `n` bytes long.
const pastBound = (label, value, n, { most, what, why }) => `${label} takes ${what} whose whole path is at most ${most} bytes, ${why}; give one with a shorter path, as this one has ${n}: ${cut(value)}`;

// Why `value`, as it is given, is past its bound before it is read as a
// path, or "": a value of 60 MB is refused so, as no path is that long,
// with no whole path made of it.
const tooLong = (label, value, bound) => (bytes(value) > bound.most ? pastBound(label, value, bytes(value), bound) : "");

// A path's label where a name of it is told: "--out", "The video's path".
const named = (label) => `${label}${label.startsWith("The ") ? "'s path" : ""}`;

// Why the path `value` cannot be taken, or "": its whole path past its
// bound, or a name given in it past NAME_MOST characters. `label` names it
// as the options do: "--out", or "The video".
function refusal(label, value, bound) {
  const early = tooLong(label, value, bound);
  if (early) return early;
  const whole = path.resolve(String(value));
  if (bytes(whole) > bound.most) return pastBound(label, value, bytes(whole), bound);
  // A name ends at the system's own separator: on Linux and macOS a \ is
  // a letter of it.
  const name = String(value)
    .split(path.sep === "\\" ? /[\\/]/ : "/")
    .find((part) => part.length > NAME_MOST);
  if (name) return `${named(label)} holds a name of ${name.length} characters, longer than the ${NAME_MOST} a disk takes for a name; give one with shorter names: ${cut(name)}`;
  return "";
}

// Why the disk of the path `value` does not take it, or "": a name in it
// longer than that disk takes, or the whole path, as macOS takes none of
// 1024 bytes. The disk is asked with lstat, which answers ENAMETOOLONG
// where making the file would and makes nothing; a name past a folder that
// is not there is not looked at, so each is asked for right under the
// nearest one that is. No disk takes less than 143 bytes in a name,
// eCryptfs's, so a shorter one is not at fault.
const NAME_LEAST = 143;
function longForDisk(label, value) {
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
  const name = names.find((each) => past(path.join(at, each)));
  if (name !== undefined && bytes(name) > NAME_LEAST) return `${named(label)} holds a name of ${bytes(name)} bytes, longer than its disk takes; give one with shorter names: ${cut(name)}`;
  return name !== undefined || past(whole) ? `${named(label)} is ${bytes(whole)} bytes as a whole path, longer than the system takes; give one with a shorter path: ${cut(value)}` : "";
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

// Why the paths of a caption or a subtitles run's options cannot be taken,
// or "": one of pathsOf, or, without --out, the folder a run makes by
// default in the folder it starts in.
function pathsRefusal(options) {
  for (const [label, value, bound] of pathsOf(options)) {
    const why = refusal(label, value, bound);
    if (why) return why;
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
  for (const [label, value] of pathsOf(options)) {
    const why = longForDisk(label, value);
    if (why) return why;
  }
  return options.out === undefined ? longForDisk("The folder a run makes here by default", defaultOut(options)) : "";
}

module.exports = { PATH_MOST, NAME_MOST, WORK_NAME_MOST, OUT_ROOM, OUT_MOST, DEFAULT_ROOM, BRAND_MOST, FONTS_MOST, BOUNDS, slug, defaultOut, tooLong, pathsRefusal, diskRefusal };
