"use strict";

// fontconfig asked with no font's name on its command line (the owner's
// rule I2, ECK-18 and ECK-19 of the injection audit): fc-match reads the
// family, the weight, the letter and the language from a configuration of
// the kit's own in the run's work folder, and fc-list lists every font
// once, matched here by name. The fonts it gives are the ones the names on
// the command line gave, so the font libass draws with and CAPTIONS.md
// names do not move.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { spawnSync } = require("node:child_process");
const { dir, sq } = require("./helpers");
const look = require("../skills/easycaptionkit/scripts/lib/look");
const boxes = require("../skills/easycaptionkit/scripts/lib/boxes");

const hasFontconfig = process.platform === "linux" && spawnSync("fc-match", ["--version"], { stdio: "ignore" }).status === 0;
const versionOf = () => (spawnSync("fc-match", ["--version"], { encoding: "utf8" }).stderr || "").trim();

// A folder of its own, as a run's work folder is.
let folders = 0;
const folder = () => {
  const at = path.join(dir, `fontconfig-work-${folders++}`);
  fs.mkdirSync(at, { recursive: true });
  return at;
};

// fc-match asked as 0.1.7 asked it, the name on its command line, escaped
// as its fcName escaped a family in a pattern; the answer read as the kit
// reads one.
const FORMAT = "%{family[0]}\t%{style[0]}\t%{file}\t%{index}\t%{outline}";
const fcName = (family) => String(family).replace(/[\\\-:,]/g, "\\$&");
function onCommandLine({ family, weight, charset, lang }, env = process.env) {
  const pattern = `${fcName(family)}${Number.isInteger(charset) ? `:charset=${charset.toString(16)}` : ""}:weight=${weight}${lang ? `:lang=${lang}` : ""}`;
  const r = spawnSync("fc-match", ["-f", FORMAT, pattern], { encoding: "utf8", env });
  if (r.status !== 0 || !r.stdout) return null;
  const [name, style, file, index, outline] = r.stdout.split("\t");
  return { family: name, style: style || "", file, index: Number(index) || 0, outline: outline === "True" };
}

// The configuration run-kit gives every hosted job (Inferne-Deploy
// setup/makersmcp-kits-fonts.conf): the system's fonts and rules, read
// from a FONTCONFIG_FILE of its own.
const RUN_KIT_CONF = `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
<fontconfig>
	<dir>/usr/share/fonts</dir>
	<dir>/usr/local/share/fonts</dir>
	<cachedir>/var/cache/fontconfig</cachedir>
	<cachedir prefix="xdg">fontconfig</cachedir>
	<include ignore_missing="yes">/etc/fonts/conf.d</include>
</fontconfig>
`;

// The families and the letters a run asks fontconfig for: Arial, which the
// kit asks for when no font is named, the families of the kit's lists, ones
// this machine has and ones it has not, names with the signs 0.1.7 escaped
// in a pattern and the ones XML escapes, and letters of each kind a
// caption holds, in the words' language: also letters of other scripts in
// Japanese, Korean or Chinese words, as fontconfig 2.17 adds the locale's
// language weakly after the one asked and gives for a Hebrew, Georgian,
// N'Ko, Canadian syllabics, Tifinagh or Lisu letter, an arrow or a
// mathematical sign the font that one leads to (the verify of 0.2.0, where
// the kit's configuration replaced it and moved them to Noto Sans Hebrew,
// Georgian...).
const FAMILIES = ["Arial", "Helvetica", "Helvetica Neue", "DejaVu Sans", "Liberation Sans", "Noto Sans", "Noto Sans Arabic", "Noto Naskh Arabic", "sans-serif", "Inter", "Geist", "Fontc9e41a", "A & B Sans", "Brand's \"Sans\"", "x-y:z,w", "back\\slash Sans", "Noto $(id) `id` Sans", "--help", "Caf\u{e9} Sans", "\u{65e5}\u{672c} Gothic"];
const OTHER_SCRIPTS = [0x5d0, 0x10d0, 0x7ca, 0x1401, 0x2d30, 0xa4d0, 0x2190, 0x2200];
const LETTERS = [[0x65e5, "ja"], [0x65e5, "zh-cn"], [0x65e5, "zh-tw"], [0xd55c, "ko"], [0x645, ""], [0x6c1, ""], [0x1f680, ""], [0xe9, ""], [0x0915, ""], [0x10fffd, ""], ...OTHER_SCRIPTS.flatMap((code) => ["ja", "ko", "zh-cn", "zh-tw"].map((lang) => [code, lang]))];
const QUERIES = [
  ...FAMILIES.flatMap((family) => [{ family, weight: 200 }, { family, weight: 80 }]),
  ...LETTERS.map(([charset, lang]) => ({ family: "sans-serif", weight: 200, charset, ...(lang ? { lang } : {}) })),
  ...["Noto Sans Arabic", "Noto Naskh Arabic", "DejaVu Sans", "Segoe UI"].map((family) => ({ family, weight: 200, charset: 0x645 })),
];

