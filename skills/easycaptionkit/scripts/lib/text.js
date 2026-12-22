"use strict";

// Text the way a caption counts it: characters as people see them (a
// letter with its accents, an emoji with its modifiers), East Asian and
// emoji characters two columns wide, and words joined with or without a
// space depending on the script.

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

// A sentence ends with the word: . ! ? … or their CJK forms, before any
// closing quotes or brackets.
const SENTENCE = /[.!?…。！？‼⁇]["'”’»)\]）」』]*$/u;
// A clause ends with it: a comma, a semicolon, a colon or a dash.
const CLAUSE = /[,;:，、；：—–]["'”’»)\]）」』]*$/u;

function endsSentence(word) {
  // "Mr." and "e.g." end no sentence; a number like "3.5" has no end mark.
  return SENTENCE.test(word) && !/^(?:mr|mrs|ms|dr|st|vs|etc|e\.g|i\.e|no)\.$/i.test(word);
}

function endsClause(word) {
  return CLAUSE.test(word);
}

// Characters only Traditional Chinese writes, and their Simplified forms.
const TRADITIONAL = /[這個們來時會為國說學對開關從東動發經過還進樣點實麼現間長書車門見話讓頭]/gu;
const SIMPLIFIED = /[这个们来时会为国说学对开关从东动发经过还进样点实么现间长书车门见话让头]/gu;

// The language of CJK words, from their letters: Japanese where there is
// kana, Korean where there is Hangul, else Chinese for Han, Traditional
// where its own characters outnumber the Simplified ones. "ja", "ko",
// "zh-Hans", "zh-Hant", or "" for words with none of them.
function cjkLanguage(texts) {
  const text = texts.join(" ");
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return "ja";
  if (/\p{Script=Hangul}/u.test(text)) return "ko";
  if (!/\p{Script=Han}/u.test(text)) return "";
  return (text.match(TRADITIONAL) || []).length > (text.match(SIMPLIFIED) || []).length ? "zh-Hant" : "zh-Hans";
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

// Where a zero width joiner or non joiner (U+200D, U+200C) is needed, as the
// lookarounds of a pattern. Anywhere else one shows nothing, and a row of
// them can spell words no screen shows. The scripts written from right to
// left, those of India and South East Asia and Mongolian need one beside a
// letter, a mark or a digit of theirs, on either side, as Persian parts a
// word after a digit or a Latin name too, and an emoji needs the joiner
// between two of its parts. A mark or a sign that such a script shares with
// Latin, Greek, Cyrillic or Chinese, as the diaeresis of an ä written as two
// characters, needs none, and neither does a letter no screen shows.
const scripts = (names) => names.map((name) => `\\p{Script_Extensions=${name}}`).join("");
const JOINING = scripts(["Arabic", "Hebrew", "Syriac", "Thaana", "Nko", "Adlam", "Mandaic", "Mongolian", "Phags_Pa", "Devanagari", "Bengali", "Gurmukhi", "Gujarati", "Oriya", "Tamil", "Telugu", "Kannada", "Malayalam", "Sinhala", "Tibetan", "Myanmar", "Khmer", "Balinese", "Javanese", "Chakma", "Meetei_Mayek", "Newa", "Tirhuta"]);
const NEEDS_JOINER = String.raw`(?![\ufff9-\ufffb\u{13430}-\u{1343f}\p{Default_Ignorable_Code_Point}${scripts(["Latin", "Greek", "Cyrillic", "Han"])}])[${JOINING}]`;
const JOINS = [
  String.raw`(?<=${NEEDS_JOINER})[\u200c\u200d]`,
  String.raw`(?<![\u200c\u200d])[\u200c\u200d](?=${NEEDS_JOINER})`,
  String.raw`(?<=[\p{Extended_Pictographic}\p{Emoji_Modifier}]\ufe0f?)\u200d(?=\p{Extended_Pictographic})`,
].join("|");
const UNNEEDED_JOINER = new RegExp(`(?=[\\u200c\\u200d])(?!${JOINS})[\\u200c\\u200d]`, "gu");
const NEEDED_HERE = new RegExp(JOINS, "uy");

// Text from outside, a words file's words above all, without the characters
// that do not show, which can hide words from a person who reads the kit's
// files while an agent reads them, or turn the words around (kit lessons
// 3.18; easybrandkit's withoutHidden, lib/text.js at 1219c04, but for the
// joiners). A byte order mark is a space, as between two words.
// Unicode tags spell ASCII no screen shows, so they go, but for the tag
// sequences of the flags of England, Scotland and Wales. Every other default
// ignorable character goes too (as the soft hyphen, the Hangul fillers, the
// zero width space, the marks, embeddings, overrides and isolates of bidi
// text, the word joiner and the code points kept for more of them), and so do
// the interlinear annotation characters and the format controls of Egyptian
// hieroglyphs. A variation selector stays only right after a character it is
// made for: the text and emoji presentation selectors after an emoji or a
// keycap's digit, # or *, the others after an ideograph, which keeps one, as
// Japanese names need it, Mongolian's free variation selectors after a
// Mongolian letter, and its vowel separator between two. One after any other
// character, or a run of them, which can carry bytes no screen shows, goes.
// The zero width joiner and non joiner stay, one at a time, where a script or
// an emoji needs them (JOINS). Each text is cleaned as a whole, so one that
// starts with a selector loses it.
function withoutHidden(text) {
  return String(text)
    .replace(/\ufeff/g, " ")
    .replace(/(\u{1f3f4}\u{e0067}\u{e0062}(?:\u{e0065}\u{e006e}\u{e0067}|\u{e0073}\u{e0063}\u{e0074}|\u{e0077}\u{e006c}\u{e0073})\u{e007f})|[\u{e0000}-\u{e007f}]/gu, (all, flag) => flag || "")
    .replace(/(?![\u180b-\u180f\u200c\u200d\ufe00-\ufe0f\u{e0020}-\u{e007f}\u{e0100}-\u{e01ef}])[\p{Default_Ignorable_Code_Point}\ufff9-\ufffb\u{13430}-\u{1343f}]/gu, "")
    .replace(/(\p{Extended_Pictographic}|[#*0-9])([\ufe0e\ufe0f])|(\p{Ideographic})([\ufe00-\ufe0f\u{e0100}-\u{e01ef}])|[\ufe00-\ufe0f\u{e0100}-\u{e01ef}]/gu, (all, emoji, presentation, ideograph, variant) => (emoji ? emoji + presentation : ideograph ? ideograph + variant : ""))
    .replace(/((?=\p{L})\p{Script=Mongolian})([\u180b-\u180d\u180f])|((?=\p{L})\p{Script=Mongolian})\u180e(?=(?=\p{L})\p{Script=Mongolian})|[\u180b-\u180f]/gu, (all, letter, variant, before) => (letter ? letter + variant : before ? `${before}\u180e` : ""))
    .replace(/([\u200c\u200d])[\u200c\u200d]+/gu, "$1")
    .replace(UNNEEDED_JOINER, "");
}

// A name as a report, a subtitle file or a terminal shows it: a file's or
// a folder's, a font's from a kit, a font file or this machine, or text a
// program sent. Each run of control characters (C0, DEL and C1) and of line
// and paragraph separators is a space, so the name stays on its line, and
// each character that does not show (kit lessons 3.18: the bidi controls,
// the zero width characters, the byte order mark, Unicode's tags and the
// other default ignorable characters, the interlinear annotation
// characters and the format controls of Egyptian hieroglyphs) is a ?, so
// a name turns no text around and hides nothing, and one that differs by
// such a character is seen to differ, as a path is never cleaned of it.
// A joiner where a script or an emoji needs it, and a variation selector
// after the character it is made for, stay, as withoutHidden keeps them, so a
// Persian or an emoji name shows as it is.
const LINE_OR_CONTROL = /[\u{0}-\u{1f}\u{7f}-\u{9f}\u{2028}\u{2029}]+/gu;
const HIDDEN = /[\p{Default_Ignorable_Code_Point}\u{fff9}-\u{fffb}\u{13430}-\u{1343f}]/gu;
function keptHidden(c, at, all) {
  if (c === "\u{200c}" || c === "\u{200d}") {
    NEEDED_HERE.lastIndex = at;
    return NEEDED_HERE.test(all);
  }
  const p = Array.from(all.slice(Math.max(0, at - 2), at)).pop() || "";
  if (!p) return false;
  if (c === "\u{fe0e}" || c === "\u{fe0f}") return /\p{Extended_Pictographic}|[#*0-9]|\p{Ideographic}/u.test(p);
  if (/[\u{fe00}-\u{fe0d}\u{e0100}-\u{e01ef}]/u.test(c)) return /\p{Ideographic}/u.test(p);
  if (/[\u{180b}-\u{180f}]/u.test(c)) return /(?=\p{L})\p{Script=Mongolian}/u.test(p);
  return false;
}
const shown = (name) => String(name).replace(LINE_OR_CONTROL, " ").replace(HIDDEN, (c, at, all) => (keptHidden(c, at, all) ? c : "?"));

module.exports = { clusters, width, characters, spaced, join, endsSentence, endsClause, cjkLanguage, arabicIn, scriptsIn, withoutHidden, shown, SPACELESS, ARABIC, RTL };
