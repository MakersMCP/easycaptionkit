"use strict";

// Text the way a caption counts it: characters as people see them (a
// letter with its accents, an emoji with its modifiers), East Asian and
// emoji characters two columns wide, and words joined with or without a
// space depending on the script.

const { UNSEEN } = require("./unseen");

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

// A printable ASCII character is a character of its own, and the segmenter
// takes some 20 microseconds a word, which is seconds for the words of
// hours, so plain ASCII text is split by its characters.
const ASCII = /^[\x20-\x7e]*$/;

function clusters(text) {
  const string = String(text);
  if (ASCII.test(string)) return string.split("");
  return Array.from(graphemes.segment(string), (part) => part.segment);
}

// Full width letters, CJK, Hangul, kana and pictographs take two columns.
const WIDE = /^(?:[ᄀ-ᅟ⺀-〾ぁ-㏿㐀-䶿一-鿿ꀀ-꓏ꥠ-꥿가-힣豈-﫿︰-﹏＀-｠￠-￦]|[\u{1F000}-\u{1FAFF}\u{20000}-\u{3FFFD}]|\p{Extended_Pictographic})/u;

// Columns a line of text takes.
function width(text) {
  let n = 0;
  for (const c of clusters(text)) n += WIDE.test(c) ? 2 : 1;
  return n;
}

// Characters as a reader counts them for reading speed: every visible
// character and the spaces between words, not line breaks.
function characters(text) {
  return clusters(String(text).replace(/\s*\n\s*/g, " ").trim()).length;
}

