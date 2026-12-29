"use strict";

// What the tests need where CI runs them, and the jobs that run them
// (.github/workflows), read as text, as Node comes with no YAML parser. Which
// Ubuntu, ffmpeg and Node.js they run on is in cli.test.js.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { findChrome } = require("../skills/easycaptionkit/scripts/lib/chrome");
const h = require("./helpers");

// GitHub's runners set CI and come with Google Chrome, and test.yml installs
// ffmpeg. A test that needs one of them is skipped where it is not found, so
// a run without them would pass with most of its tests skipped. On CI that
// fails here, but for a job that runs without a browser on purpose and says
// why in EASYCAPTIONKIT_TESTS_WITHOUT_CHROME, as test.yml's no-chrome does.
// CI is taken as set when it holds anything but "", "0" or "false".
const onCi = !["", "0", "false"].includes(String(process.env.CI || "").trim().toLowerCase());
const without = String(process.env.EASYCAPTIONKIT_TESTS_WITHOUT_CHROME || "").trim();

test("on CI the tests find ffmpeg, and Chrome too unless the job says it runs without a browser", { skip: !onCi && "not on CI" }, () => {
  const missing = [!h.hasFfmpeg && "no ffmpeg and ffprobe", !without && !findChrome() && "no Chrome"].filter(Boolean).join(" and ");
  assert.equal(missing, "", `${missing} was found, so the tests that need it would be skipped and the run would pass: give the job the program, or, for Chrome, say why it runs without one in EASYCAPTIONKIT_TESTS_WITHOUT_CHROME`);
});

// The test above in a test runner of its own, with the environment of a runner
// of CI or of a machine elsewhere. CHROME_PATH names Node itself, which
// findChrome takes for a browser found, or a program that is not on PATH, and
// PATH has the programs this process finds or none.
test("a run on CI that finds no Chrome or no ffmpeg fails and says why, and one that finds them passes, as one elsewhere and one whose job says it runs without a browser do", { skip: !h.hasFfmpeg && "needs ffmpeg", timeout: 120_000 }, () => {
  const none = "no-such-chrome-here";
  const run = (env) => {
    const all = { ...process.env };
    // Node runs no test file from inside another one while this is set.
    for (const name of ["NODE_TEST_CONTEXT", "CI", "CHROME_PATH", "EASYCAPTIONKIT_TESTS_WITHOUT_CHROME"]) delete all[name];
    const ran = spawnSync(process.execPath, ["--test", "--test-reporter=tap", "--test-name-pattern=^on CI ", __filename], { env: { ...all, ...env }, encoding: "utf8", timeout: 60_000 });
    const line = String(ran.stdout).split("\n").find((one) => /^(not )?ok \d+ - on CI /.test(one));
    assert.ok(line, `the test of CI did not run (${JSON.stringify(env)}):\n${ran.stdout}${ran.stderr}`);
    return { code: ran.status, ok: line.startsWith("ok"), skipped: / # SKIP /.test(line), said: ran.stdout };
  };
  const lacks = (what, env) => {
    const { said, ...got } = run(env);
    assert.deepEqual(got, { code: 1, ok: false, skipped: false }, said);
    assert.ok(said.includes(`${what} was found, so the tests that need it would be skipped and the run would pass`), said);
  };
  lacks("no Chrome", { CI: "true", CHROME_PATH: none });
  lacks("no ffmpeg and ffprobe", { CI: "true", CHROME_PATH: process.execPath, PATH: h.dir });
  lacks("no ffmpeg and ffprobe", { CI: "1", CHROME_PATH: none, PATH: h.dir, EASYCAPTIONKIT_TESTS_WITHOUT_CHROME: "a container with no browser" });
  for (const env of [{ CHROME_PATH: process.execPath }, { CHROME_PATH: none, EASYCAPTIONKIT_TESTS_WITHOUT_CHROME: "a container with no browser" }]) {
    const { said, ...got } = run({ CI: "true", ...env });
    assert.deepEqual(got, { code: 0, ok: true, skipped: false }, said);
  }
  for (const env of [{}, { CI: "" }, { CI: "0" }, { CI: " False " }]) {
    const { said, ...got } = run({ ...env, CHROME_PATH: none });
    assert.deepEqual(got, { code: 0, ok: true, skipped: true }, said);
  }
});

const flow = (name) => fs.readFileSync(path.join(__dirname, "..", ".github", "workflows", name), "utf8");
// The jobs of both workflows, each with its lines, comments left out.
const jobs = {};
for (const name of ["test.yml", "publish.yml"]) {
  const lines = flow(name).split("\njobs:\n")[1].split("\n").filter((line) => !/^\s*#/.test(line)).join("\n");
  for (const job of lines.split(/^ {2}(?=[\w-]+:$)/m).slice(1)) jobs[`${name} ${/^[\w-]+/.exec(job)[0]}`] = job;
}

test("a job of test.yml or publish.yml that hangs ends after a time of its own, and so does a step that runs apt-get, where GitHub lets one go on for six hours; a push to a branch runs the tests, and a release's tag has publish.yml alone run them", () => {
  const limits = {};
  let installs = 0;
  for (const [name, job] of Object.entries(jobs)) {
    limits[name] = Number(/^ {4}timeout-minutes: (\d+)$/m.exec(job)?.[1]);
    for (const step of job.split(/^ {6}- /m).filter((s) => s.includes("apt-get install"))) {
      installs++;
      assert.match(step, /^ {8}timeout-minutes: 30$/m, `${name}: ${step}`);
    }
  }
  assert.deepEqual([limits, installs], [{ "test.yml test": 45, "test.yml no-chrome": 40, "publish.yml test": 45, "publish.yml publish": 15 }, 3]);
  assert.match(flow("test.yml"), /^on:\n {2}push:\n {4}branches: \["\*\*"\]\n {2}pull_request:\n\njobs:$/m);
});

// A job that said so where a browser is there would skip the tests that start
// it, and pass.
test("of the workflows' jobs only test.yml's no-chrome, a container with ffmpeg and no browser, tells the tests that it runs without one", () => {
  assert.deepEqual(Object.keys(jobs).filter((name) => jobs[name].includes("EASYCAPTIONKIT_TESTS_WITHOUT_CHROME")), ["test.yml no-chrome"]);
  const job = jobs["test.yml no-chrome"];
  assert.match(job, /^ {4}container: ubuntu:22\.04$/m);
  assert.match(job, /^ {6}EASYCAPTIONKIT_TESTS_WITHOUT_CHROME: \S/m);
  assert.match(job, / install -y --no-install-recommends ffmpeg\n {10}ffmpeg -version \| head -1$/m);
  assert.match(job, /^ {6}- run: npm test$/m);
});
