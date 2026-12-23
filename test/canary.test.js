"use strict";

// The canary of I9 in the injection plan (the owner's rule of 2026-11-23):
// every way easycaptionkit starts, --params - on stdin, --params-once and
// --params with a file, and SKILL.md's run of a copy of the skill, runs with
// a unique canary in every outside value, the names of the video, the words
// file, the out folders, the brand and font kits and the font file, the
// fonts' families in brand.json, fonts.css and fonts.json, the font asked
// for by name and the words themselves. While they run, /proc is read every
// 50 ms, and a preload notes every program the kit starts, which sees what
// 50 ms misses, as fc-match, and strace, where it is here, every program
// Chrome starts or tries to start: no process holds the canary in its
// command line or its environment but as part of an absolute path given to
// ffmpeg or ffprobe, the one place the owner's rule I3 lets a local run's own
// file names go; Chrome's profile folder, which stands on Chrome's command
// line, is under TMPDIR, which holds no canary. A --params-once file is
// gone before the first program starts, and the files the runs write hold
// the canary only where the kit writes the user's text as data: CAPTIONS.md,
// captions.json, words.json and the subtitle files.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { spawn, spawnSync } = require("node:child_process");
const h = require("./helpers");
const { findChrome } = require("../skills/easycaptionkit/scripts/lib/chrome");

const skip = (process.platform !== "linux" && "reads /proc") || (!h.hasFfmpeg && "needs ffmpeg") || (!findChrome() && "needs Chrome");
const PRELOAD = path.join(__dirname, "fixtures", "canary-spawns.js");

// Where strace may follow a program and every program it starts, as Linux
// lets a process trace its own children, stopping it at its starts of programs
// alone (--seccomp-bpf, strace 5.3), not at each call of the system: "", else
// why not.
function noStrace() {
  const probe = spawnSync("strace", ["-f", "--seccomp-bpf", "-qq", "-e", "trace=execve", "-o", "/dev/null", "--", "true"], { encoding: "utf8", timeout: 30_000 });
  return probe.status === 0 ? "" : `no strace that may follow a program here: ${String(probe.stderr || probe.error).trim()}`;
}

// Chrome under strace, through a script CHROME_PATH names, which writes a file
// for each process, `log` and its pid, so no line of one is cut by another's.
// Chrome alone, as strace slows the encodes down, and ffmpeg, ffprobe, fc-match
// and fc-list start no program.
function tracedChrome(log) {
  const wrapper = `${log}-chrome`;
  fs.writeFileSync(wrapper, `#!/bin/sh\nexec strace -f -ff --seccomp-bpf -qq -s 65536 -e trace=execve,execveat -e signal=none -o ${h.sq(log)} -- ${h.sq(findChrome())} "$@"\n`, { mode: 0o755 });
  return wrapper;
}
const execsOf = (log) =>
  fs
    .readdirSync(path.dirname(log))
    .filter((name) => name.startsWith(`${path.basename(log)}.`))
    .flatMap((name) => fs.readFileSync(path.join(path.dirname(log), name), "utf8").split("\n"))
    .filter((line) => line.startsWith("exec"));