test("fc-match asked through the kit's configuration gives the font it gave for the name on its command line, for every family, weight, letter and language a run asks, on this machine's fontconfig and under the configuration run-kit gives a hosted job", { skip: !hasFontconfig && "needs fontconfig" }, (t) => {
  t.diagnostic(versionOf());
  const runKit = path.join(dir, "run-kit-fonts.conf");
  fs.writeFileSync(runKit, RUN_KIT_CONF);
  const before = process.env.FONTCONFIG_FILE;
  try {
    for (const conf of [null, runKit]) {
      if (conf) process.env.FONTCONFIG_FILE = conf;
      else delete process.env.FONTCONFIG_FILE;
      const work = folder();
      for (const query of QUERIES) {
        const was = onCommandLine(query);
        assert.deepEqual(look.fcMatch(query, { folder: work }), was, `${JSON.stringify(query)} under ${conf || "the system's configuration"}`);
      }
      // A run's own calls: the font for a name, and for each letter the font lacks.
      for (const family of FAMILIES) {
        for (const weight of [700, 400]) assert.deepEqual(look.machineFont(family, weight, { folder: work }), look.machineFont(family, weight, { match: (q) => onCommandLine(q) }), `${family} ${weight}`);
      }
      for (const [code, lang] of [[0x65e5, "ja"], [0x65e5, "zh-Hans"], [0xd55c, "ko"], [0x645, ""], [0x633, ""], [0x1f680, ""], [0x10fffd, ""], ...OTHER_SCRIPTS.flatMap((code) => ["ja", "ko", "zh-Hans", "zh-Hant"].map((lang) => [code, lang]))]) {
        for (const weight of [700, 400]) assert.deepEqual(look.fallbackFont(code, weight, lang, { folder: work }), look.fallbackFont(code, weight, lang, { match: (q) => onCommandLine(q) }), `${code.toString(16)} ${lang} ${weight}`);
      }
    }
  } finally {
    if (before === undefined) delete process.env.FONTCONFIG_FILE;
    else process.env.FONTCONFIG_FILE = before;
  }
});

