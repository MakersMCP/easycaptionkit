"use strict";

// CAPTIONS.md's prose writes every name and word from outside as Markdown
// on one line (kit lessons 3.18's Markdown clause; the lead, 2026-12-16):
// the names of the video, the words file, a font file and launch-film's
// timeline, the fonts' families, styles and PostScript names from a kit,
// Chrome and this machine, the license facts, the words of a caption, the
// letters shown as boxes and the notes. A comment, a link, an image,
// emphasis, backticks, a # where a line starts and a | in any of them
// leave the rendered file's structure as it is with plain names: the same
// headings, list items and table rows, and the same code spans, links and
// cells, which a small CommonMark reader below finds line by line.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { spawnSync } = require("node:child_process");
const h = require("./helpers");
const { captionsMarkdown, subtitlesMarkdown } = require("../skills/easycaptionkit/scripts/lib/report");
const { captionLayout } = require("../skills/easycaptionkit/scripts/lib/places");
const { findChrome } = require("../skills/easycaptionkit/scripts/lib/chrome");

// The structure a CommonMark renderer gives a file, line by line: the
// block a line starts (a heading, a list item, a quote, a table row, a
// rule, text or nothing) and, outside backslash escapes and code spans,
// the inline Markdown it opens: a code span, a backtick run that opens
// none, a comment, HTML or an autolink, an entity, the brackets of a link
// or an image, emphasis, strikethrough and a table's cell. Plain letters
// open none, so a file whose names and words are escaped has the
// structure of one with plain names. A &lt; and a &amp;, as the file writes a
// < and the & of an entity in them, are that character and no more.
// A list item's own text can start a block of its own, a heading, a list
// or a quote, as "- 1. x" holds a list in the item.
function blockOf(line) {
  if (/^ {0,3}(?:(?:[-*_][ \t]*){3,}|=+)$/.test(line)) return "rule";
  if (/^ {0,3}#{1,6}(?:[ \t]|$)/.test(line)) return "heading";
  const item = /^ *(?:[-+*]|\d{1,9}[.)])(?:[ \t]+|$)/.exec(line);
  if (item) {
    const inner = blockOf(line.slice(item[0].length));
    return inner === "text" || inner === "" ? "item" : `item>${inner}`;
  }
  if (/^ {0,3}>/.test(line)) return "quote";
  if (/^ {0,3}\|/.test(line)) return "row";
  return line.trim() ? "text" : "";
}