// Every 50 ms, each process this user may read: the canary in its command
// line or its environment, other than as part of an absolute path given to
// ffmpeg or ffprobe. A process that holds it is named by its pid, its
// program and the argument or the variable that holds it, never by their
// text, which would carry the machine's own variables into a test's log.
// The watcher counts the times it read /proc through, and notes whether it
// met the kit's own process, one of `scripts` run by node, and Chrome's,
// each with `marker` in its environment, as the runs of this test have it
// and no other process: a watcher that reads nothing, or too seldom to
// meet them, fails the test rather than passing it with nothing seen.
function watcher(canary, { marker, scripts }) {
  const seen = [];
  const met = new Set();
  let scans = 0;
  const look = () => {
    let pids = [];
    try {
      pids = fs.readdirSync("/proc").filter((n) => /^\d+$/.test(n));
    } catch {
      return;
    }
    for (const pid of pids) {
      let cmdline;
      let environ = "";
      try {
        cmdline = fs.readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0");
      } catch {
        continue;
      }
      try {
        environ = fs.readFileSync(`/proc/${pid}/environ`, "utf8");
      } catch {
        // Another user's.
      }
      const program = path.basename(cmdline[0]);
      if (environ.split("\0").includes(marker)) {
        if (cmdline.some((a) => scripts.includes(a))) met.add("kit");
        if (/chrom/i.test(program)) met.add("Chrome");
      }
      for (const variable of environ.split("\0")) if (variable.includes(canary)) seen.push(`${pid} ${program}: variable ${variable.split("=")[0]}`);
      if (!cmdline.some((a) => a.includes(canary))) continue;
      const tolerated = /^ff(mpeg|probe)$/.test(program) && cmdline.every((a) => !a.includes(canary) || path.isAbsolute(a));
      if (!tolerated) cmdline.forEach((a, i) => a.includes(canary) && seen.push(`${pid} ${program}: argument ${i}`));
    }
    scans += 1;
  };
  look();
  const timer = setInterval(look, 50);
  return () => {
    clearInterval(timer);
    look();
    return { seen, scans, met: [...met].sort() };
  };
}