test("the configuration names the font XML escaped, then the letter and the language the kit asks for, and reads the configuration in force after its own rule: the file FONTCONFIG_FILE names, else fontconfig's fonts.conf", () => {
  const conf = look.askedConfig({ family: "A & B <\"Sans\"> 'x'", weight: 200, charset: 0x65e5, lang: "ja" }, "/usr/local/lib/makersmcp/fonts.conf");
  assert.match(conf, /<test name="family"><string>easycaptionkitasked<\/string><\/test>/);
  assert.match(conf, /<edit name="family" mode="assign" binding="strong"><string>A &amp; B &lt;&quot;Sans&quot;&gt; &apos;x&apos;<\/string><\/edit>/);
  assert.match(conf, /<edit name="weight" mode="assign" binding="strong"><int>200<\/int><\/edit>/);
  assert.match(conf, /<edit name="charset" mode="assign" binding="strong"><charset><int>26085<\/int><\/charset><\/edit>/);
  // The language goes before the one fontconfig 2.17 adds from the locale, as :lang= on the command line went: assigned, it replaced that one.
  assert.match(conf, /<edit name="lang" mode="prepend" binding="strong"><string>ja<\/string><\/edit>/);
  assert.doesNotMatch(conf, /<edit name="lang" mode="assign"/);
  // Its own rule first, so fontconfig's rules meet the family asked for, then the configuration in force.
  assert.ok(conf.indexOf("</match>") < conf.indexOf('<include ignore_missing="no">/usr/local/lib/makersmcp/fonts.conf</include>'), conf);
  assert.match(look.askedConfig({ family: "Arial", weight: 80 }), /<include ignore_missing="no">(?:fonts\.conf|[^<]+)<\/include>/);
  assert.doesNotMatch(look.askedConfig({ family: "Arial", weight: 80 }), /charset|lang/);
  const before = process.env.FONTCONFIG_FILE;
  try {
    delete process.env.FONTCONFIG_FILE;
    assert.match(look.askedConfig({ family: "Arial", weight: 80 }), /<include ignore_missing="no">fonts\.conf<\/include>/);
    process.env.FONTCONFIG_FILE = "/etc/x & y/fonts.conf";
    assert.match(look.askedConfig({ family: "Arial", weight: 80 }), /<include ignore_missing="no">\/etc\/x &amp; y\/fonts\.conf<\/include>/);
  } finally {
    if (before === undefined) delete process.env.FONTCONFIG_FILE;
    else process.env.FONTCONFIG_FILE = before;
  }
  // A name no XML file can hold is asked of no fontconfig, and no folder asks nothing.
  let ran = false;
  const spy = () => {
    ran = true;
    return null;
  };
  assert.equal(look.fcMatch({ family: "a\u{fffe}b", weight: 200 }, { folder: folder() }), null);
  assert.equal(look.fcMatch({ family: "a\ud800b", weight: 200 }, { folder: folder() }), null);
  assert.equal(look.fcMatch({ family: "Arial", weight: 200 }, { folder: "" }), null);
  // Nor a configuration in force named so.
  const named = process.env.FONTCONFIG_FILE;
  try {
    process.env.FONTCONFIG_FILE = "/etc/fonts/a\u{fffe}.conf";
    assert.equal(look.fcMatch({ family: "Arial", weight: 200 }, { folder: folder() }), null);
  } finally {
    if (named === undefined) delete process.env.FONTCONFIG_FILE;
    else process.env.FONTCONFIG_FILE = named;
  }
  assert.equal(look.machineFont("Arial", 700, { platform: "darwin", match: spy }), null);
  assert.equal(ran, false);
});