function structure(text) {
  return text.split("\n").map((line) => {
    const block = blockOf(line);
    const inline = [];
    let i = 0;
    while (i < line.length) {
      const rest = line.slice(i);
      const c = line[i];
      if (c === "\\" && /^[!-/:-@[-`{-~]$/.test(line[i + 1] || "")) {
        i += 2;
        continue;
      }
      if (c === "`") {
        // The next run of as many backticks, no more and no fewer, closes the span.
        const run = /^`+/.exec(rest)[0].length;
        let j = i + run;
        let close = -1;
        while (j < line.length) {
          if (line[j] !== "`") {
            j++;
            continue;
          }
          const other = /^`+/.exec(line.slice(j))[0].length;
          if (other === run) {
            close = j;
            break;
          }
          j += other;
        }
        inline.push(close >= 0 ? "code" : "ticks");
        i = close >= 0 ? close + run : i + run;
        continue;
      }
      const tag = /^<(?:!--|![A-Za-z]|\?|\/?[A-Za-z][A-Za-z0-9-]*(?=[\s/>])|[A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*>)/.exec(rest);
      if (tag) {
        inline.push(tag[0] === "<!--" ? "comment" : tag[0].endsWith(">") ? "autolink" : "html");
        i += tag[0].length;
        continue;
      }
      const entity = /^&(?!lt;|amp;)(?:#\d{1,7}|#[xX][\da-fA-F]{1,6}|[A-Za-z][A-Za-z\d]{1,31});/.exec(rest);
      if (entity) {
        inline.push("entity");
        i += entity[0].length;
        continue;
      }
      if (c === "!" && line[i + 1] === "[") {
        inline.push("![");
        i += 2;
        continue;
      }
      if ("[]*~|".includes(c)) inline.push(c);
      else if (c === "_" && !(/[\p{L}\p{N}]/u.test(line[i - 1] || "") && /[\p{L}\p{N}]/u.test(line[i + 1] || ""))) inline.push("_");
      i++;
    }
    return [block, ...inline].join(" ");
  });
}

// What a name or a word holds: a comment, a link, an image, emphasis of
// both kinds, a code span, strikethrough, an entity, a cell, HTML and a
// list's number, and a # where it starts, as a name that starts a line of
// a note or a heading does. A file's name takes no slash, a font's family
// no < or >, and a font asked for by name no ; either.
const NAME = "# n <!-- c --> [l](e.x) ![i](i.png) *e* _e_ **b** `t` ~~s~~ &amp; | <b>x 1. y";
const FAMILY = "# f [l](e.x) ![i](i.png) *e* _e_ `t` ~~s~~ &amp; | 1. z";
const ASKED = "# f [l](e.x) ![i](i.png) *e* _e_ `t` ~~s~~ | z";
const WORDS = "#start <!--c--> [l](e.x) ![i](i.png) *e* _e_ `t` ~~s~~ &amp; | <b>x</b> 1.";

// The facts of CAPTIONS.md, with names and words that hold Markdown, or plain ones.
function factsOf(hostile, more = () => ({})) {
  const N = (base) => (hostile ? `${NAME} ${base}` : base);
  const F = (base) => (hostile ? `${FAMILY} ${base}` : base);
  const W = (text) => (hostile ? `${WORDS} ${text}` : text);
  const place = captionLayout(1080, 1920, ["tiktok"], { style: "karaoke", size: 6.5, lines: 2 });
  const license = { family: F("Brandface"), status: hostile ? `${FAMILY} status` : "status", name: N("EULA"), url: `https://example.com/eula/${hostile ? encodeURIComponent(NAME) : "x"}`, maker: N("Example Type"), copyright: N("Copyright Example Type"), basis: N("the file sells or restricts itself"), from: N("example.com"), free: { family: F("Inter"), from: N("Google Fonts"), license: N("OFL-1.1") } };
  const look = { family: F("Brandface"), weight: 700, from: "fonts.css", faces: [{ family: F("Brandface"), file: `/k/files/${N("brand.woff2")}`, name: `files/${N("brand.woff2")}`, weight: [100, 900], italic: false }], textColor: "#ffffff", highlight: "#ffd23f", highlightMode: "text", highlightFrom: "given", box: false, license, listed: [F("Brandface")] };
  const rerun = { program: "PRINT", video: N("v.mp4"), words: N("w.json"), places: ["tiktok"], style: "karaoke" };
  const base = {
    tool: "easycaptionkit test",
    out: N("out"),
    video: { file: N("v.mp4") },
    output: { width: 1080, height: 1920, fps: 30, duration: 2, encoder: "libx264", audio: [] },
    source: { file: N("w.json"), about: "a JSON list of words with times", count: 3, byWord: true, origin: { file: N("first.srt"), format: "srt" } },
    style: "karaoke",
    drawnWith: "chrome",
    look,
    places: place.zones,
    layout: { ...place, zones: undefined, maxChars: 14, lines: 2, assMaxChars: 14, assCues: 1 },
    band: null,
    reach: null,
    cues: [{ n: 1, lines: ["two words"] }],
    sheet: 1,
    moment: 1,
    fontsDrawn: [{ family: F("Brandface"), glyphs: 5, custom: true }, { family: F("Noto Sans CJK JP"), glyphs: 2, custom: false, postScriptName: N("NotoSansCJKjp-Regular") }],
    boxes: [{ letter: "\u{1f680}", cue: 1 }, { letter: hostile ? "<" : "x", cue: 2 }],
    reading: { median: 10, fastest: 30, comfort: 17, limit: 20, fast: [{ n: 1, start: 0.5, cps: 30, text: W("open the board") }] },
    // Notes that start with a name: a #, a list's hyphen, plus and number there start no heading or list in the item.
    notes: [`${N("clip.timeline.json")}, next to the video, could not be read (permission denied), so it was not copied as captioned.timeline.json.`, `${N("a note")} that starts with a name`, ...["- ", "+ ", "1. ", "2) ", "> "].map((lead) => `${hostile ? lead : ""}name.mp4 is a name`)],
    rerun,
    timelineCopied: false,
    // With a comma, as the row names no filter for a folder with signs like NAME's.
    assFonts: N("../fonts, new/files"),
  };
  return { ...base, ...more(F, N, base) };
}

test("every name and word CAPTIONS.md shows is written as Markdown on one line: a comment, a link, an image, emphasis, backticks, a # where a line starts and a | in any of them leave its structure as it is with plain names, in every way the file names its fonts, their license and the words", () => {
  const ways = {
    "Chrome, a font of fonts.css under a commercial license with a free font, a fallback lighter than asked and boxes": () => ({}),
    "Chrome, a font asked for by name that this machine lacks": (F, N, base) => ({ look: { ...base.look, family: F("Brand Sans"), from: "machine", faces: [], license: null }, fontsDrawn: [{ family: F("DejaVu Sans"), glyphs: 7, custom: false, postScriptName: "DejaVuSans-Bold" }], fontFirst: F("Liberation Sans") }),
    "Chrome, no font asked for, the first of the list and others": (F, N, base) => ({ look: { ...base.look, family: "", from: "default", faces: [], license: null }, fontFirst: F("Liberation Sans"), fontsDrawn: [{ family: F("Liberation Sans"), glyphs: 5, custom: false }, { family: F("Noto Sans CJK JP"), glyphs: 2, custom: false, postScriptName: N("NotoSansCJKjp-Light") }] }),
    "libass, a font asked for by name that fontconfig gives another for, with fallbacks": (F, N, base) => ({ drawnWith: "libass", look: { ...base.look, family: F("Brand Sans"), from: "machine", faces: [], license: null }, libassFont: { family: F("DejaVu Sans"), style: N("Bold") }, assFallbacks: [{ family: F("Noto Sans Georgian"), letters: 2 }], assLetters: { total: 8, own: 6 }, fontsDrawn: [] }),
    "libass, no font asked for, and fontconfig's fonts": (F, N, base) => ({ drawnWith: "libass", look: { ...base.look, family: "", from: "default", faces: [], license: null }, libassFont: { family: F("DejaVu Sans"), style: N("Bold") }, assFallbacks: [{ family: F("Noto Sans Georgian"), letters: 2 }], assLetters: { total: 8, own: 6 }, fontsDrawn: [] }),
    "libass, a font of fonts.css that captions.ass names by the family in its file, which sets none of the letters": (F) => ({ drawnWith: "libass", assFamily: F("Brand Face Pro"), assFallbacks: [{ family: F("Noto Sans JP"), letters: 3 }], assLetters: { total: 3, own: 0 }, fontsDrawn: [], boxes: [] }),
    "a font of fonts.css with no fonts.json beside it": (F, N, base) => ({ look: { ...base.look, license: null } }),
    "a font asked for by name that came from this machine": (F, N, base) => ({ look: { ...base.look, family: F("Brand Sans"), from: "machine", faces: [], license: null }, fontsDrawn: [{ family: F("Brand Sans"), glyphs: 7, custom: false }], fontFirst: F("Brand Sans") }),
  };
  for (const [way, more] of Object.entries(ways)) {
    const facts = (hostile) => factsOf(hostile, more);
    const [plain, hostile] = [facts(false), facts(true)];
    for (const [kind, render] of [["CAPTIONS.md of a captioned video", captionsMarkdown], ["CAPTIONS.md of subtitles", (f) => subtitlesMarkdown({ ...f, subtitlesOnly: true, frame: { width: 1080, height: 1920 } })]]) {
      const [a, b] = [render(plain), render(hostile)];
      assert.deepEqual(structure(b), structure(a), `${way}, ${kind}:\n${b}`);
      // The names are there, escaped.
      assert.ok(b.includes("\\# n &lt;!-- c --\\> \\[l\\](e.x) !\\[i\\](i.png) \\*e\\* \\_e\\_ \\*\\*b\\*\\* \\`t\\` \\~\\~s\\~\\~ &amp;amp; \\| &lt;b\\>x 1. y"), `${way}, ${kind}: a name escaped`);
    }
  }
  // The words of a caption too, and a family, a license fact and an address.
  const md = captionsMarkdown(factsOf(true));
  assert.ok(md.includes('"\\#start &lt;!--c--\\> \\[l\\](e.x) !\\[i\\](i.png) \\*e\\* \\_e\\_ \\`t\\` \\~\\~s\\~\\~ &amp;amp; \\| &lt;b\\>x&lt;/b\\> 1. open the board"'), md);
  assert.match(md, /^- Font: \\# f \\\[l\\\]\(e\.x\) !\\\[i\\\]\(i\.png\) \\\*e\\\* \\_e\\_ \\`t\\` \\~\\~s\\~\\~ &amp;amp; \\\| 1\. z Brandface 700, from fonts\.css/m);
  assert.match(md, /^easyfontkit read .* \(<https:\/\/example\.com\/eula\/%23%20n%20%3C!--%20c%20--%3E%20%5Bl%5D\(e\.x\)%20!%5Bi%5D\(i\.png\)%20\*e\*%20_e_%20\*\*b\*\*%20%60t%60%20~~s~~%20%26amp%3B%20%7C%20%3Cb%3Ex%201\.%20y>\)\.$/m);
  // A note that starts with a name starts no heading of its own in its list item.
  assert.match(md, /^- \\# n &lt;!-- c/m);
  // Plain names, letters, digits and an underscore between two of them, read as they did.
  assert.ok(captionsMarkdown(factsOf(false)).includes("# Captions for v.mp4"));
  const { shown } = require("../skills/easycaptionkit/scripts/lib/text");
  assert.equal(shown("my_film_2.mp4"), "my_film_2.mp4");
});

// GitHub makes a link of a web address in words by itself, and takes a backslash
// right after it for a part of the address: its own renderer made a picture of
// "http://a.example/\\<img src=x\\>" on 2026-12-22, and none of what stands here.
// Between angle brackets it takes a reference for its character.
test("what follows a web address in a name, a license or a caption's words stays text in CAPTIONS.md as GitHub shows it, HTML too, and an address stays that address with a character reference in it, as the &copy; of ?a=1&copy;=2", () => {
  const said = "http://a.example/<img src=http://b.example/p.png>";
  const license = { family: "Inter", status: "commercial", name: `EULA ${said} &shy; & Co; &#173;`, url: "https://example.com/eula?a=1&copy;=2&#173;&#xAD;&b=3&c;d", maker: "Maker" };
  const md = captionsMarkdown(factsOf(false, (F, N, base) => ({ look: { ...base.look, license }, reading: { ...base.reading, fast: [{ n: 1, start: 0.5, cps: 30, text: `see ${said}` }] }, notes: [`${said} is a name`] })));
  assert.ok(md.includes("EULA http://a.example/&lt;img src=http://b.example/p.png\\> &amp;shy; & Co; &\\#173;"), md);
  assert.ok(md.includes("(<https://example.com/eula?a=1&amp;copy;=2&amp;#173;&amp;#xAD;&b=3&amp;c;d>)"), md);
  assert.ok(md.includes('"see http://a.example/&lt;img src=http://b.example/p.png\\>"'), md);
  assert.match(md, /^- http:\/\/a\.example\/&lt;img src=http:\/\/b\.example\/p\.png\\> is a name/m);
  assert.doesNotMatch(md, /<img|\\</);
});

// ffmpeg reads a \ in a filter as an escape and a colon as the end of an option,
// so "..\..\fonts" is "....fonts" to it, and "D:\fonts" none at all.
test("on Windows CAPTIONS.md names the folder of the font of captions.ass with /, as ffmpeg's ass filter takes it for its fontsdir, and names no filter for a folder on another drive", (t) => {
  const platform = Object.getOwnPropertyDescriptor(process, "platform");
  t.after(() => Object.defineProperty(process, "platform", platform));
  const row = (assFonts, value) => {
    Object.defineProperty(process, "platform", { ...platform, value });
    return / a file of fonts\.css in (.*?), and a player needs /.exec(captionsMarkdown(factsOf(false, () => ({ assFonts }))))[1];
  };
  const filter = ", the folder ffmpeg's ass filter takes as its fontsdir, as `ass=captions.ass:fontsdir=<that folder>:shaping=complex` run in this folder does";
  assert.equal(row("..\\..\\fonts\\files", "win32"), `\`../../fonts/files\` from this folder${filter}`);
  assert.equal(row("D:\\fonts\\files", "win32"), "`D:/fonts/files` from this folder");
  assert.equal(row("../fonts/files", "linux"), `\`../fonts/files\` from this folder${filter}`);
  // Elsewhere a \ is a letter of a name, and an escape in a filter still.
  assert.equal(row("../a\\b/files", "linux"), "`../a\\b/files` from this folder");
});

// Each of these ends the option, the filter or the quoting in ffmpeg's reading
// of it: "../it's/files" drew in another font, "../a,b/files" was refused.
test("CAPTIONS.md names no filter for a folder of fonts whose path ffmpeg would take for more than a path", () => {
  const row = (assFonts) => / a file of fonts\.css in (.*?), and a player needs /.exec(captionsMarkdown(factsOf(false, () => ({ assFonts }))))[1];
  for (const sign of ["'", ",", ";", "[", "]", ":"]) assert.equal(row(`../a${sign}b/files`), `\`../a${sign}b/files\` from this folder`, sign);
  assert.match(row("../a b (2) & c=d/files"), / from this folder, the folder ffmpeg's ass filter takes /);
});

test("the README says CAPTIONS.md writes names and words as Markdown on one line", () => {
  const readme = fs.readFileSync(path.join(__dirname, "..", "README.md"), "utf8").replace(/\s+/g, " ");
  assert.ok(readme.includes("CAPTIONS.md writes each name and word so that no character in it starts Markdown of its own, a link, an image, emphasis, code, HTML, a comment, a heading, a list or a table's cell: with a backslash before it, or as `&lt;` or `&amp;`, so the file renders as the kit wrote it."));
});

test("a run's CAPTIONS.md writes the names of its video, its words file, the font kit's family, file and license facts, a font asked for by name and launch-film's timeline, and the words of a fast caption, as Markdown on one line, so it has the structure of a run with plain names", { skip: (!h.hasFfmpeg && "needs ffmpeg") || (process.platform === "win32" && "Windows takes no such names of files") }, () => {
  const libass = / ass /.test(spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout);
  const runs = (hostile) => {
    const base = path.join(h.dir, hostile ? "md-hostile" : "md-plain");
    fs.mkdirSync(base, { recursive: true });
    const at = (name) => path.join(base, hostile ? `${NAME} ${name}` : name);
    const video = at("clip.mp4");
    h.ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=360x640:r=30:d=2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", video]);
    // launch-film's timeline beside it, which this user cannot read, and root finds to be none, so a note names it.
    const timeline = video.replace(/\.mp4$/, ".timeline.json");
    fs.writeFileSync(timeline, "{}");
    fs.chmodSync(timeline, 0);
    // Words fast enough that CAPTIONS.md quotes a caption, the same in both runs, whose lines are looked at below.
    const text = `${WORDS} open the board now and look at every one of them`.split(" ");
    const words = at("words.json");
    fs.writeFileSync(words, JSON.stringify({ words: text.map((word, i) => ({ word, start: +(0.2 + i * 0.06).toFixed(3), end: +(0.25 + i * 0.06).toFixed(3) })) }));
    // With a comma, as CAPTIONS.md names no filter for a folder with signs like NAME's.
    const fonts = at("fonts, new");
    fs.mkdirSync(path.join(fonts, "files"), { recursive: true });
    const file = hostile ? `${NAME} inter.ttf` : "inter.ttf";
    fs.copyFileSync(path.join(h.FIXTURES, "inter-latin-400.ttf"), path.join(fonts, "files", file));
    // fonts.css ends a family at a ;, so the one it names holds none.
    const family = hostile ? `${ASKED} Brandface` : "Brandface";
    fs.writeFileSync(path.join(fonts, "fonts.css"), `@font-face {\n  font-family: "${family.replace(/"/g, "\\\"")}";\n  src: url("files/${encodeURIComponent(file).replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}") format("truetype");\n  font-weight: 400;\n  font-style: normal;\n}\n\n:root {\n  --font-heading: "${family.replace(/"/g, "\\\"")}", sans-serif;\n}\n`);
    const fact = (s) => (hostile ? `${NAME} ${s}` : s);
    fs.writeFileSync(path.join(fonts, "fonts.json"), JSON.stringify({ version: 1, url: "https://example.com/", generator: "easyfontkit 0.1.1", roles: { heading: { family, key: "f" } }, families: [{ key: "f", name: family, cssNames: [family], host: "example.com", license: { status: "commercial", name: fact("EULA"), url: `https://example.com/eula/${hostile ? encodeURIComponent(NAME) : "x"}`, maker: fact("Maker"), basis: fact("basis"), copyright: fact("Copyright") }, free: [{ family: hostile ? `${ASKED} Free` : "Free", from: fact("Google Fonts"), license: fact("OFL-1.1") }] }] }));
    const made = {};
    const go = (label, args, env = {}) => {
      const out = at(label);
      const r = h.run([...args, "--out", out], { cwd: base, env: { ...h.onPath(), ...env } });
      assert.equal(r.status, 0, `${label}: ${r.stderr}`);
      made[label] = fs.readFileSync(path.join(out, "CAPTIONS.md"), "utf8");
    };
    go("subtitles with the font kit", ["subtitles", words, "--video", video, "--fonts", fonts]);
    go("subtitles in a font asked for by name", ["subtitles", words, "--font", hostile ? `${ASKED} Brand` : "Brand"]);
    if (libass) go("a caption drawn by libass", [video, "--words", words, "--fonts", fonts, "--libass"], { CHROME_PATH: "/nonexistent/chrome" });
    else if (findChrome()) go("a caption drawn by Chrome", [video, "--words", words, "--fonts", fonts]);
    return made;
  };
  const [plain, hostile] = [runs(false), runs(true)];
  assert.ok(Object.keys(plain).length >= 2);
  for (const label of Object.keys(plain)) {
    assert.deepEqual(structure(hostile[label]), structure(plain[label]), `${label}:\n${hostile[label]}`);
    assert.ok(hostile[label].includes("\\# n &lt;!-- c --\\> \\[l\\](e.x)"), `${label}: the names, escaped`);
    // The words of the fast captions are text in a list item, and no more.
    const fast = hostile[label].split("\n").filter((line) => / a second: "/.test(line));
    assert.ok(fast.length >= 1, label);
    for (const line of fast) assert.deepEqual(structure(line), ["item"], line);
  }
  const caption = hostile["a caption drawn by libass"] || hostile["a caption drawn by Chrome"];
  if (caption) {
    assert.match(caption, /^- \\# n &lt;!-- c --\\> .* clip\.timeline\.json, next to the video, (?:could not be read|is no launch-film timeline)/m);
    assert.match(caption, /a second: "\\#start &lt;!--c--\\>/);
  }
});
