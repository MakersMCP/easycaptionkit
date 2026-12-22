"use strict";

// That the kit's main script loads, and its build() judges a call, with no
// act on anything outside the call: makersmcp loads the script as a module,
// not as main, and asks its readObject and build whether a hosted job's
// parameters are ones the kit takes, before the job and from another folder
// than it starts in. test/fixtures/pure.js watches every way out of the
// process; it is the one of musicfit, whose tests hold that it sees each.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { spawnSync } = require("node:child_process");
const { dir, CLI, paramsOf } = require("./helpers");
const { REFUSALS, BOUNDS } = require("./cases");
const { readArgv, readObject, build } = require("../skills/easycaptionkit/scripts/easycaptionkit");

test("easycaptionkit's build stays pure: easycaptionkit.js loaded in a process of its own, not as main, does no act and changes nothing, and its build over a corpus of calls, through both readers, does no act, the folder it runs in never asked, with each way out stubbed to throw, and ends each call as it does here", () => {
  const corpus = [];
  const inputs = { video: "demo.mp4", words: "transcript.json" };
  const object = (more) => corpus.push({ object: { ...inputs, ...more } });
  const argv = (...args) => corpus.push({ argv: args });
  // Each parameter's paths, relative and whole, within the bounds a value
  // alone can be held to and past them, and the other parameters.
  for (const name of ["out", "brand", "fonts", "video", "words"]) {
    for (const value of ["in", "/abs/in", "../in", "x".repeat(255), "x".repeat(256), "é".repeat(200), "x/".repeat(1000), "x/".repeat(2100), "https://example.com/in"]) object({ [name]: value });
  }
  for (const more of [{ font: "Inter" }, { highlight: "#ff0000" }, { style: "word", position: "top" }, { for: ["tiktok", "square"] }, { box: true, libass: true }, { json: true, "dry-run": true }, { wat: 1 }, { out: "a\0b" }, { lines: [2] }, { style: "nope" }]) object(more);
  for (const [flag, value] of BOUNDS) argv("demo.mp4", "--words", "transcript.json", flag, value);
  for (const [args] of REFUSALS) {
    argv(...args);
    corpus.push({ object: paramsOf(args) });
  }
  for (const args of [["subtitles", "w.json"], ["subtitles", "w.json", "--video", "v.mp4", "--out", "/abs/out"], ["styles"], ["--help"], ["--version"], []]) argv(...args);
  corpus.push({ object: { command: "subtitles", words: "w.json" } }, { object: { command: "styles" } }, { object: {} });
  const file = path.join(dir, "pure-corpus.json");
  fs.writeFileSync(file, JSON.stringify(corpus));
  const run = spawnSync(process.execPath, [path.join(__dirname, "fixtures", "pure.js"), CLI, file], { encoding: "utf8", timeout: 120_000 });
  assert.deepEqual([run.status, run.stderr], [0, ""]);
  const report = JSON.parse(run.stdout);
  assert.equal(report.loadError, undefined);
  // What a load makes in memory alone is noted, and is no act.
  assert.deepEqual(report.load, { acts: [], noted: Array(2).fill("load: new Intl.Segmenter()"), changed: [] });
  assert.deepEqual([report.build.acts, report.build.noted, report.build.changed], [[], [], []]);
  const here = corpus.map(({ object: given, argv: args }) => {
    try {
      return { taken: JSON.stringify(build(given !== undefined ? readObject(given) : readArgv(args))) };
    } catch (err) {
      return { refused: err.message };
    }
  });
  assert.deepEqual(report.build.outcomes, here);
  const refused = here.filter((outcome) => outcome.refused !== undefined).length;
  assert.ok(refused > 20 && here.length - refused > 40, `${refused} refused of ${here.length}`);
});