test("under a FONTCONFIG_SYSROOT other than /, where fontconfig looks for the kit's configuration inside the sysroot and answers from its own built in one, and with FONTCONFIG_FILE set to nothing, which loads no configuration, fc-match is not asked and no font is named, as 0.1.7 named none for an empty FONTCONFIG_FILE", { skip: (process.platform !== "linux" && "fc-match is asked on Linux alone") }, (t) => {
  const restore = Object.fromEntries(["FONTCONFIG_SYSROOT", "FONTCONFIG_FILE", "PATH", "XDG_CACHE_HOME"].map((name) => [name, process.env[name]]));
  const set = (env) => {
    for (const [name, value] of Object.entries(restore)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    for (const [name, value] of Object.entries(env)) process.env[name] = value;
  };
  try {
    // A sysroot with a font of this machine in its /usr/share/fonts: fontconfig's built in configuration finds it
    // there, so the kit's configuration, not found, gave that font for every family and letter.
    const file = hasFontconfig ? spawnSync("fc-match", ["-f", "%{file}", "DejaVu Sans"], { encoding: "utf8" }).stdout : "";
    if (file && path.isAbsolute(file)) {
      const root = folder();
      fs.mkdirSync(path.join(root, "usr", "share", "fonts"), { recursive: true });
      fs.copyFileSync(file, path.join(root, "usr", "share", "fonts", path.basename(file)));
      // fontconfig keeps what it read of the sysroot in a cache of its own, not the user's.
      set({ FONTCONFIG_SYSROOT: root, XDG_CACHE_HOME: path.join(root, "cache") });
      for (const query of [{ family: "Arial", weight: 200 }, { family: "sans-serif", weight: 200, charset: 0x5d0, lang: "ja" }]) assert.equal(look.fcMatch(query, { folder: folder() }), null, JSON.stringify(query));
      assert.equal(look.machineFont("Arial", 700, { folder: folder() }), null);
      assert.equal(look.fallbackFont(0x5d0, 700, "ja", { folder: folder() }), null);
    } else t.diagnostic("no DejaVu Sans on this machine: the sysroot is asked of a stand-in alone");
    // A stand-in first on PATH, which notes each time it runs: not run under a sysroot or an empty FONTCONFIG_FILE,
    // and run under the sysroot / and with FONTCONFIG_FILE unset, as fontconfig reads the kit's configuration there.
    const bin = folder();
    const calls = path.join(bin, "calls");
    fs.writeFileSync(path.join(bin, "fc-match"), `#!/bin/sh\necho run >> ${sq(calls)}\nprintf '%s' 'Liberation Sans\tBold\t/usr/share/fonts/LiberationSans-Bold.ttf\t0\tTrue'\n`, { mode: 0o755 });
    const runs = () => (fs.existsSync(calls) ? fs.readFileSync(calls, "utf8").split("\n").filter(Boolean).length : 0);
    const PATH = `${bin}${path.delimiter}${restore.PATH}`;
    for (const env of [{ FONTCONFIG_SYSROOT: "/srv/root" }, { FONTCONFIG_SYSROOT: "" }, { FONTCONFIG_SYSROOT: "relative" }, { FONTCONFIG_FILE: "" }, { FONTCONFIG_FILE: "", FONTCONFIG_SYSROOT: "/" }]) {
      set({ ...env, PATH });
      assert.equal(look.fcMatch({ family: "Arial", weight: 200 }, { folder: folder() }), null, JSON.stringify(env));
      assert.equal(runs(), 0, JSON.stringify(env));
    }
    for (const env of [{ FONTCONFIG_SYSROOT: "/" }, {}]) {
      set({ ...env, PATH });
      if (!("FONTCONFIG_SYSROOT" in env)) delete process.env.FONTCONFIG_SYSROOT;
      delete process.env.FONTCONFIG_FILE;
      const before = runs();
      assert.equal(look.fcMatch({ family: "Arial", weight: 200 }, { folder: folder() }).family, "Liberation Sans", JSON.stringify(env));
      assert.equal(runs(), before + 1, JSON.stringify(env));
    }
  } finally {
    set({});
  }
});

test("fc-match and fc-list are given no font's name: fc-list its format alone, and fc-match the kit's own family alone, run in the work folder with FONTCONFIG_FILE at the configuration there by /proc/self/cwd, so neither the name nor the folder's path is on their command lines or in their environment", { skip: (process.platform !== "linux" && "fc-match and fc-list are asked on Linux alone") }, () => {
  // Stand-ins first on PATH, which write what they were given, then answer as fontconfig would.
  const bin = folder();
  const log = path.join(bin, "log");
  const node = process.execPath;
  const said = (answer) => `#!/bin/sh\n${sq(node)} -e 'const fs = require("fs"); let conf = ""; try { conf = fs.readFileSync(process.env.FONTCONFIG_FILE || "/nonexistent", "utf8"); } catch {} fs.appendFileSync(process.argv[1], JSON.stringify({ program: process.argv[2], args: process.argv.slice(3), file: process.env.FONTCONFIG_FILE || null, cwd: process.cwd(), conf }) + "\\n")' ${sq(log)} "$(basename "$0")" "$@"\nprintf '%s' ${sq(answer)}\n`;
  fs.writeFileSync(path.join(bin, "fc-match"), said("Liberation Sans\tBold\t/usr/share/fonts/LiberationSans-Bold.ttf\t0\tTrue"), { mode: 0o755 });
  fs.writeFileSync(path.join(bin, "fc-list"), said("Hostile-Bold\tNoto $(touch PWNED) Sans|\t20-7e\n"), { mode: 0o755 });
  const work = path.join(folder(), "out $(touch PWNED) zqCANARY", ".easycaptionkit-work-1-0000abcd");
  fs.mkdirSync(work, { recursive: true });
  const family = "Noto $(touch PWNED) zqCANARY Sans";
  // In a process of its own, as fc-list's list is read once a process: the font for a name, for a letter, and the
  // letters of a font Chrome names and of every font, as a run asks them.
  const lib = path.join(__dirname, "..", "skills", "easycaptionkit", "scripts", "lib");
  const asked = spawnSync(node, ["-e", `const look = require(${JSON.stringify(path.join(lib, "look"))}); const boxes = require(${JSON.stringify(path.join(lib, "boxes"))}); const [work, family] = process.argv.slice(1); console.log(JSON.stringify([look.machineFont(family, 700, { folder: work }).family, look.fallbackFont(0x65e5, 700, "ja", { folder: work }).family, Boolean(boxes.fontLetters({ family, postScriptName: family + "-Bold" })), Boolean(boxes.fontLetters({ family: "Noto $(touch PWNED) Sans" })), boxes.machineLetters()(0x41)]));`, work, family], { encoding: "utf8", env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` } });
  assert.equal(asked.status, 0, asked.stderr);
  assert.deepEqual(JSON.parse(asked.stdout), ["Liberation Sans", "Liberation Sans", false, true, true]);
  const calls = fs.readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line));
  const matches = calls.filter((c) => c.program === "fc-match");
  assert.equal(matches.length, 2);
  for (const c of matches) {
    assert.deepEqual(c.args, ["-f", FORMAT, "easycaptionkitasked"]);
    assert.equal(c.file, "/proc/self/cwd/fontconfig.conf");
    assert.equal(c.cwd, work);
  }
  // The family and the letter are in the file, which only the run's own user reads.
  assert.match(matches[0].conf, /<string>Noto \$\(touch PWNED\) zqCANARY Sans<\/string>/);
  assert.match(matches[1].conf, /<charset><int>26085<\/int><\/charset>[\s\S]*<string>ja<\/string>/);
  // fc-list once, for every lookup, with its format alone.
  assert.deepEqual(calls.filter((c) => c.program === "fc-list").map((c) => c.args), [["-f", boxes.LIST_FORMAT]]);
  for (const c of calls) assert.ok(!c.args.some((a) => a.includes("zqCANARY")) && !String(c.file).includes("zqCANARY"), JSON.stringify(c));
});

test("on this machine every font is found in fc-list's list by its name as fc-list found it with the name as its pattern: the letters of each PostScript name and each family are the ones it gave", { skip: !hasFontconfig && "needs fontconfig" }, (t) => {
  t.diagnostic(versionOf());
  const fonts = boxes.fontList();
  assert.ok(fonts.length > 0);
  const listed = spawnSync("fc-list", ["-f", "x\\n"], { encoding: "utf8" }).stdout.split("\n").filter(Boolean).length;
  assert.equal(fonts.length, listed, "one line a font, each of three fields");
  const asPattern = (pattern) => (spawnSync("fc-list", ["-f", "%{charset}\\n", pattern], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 }).stdout || "").split("\n").filter((line) => line.trim()).sort();
  const names = [...new Set(fonts.flatMap((f) => [`ps\0${f.postScriptName}`, ...f.families.map((name) => `family\0${name}`)]))].map((n) => n.split("\0"));
  // Every fourth name, so the test takes seconds on a machine with hundreds of fonts, and each name in other letters
  // and spaces, which fontconfig takes too.
  const sample = names.filter((_, i) => i % 4 === 0);
  for (const [kind, name] of [...sample, ...sample.slice(0, 20).map(([k, n]) => [k, n.toUpperCase().replace(/ /g, "")])]) {
    if (!name) continue;
    const given = kind === "ps" ? { postScriptName: name } : { family: name };
    const was = asPattern(kind === "ps" ? `:postscriptname=${fcName(name)}` : `:family=${fcName(name)}`);
    assert.deepEqual(boxes.fontCharsets(given).sort(), was, `${kind} ${name}`);
  }
});

test("a font whose PostScript name holds a tab and line breaks is one line of fc-list's list, its name with spaces for them, so it writes no line of another name with letters of its choosing that the box count would read", { skip: (!hasFontconfig || spawnSync("fc-pattern", ["--version"], { stdio: "ignore" }).status !== 0) && "needs fontconfig's fc-pattern" }, (t) => {
  t.diagnostic(versionOf());
  // fc-pattern writes a pattern in the list's format as fc-list writes a font: one named to forge the line of a
  // Victim-Bold with every letter.
  const r = spawnSync("fc-pattern", ["-f", boxes.LIST_FORMAT, ":postscriptname=Evil\nVictim-Bold\tVictim|\t0-10ffff\r\nx:family=Plain:charset=41"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.split("\n").length, 2, JSON.stringify(r.stdout));
  const fonts = boxes.fontList({ list: () => r.stdout });
  assert.deepEqual(fonts, [{ postScriptName: "Evil Victim-Bold Victim| 0-10ffff  x", families: ["Plain"], charset: "41" }]);
});