// Scripts written without spaces between words.
const SPACELESS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}　-〿！-･]/u;
const CLOSING = /^[,.!?;:%)\]}»”’›、。，！？；：…‐-‒–—'’]/u;
const OPENING = /[([{«“‘‹¿¡]$/u;

// Whether a space goes between two words. It depends only on the end of
// the text before and the start of the text after.
function spaced(before, after) {
  if (!before || !after) return false;
  const last = clusters(before.slice(-32)).pop();
  const first = clusters(after.slice(0, 32))[0];
  if (SPACELESS.test(last) || SPACELESS.test(first)) return false;
  if (OPENING.test(before)) return false;
  // "don" + "'t", or a word followed by its own punctuation.
  if (CLOSING.test(after) && !/^['’]\p{L}{3,}/u.test(after)) return false;
  return true;
}

function join(words) {
  let out = "";
  let before = "";
  for (const word of words) {
    out += out && spaced(before, word) ? ` ${word}` : word;
    before = word;
  }
  return out;
}

// A sentence ends with the word: . ! ? …, their CJK forms, the danda of
// Hindi and its neighbors, the question mark of Arabic, Persian and Urdu,
// Urdu's full stop, and those of Ethiopic, Burmese and Khmer, before any
// closing quotes or brackets.
const SENTENCE = /[.!?…。！？‼⁇।॥؟۔።။។]["'”’»)\]）」』]*$/u;
// A clause ends with it: a comma, a semicolon, a colon or a dash.
const CLAUSE = /[,;:，、；：—–،؛]["'”’»)\]）」』]*$/u;
// A word whose period is its own: a title or another short form, in
// English, German and Turkish, letters with a period each (U.S., p.m., z.B.),
// one letter, and a number of one or two digits, as a day (3.) or an item
// of a list; a longer one is more often a year at a sentence's end. A
// letter is one of a script that has large and small ones, as a syllable of
// Korean is a word.
const SHORT_FORMS = ["mr", "mrs", "ms", "dr", "prof", "st", "vs", "etc", "e\\.g", "i\\.e", "no", "inc", "ltd", "co", "jr", "sr", "vb", "örn", "bzw", "ca", "nr", "u\\.a", "d\\.h"];
const LETTER = "[\\p{Lu}\\p{Ll}]";
const SHORT = new RegExp(`^["'“‘«([]*(?:${SHORT_FORMS.join("|")}|(?:${LETTER}\\.)*${LETTER}|\\d{1,2})\\.["'”’»)\\]]*$`, "iu");

function endsSentence(word) {
  return SENTENCE.test(word) && !SHORT.test(word);
}

function endsClause(word) {
  return CLAUSE.test(word);
}

// The signs of an old encoding of two bytes: the first byte runs from `row`
// to 0xf9, the second one from `column` to 0xfe. A Node.js without the tables
// of such encodings gives none.
function signsOf(encoding, row, column) {
  const bytes = [];
  for (let first = row; first <= 0xf9; first++) for (let second = column; second <= 0xfe; second++) bytes.push(first, second);
  try {
    return new Set(new TextDecoder(encoding).decode(Uint8Array.from(bytes)));
  } catch {
    return new Set();
  }
}

// Whether Chinese words are in Traditional signs: more of them are only in
// Big5, the encoding of Taiwan, than only in GB 2312, the mainland's first
// one, which has the simplified signs. After easybrandkit's lib/stand.js.
let signs = null;
function traditional(text) {
  signs ||= { big5: signsOf("big5", 0xa4, 0x40), gb2312: signsOf("gb18030", 0xb0, 0xa1) };
  const only = (one, other) => text.match(/\p{Script=Han}/gu).filter((sign) => one.has(sign) && !other.has(sign)).length;
  return only(signs.big5, signs.gb2312) > only(signs.gb2312, signs.big5);
}

// The language of CJK words, from their letters: Japanese where there is
// kana, Korean where there is Hangul, else Chinese for Han, Traditional
// where its own signs outnumber the Simplified ones. "ja", "ko",
// "zh-Hans", "zh-Hant", or "" for words with none of them.
function cjkLanguage(texts) {
  const text = texts.join(" ");
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return "ja";
  if (/\p{Script=Hangul}/u.test(text)) return "ko";
  if (!/\p{Script=Han}/u.test(text)) return "";
  return traditional(text) ? "zh-Hant" : "zh-Hans";
}

// A letter of the Arabic script, which Arabic, Persian and Urdu are
// written in, with the comma, digits and marks it shares with others.
const ARABIC = /\p{Script_Extensions=Arabic}/u;

// Whether words hold Arabic letters.
const arabicIn = (texts) => texts.some((text) => ARABIC.test(text));

// The scripts of India and Southeast Asia whose families the look names,
// in the order it names them.
const SCRIPTS = ["Devanagari", "Bengali", "Gurmukhi", "Gujarati", "Oriya", "Tamil", "Telugu", "Kannada", "Malayalam", "Sinhala", "Thai", "Lao", "Khmer", "Myanmar"];
const SCRIPT_LETTER = Object.fromEntries(SCRIPTS.map((name) => [name, new RegExp(`\\p{Script=${name}}`, "u")]));

// Which of those scripts words hold letters of.
const scriptsIn = (texts) => SCRIPTS.filter((name) => texts.some((text) => SCRIPT_LETTER[name].test(text)));

// A letter of a script written from right to left: Arabic, Hebrew,
// Syriac, Thaana, NKo and the others Unicode gives that direction.
const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Samaritan}\p{Script=Mandaic}\p{Script=Adlam}\p{Script=Hanifi_Rohingya}\p{Script=Yezidi}\p{Script=Mende_Kikakui}]/u;

// A name as a report, a subtitle file or a terminal shows it: a file's or
// a folder's, a font's from a kit, a font file or this machine, or text a
// program sent. Each run of control characters (C0, DEL and C1) and of line
// and paragraph separators is a space, so the name stays on its line, and
// each character no screen shows is a ? where nothing needs it (unseen.js),
// so a name turns no text around and hides nothing, and one that differs by
// such a character is seen to differ, as a path is never cleaned of it. A
// Persian or an emoji name shows as it is.
const LINE_OR_CONTROL = /[\u{0}-\u{1f}\u{7f}-\u{9f}\u{2028}\u{2029}]+/gu;
const shown = (name) => String(name).replace(LINE_OR_CONTROL, " ").replace(UNSEEN, "?");

module.exports = { clusters, width, characters, spaced, join, endsSentence, endsClause, cjkLanguage, arabicIn, scriptsIn, shown, SPACELESS, ARABIC, RTL };