// The kit, or a copy's script, started with the preload, in `cwd`.
function runAsync(script, argv, { input, env, cwd }) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["--require", PRELOAD, script, ...argv], { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.stdin.on("error", () => {});
    child.stdin.end(input);
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

test("the canary of I9: captioning with Chrome and with libass, subtitles with and without a video, styles and a dry run, given through --params -, --params-once, --params and SKILL.md's run of a copy of the skill, put no outside value on any process's command line or into its environment but the absolute paths ffmpeg and ffprobe are given, a --params-once file is gone before the first program starts, and the runs write the values only where they write the user's text", { skip }, async (t) => {
  const canary = `zqc${process.pid}k${Date.now().toString(36)}`;
  const base = path.join(h.dir, "canary");
  fs.mkdirSync(base, { recursive: true });
  const at = (name) => path.join(base, name.replace("CANARY", canary));
  // The video, with launch-film's timeline beside it, and the words, the canary in their names and the words.
  const video = at("clip CANARY.mp4");
  h.ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=360x640:r=30:d=3", "-f", "lavfi", "-i", "sine=f=440:d=3", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-c:a", "aac", "-shortest", video]);
  fs.writeFileSync(at("clip CANARY.timeline.json"), JSON.stringify({ fps: 30, clips: [{ id: "one", at: 0 }, { id: "two", at: 1.5 }] }));
  const words = at("words CANARY.json");
  fs.writeFileSync(words, JSON.stringify({ words: h.evenWords(`open the ${canary} board \u{65e5}\u{672c}`, { start: 0.2 }) }));
  // A brand kit whose heading and body fonts are asked for by name, and a font kit whose family, file and free font
  // hold the canary, under a commercial license, so CAPTIONS.md names the free font.
  const brand = at("brand CANARY");
  fs.mkdirSync(brand, { recursive: true });
  fs.writeFileSync(path.join(brand, "brand.json"), JSON.stringify({ version: 1, url: "https://example.com/", name: "Example", generator: "easybrandkit 0.4.0", colors: [{ hex: "#e4572e", role: "button" }], fonts: { heading: `Head ${canary}`, body: `Body ${canary}` } }));
  const fonts = at("fonts CANARY");
  const file = `inter ${canary}.ttf`;
  fs.mkdirSync(path.join(fonts, "files"), { recursive: true });
  fs.copyFileSync(path.join(h.FIXTURES, "inter-latin-400.ttf"), path.join(fonts, "files", file));
  const family = `Fam ${canary}`;
  fs.writeFileSync(path.join(fonts, "fonts.css"), `@font-face {\n  font-family: "${family}";\n  src: url("files/${file}") format("truetype");\n  font-weight: 400;\n  font-style: normal;\n}\n\n:root {\n  --font-heading: "${family}", sans-serif;\n}\n`);
  fs.writeFileSync(path.join(fonts, "fonts.json"), JSON.stringify({ version: 1, url: "https://example.com/", generator: "easyfontkit 0.1.1", roles: { heading: { family, key: "f" } }, families: [{ key: "f", name: family, cssNames: [family], host: "example.com", license: { status: "commercial", name: "", url: "https://example.com/eula", maker: "Example Type", basis: "the file sells or restricts itself", copyright: "Copyright Example Type" }, free: [{ family: `Free ${canary}`, from: "Google Fonts", license: "OFL-1.1" }] }] }));
  const font = `Font ${canary}`;
  // A copy of the skill, as an assistant has it, where SKILL.md's run starts.
  const skill = path.join(h.dir, "canary-skill");
  fs.cpSync(path.join(__dirname, "..", "skills", "easycaptionkit"), skill, { recursive: true });
  fs.writeFileSync(path.join(h.dir, "canary-words.txt"), canary);
  const spawns = path.join(h.dir, "canary-spawns.log");
  fs.writeFileSync(spawns, "");
  // Chrome under strace where it can be, which sees every program Chrome starts or tries to.
  const untraced = noStrace();
  if (untraced) t.diagnostic(`${untraced}: the programs Chrome starts are seen through /proc alone`);
  const log = path.join(h.dir, "canary-strace");
  const traced = untraced ? {} : { CHROME_PATH: tracedChrome(log) };
  const env = (watched = "") => ({ ...h.onPath(), ...traced, CANARY_WORDS: path.join(h.dir, "canary-words.txt"), CANARY_SPAWNS: spawns, ...(watched ? { SPAWNED_WATCH: watched } : {}) });
  const job = (name, object) => {
    const file = path.join(h.dir, `canary-${name}.json`);
    fs.writeFileSync(file, JSON.stringify(object));
    return file;
  };
  // Every file under the inputs' folder, with its size and time, so each file the runs wrote or changed is read.
  const files = () => new Map(fs.readdirSync(base, { recursive: true }).map((name) => [path.join(base, name), fs.lstatSync(path.join(base, name))]).filter(([, s]) => s.isFile()).map(([file, s]) => [file, `${s.size} ${s.mtimeMs}`]));
  const before = files();
  const libass = / ass /.test(require("node:child_process").spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout);
  const runs = [
    ["--params -, a caption drawn by Chrome", h.CLI, ["--params", "-"], { input: JSON.stringify({ video, words, brand, for: "tiktok", out: at("out CANARY chrome") }) }],
    ...(libass ? [["--params-once, a caption drawn by libass in the font kit's font", h.CLI, null, { object: { video, words, fonts, libass: true, out: at("out CANARY libass") } }]] : []),
    ["--params, subtitles of a video in a font asked for by name", h.CLI, null, { kept: { command: "subtitles", words, video, font, out: at("out CANARY subtitles") } }],
    ["SKILL.md's run, subtitles with no video in the brand's font", path.join(skill, "scripts", "easycaptionkit.js"), null, { object: { command: "subtitles", words, brand, out: at("out CANARY skill") } }],
    ["--params -, styles", h.CLI, ["--params", "-"], { input: JSON.stringify({ command: "styles", json: true }) }],
    ["--params -, a dry run of every value", h.CLI, ["--params", "-"], { input: JSON.stringify({ video, words, brand, fonts, font, out: at("out CANARY dry"), "dry-run": true, json: true }) }],
  ];
  const stop = watcher(canary, { marker: `CANARY_SPAWNS=${spawns}`, scripts: [h.CLI, path.join(skill, "scripts", "easycaptionkit.js")] });
  const began = Date.now();
  const done = [];
  let watched;
  try {
    for (const [label, script, argv, given] of runs) {
      const once = given.object ? job(`once-${done.length}`, given.object) : "";
      const kept = given.kept ? job(`kept-${done.length}`, given.kept) : "";
      const args = argv || (once ? ["--params-once", once] : ["--params", kept]);
      const r = await runAsync(script, args, { input: given.input, env: env(once), cwd: h.dir });
      assert.equal(r.status, 0, `${label}: ${r.stderr}`);
      if (once) assert.equal(fs.existsSync(once), false, `${label}: the file is gone`);
      if (kept) assert.equal(fs.existsSync(kept), true, `${label}: the file is kept`);
      done.push(label);
    }
  } finally {
    watched = stop();
  }
  assert.deepEqual(watched.seen, []);
  // The watcher read /proc through many times while the runs went, and met the kit's processes and Chrome's.
  const seconds = (Date.now() - began) / 1000;
  t.diagnostic(`/proc read through ${watched.scans} times in ${seconds.toFixed(1)} s; met ${watched.met.join(" and ")}`);
  assert.ok(watched.scans >= 20, `/proc read ${watched.scans} times in ${seconds.toFixed(1)} s`);
  assert.deepEqual(watched.met, ["Chrome", "kit"]);
  // No program the runs started held it, of ffmpeg, ffprobe, Chrome, fc-match and fc-list, and each --params-once
  // file was gone when the first started.
  const started = fs.readFileSync(spawns, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
  const counts = {};
  for (const p of started) counts[p.program] = (counts[p.program] || 0) + 1;
  t.diagnostic(`runs: ${done.join("; ")}`);
  t.diagnostic(`programs started: ${JSON.stringify(counts)}`);
  for (const program of ["ffmpeg", "ffprobe", "fc-match", "fc-list"]) assert.ok(started.some((p) => p.program === program), `${program}: ${[...new Set(started.map((p) => p.program))].join(", ")}`);
  assert.ok(started.some((p) => /chrom/i.test(p.program)), "Chrome started");
  assert.deepEqual(started.filter((p) => p.argv || p.env), []);
  assert.deepEqual(started.filter((p) => p.watched === true), []);
  // Nor did any that Chrome started or tried to start, and strace saw Chrome's own start and those of its helpers.
  if (!untraced) {
    const execs = execsOf(log);
    t.diagnostic(`strace: ${execs.length} starts by Chrome and its helpers`);
    assert.deepEqual(execs.filter((line) => line.includes(canary)).map((line) => line.replaceAll(canary, "<canary>")), []);
    for (const own of ['"--user-data-dir=', '"--type=']) assert.ok(execs.some((line) => line.includes(own)), `strace saw no start with ${own}`);
  }
  // The runs write the canary, in UTF-8 or UTF-16, only where they write the user's text, the names and the words:
  // the reports and the subtitle files of their own folders, and the timeline copied as it was.
  const text = new Set(["CAPTIONS.md", "captions.json", "words.json", "captions.srt", "captions.vtt", "captions.ass"]);
  const holders = [];
  for (const [file, stamp] of files()) {
    if (before.get(file) === stamp) continue;
    const bytes = fs.readFileSync(file);
    if (bytes.includes(canary) || bytes.includes(Buffer.from(canary, "utf16le"))) holders.push(path.relative(base, file));
  }
  assert.deepEqual(holders.filter((file) => !(text.has(path.basename(file)) && /^out \S+ (?:chrome|libass|subtitles|skill)\/[^/]+$/.test(file.replace(canary, "C")))), []);
  for (const out of ["chrome", "subtitles", "skill", ...(libass ? ["libass"] : [])]) assert.ok(holders.includes(path.join(`out ${canary} ${out}`, "CAPTIONS.md")), holders.join(", "));
  // The free font CAPTIONS.md names is data of its run, given as its parameters.
  if (libass) assert.match(fs.readFileSync(at("out CANARY libass/CAPTIONS.md"), "utf8"), new RegExp(`"font":"Free ${canary}"`));
});
