"use strict";

// The browser asks no DNS over HTTPS server by itself. On Chrome 155, where
// the machine's resolver was one Chrome knows a DNS over HTTPS server for, a
// browser that lived past about 5 s asked that resolver for the server and
// made requests to it past the proxy that keeps it offline. Chrome now starts
// with a profile whose Local State, written before it starts, turns its DNS
// over HTTPS off, with DnsOverHttpsUpgrade in its one --disable-features
// value, and with a resolver rule that fails every name and address it would
// reach, and the README says so. A stand-in Chrome, a shell script, writes
// down the arguments it was started with and the Local State its profile
// held, and stops; what a real Chrome sends was measured in network
// namespaces, apart from these tests.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const childProcess = require("node:child_process");

// The Local State each Chrome started to draw found in its profile, read in
// the very call that starts it, so a file written after that call is not
// there yet. chrome.js takes spawn from node:child_process as it loads, so
// spawn is wrapped here, before anything loads chrome.js.
const atSpawn = [];
const spawn = childProcess.spawn;
childProcess.spawn = (command, args, ...rest) => {
  const given = Array.isArray(args) ? args.find((a) => String(a).startsWith("--user-data-dir=")) : undefined;
  if (given) {
    const file = path.join(String(given).slice("--user-data-dir=".length), "Local State");
    atSpawn.push(fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null);
  }
  return spawn(command, args, ...rest);
};

const { spawnSync } = childProcess;
const h = require("./helpers");

const CHROME_JS = path.resolve(__dirname, "../skills/easycaptionkit/scripts/lib/chrome.js");
const skip = process.platform === "win32" && "needs a shell script for Chrome";

// A stand-in Chrome in a folder of its own, with a temporary folder beside
// it: it answers --version, as a run asks before any work; started to draw,
// it writes down its arguments, each ended by a NUL, and a copy of the Local
// State its profile holds as it runs, and exits 1.
function standIn(name) {
  const folder = path.join(h.dir, name);
  const tmp = path.join(folder, "tmp");
  fs.mkdirSync(tmp, { recursive: true });
  const chrome = path.join(folder, "chrome");
  const script = [
    "#!/bin/sh",
    "[ \"$1\" = --version ] && { echo 'Chromium 140.0.0.0, a stand-in'; exit 0; }",
    `printf '%s\\0' "$@" > ${h.sq(path.join(folder, "args"))}`,
    `for a do case "$a" in --user-data-dir=*) cp "\${a#--user-data-dir=}/Local State" ${h.sq(path.join(folder, "local-state"))} ;; esac; done`,
    "exit 1",
    "",
  ];
  fs.writeFileSync(chrome, script.join("\n"), { mode: 0o755 });
  return { folder, chrome, tmp };
}

// Starts the stand-in as a run starts Chrome to draw, with its own folder as
// TMPDIR, and gives what it wrote down and what the profile held at the call
// that started it. The stand-in exits, so the start fails as that of a Chrome
// that stopped before it answered, and the profile goes.
async function started(name) {
  const { launch } = require(CHROME_JS);
  const { folder, chrome, tmp } = standIn(name);
  const saved = { TMPDIR: process.env.TMPDIR, CHROME_PATH: process.env.CHROME_PATH };
  process.env.TMPDIR = tmp;
  process.env.CHROME_PATH = chrome;
  atSpawn.length = 0;
  try {
    await assert.rejects(launch({ width: 320, height: 240 }), { chrome: true, start: true, message: /^Chrome stopped \(exit 1\)/ });
  } finally {
    // An unset variable stays unset: one set to undefined is the text "undefined".
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
  assert.deepEqual(fs.readdirSync(tmp), [], "the profile stayed after the Chrome that stopped");
  const args = fs.readFileSync(path.join(folder, "args"), "utf8").split("\0").slice(0, -1);
  const copy = path.join(folder, "local-state");
  return { args, localState: fs.existsSync(copy) ? fs.readFileSync(copy, "utf8") : null, atSpawn: [...atSpawn] };
}

test("Chrome starts with DnsOverHttpsUpgrade in its one --disable-features value, after the names that were there, in their order", { skip }, async () => {
  const { args } = await started("feature-chrome");
  // Chrome reads one value of the switch, the last: a second one would leave the kit's other names out.
  assert.deepEqual(args.filter((a) => a.startsWith("--disable-features")), ["--disable-features=Translate,MediaRouter,OptimizationHints,AutofillServerCommunication,DnsOverHttpsUpgrade"]);
});

test("Chrome's profile holds a Local State that turns its DNS over HTTPS off at the call that starts Chrome, and still as Chrome runs", { skip }, async () => {
  const { localState, atSpawn: held } = await started("local-state-chrome");
  // One Chrome was started to draw, and its profile held the file before that call.
  assert.deepEqual(held, ['{"dns_over_https":{"mode":"off"}}']);
  assert.equal(localState, '{"dns_over_https":{"mode":"off"}}');
});

test("a profile that cannot be given its Local State, as on a full disk, starts no Chrome and goes, and the start fails with why, as for a profile that cannot be made", { skip }, () => {
  const { folder, chrome, tmp } = standIn("unwritten-chrome");
  // With no file allowed past 0 bytes (ulimit -f 0), which Node meets as EFBIG, the profile, a folder, is made, and
  // its Local State cannot be written.
  const script = `require(${JSON.stringify(CHROME_JS)}).launch({ width: 320, height: 240 }).then(() => console.log(JSON.stringify({ started: true })), (err) => console.log(JSON.stringify({ message: err.message, chrome: err.chrome, start: err.start })));`;
  const r = spawnSync("/bin/sh", ["-c", 'ulimit -f 0 && exec "$@"', "sh", process.execPath, "-e", script], { encoding: "utf8", timeout: 60_000, env: { ...process.env, TMPDIR: tmp, CHROME_PATH: chrome } });
  assert.equal(r.status, 0, r.stderr);
  const said = JSON.parse(r.stdout);
  // The system's words as Node gives them: the code, then what it means and the call that failed, which Node 22 words
  // "file too large, write".
  const why = `Chrome's profile could not be made in ${tmp}: its Local State, which turns Chrome's own DNS over HTTPS off, could not be written (EFBIG: `;
  assert.ok(said.message && said.message.startsWith(why) && /^[^()]*\)$/.test(said.message.slice(why.length)), said.message);
  assert.deepEqual({ chrome: said.chrome, start: said.start }, { chrome: true, start: true });
  assert.equal(fs.existsSync(path.join(folder, "args")), false, "the stand-in was started to draw");
  assert.deepEqual(fs.readdirSync(tmp), [], "the profile stayed");
});

// Chrome makes a socket in its temporary folder, whose path takes 107 bytes
// on Linux, and starts in its profile, not in the folder the run was started
// in, from which a relative TMPDIR, TMP or TEMP names one.
test("Chrome on Linux is told its profile as its temporary folder where its socket has room there, else the run's temporary folder, else the folder it starts in, and elsewhere the run's, or a short one", { skip }, () => {
  const { chromeTemp } = require(CHROME_JS);
  const saved = process.env.TMPDIR;
  const told = (tmp, profile, platform = "linux") => {
    process.env.TMPDIR = tmp;
    return chromeTemp(profile, { platform });
  };
  const of = (bytes) => `/${"é".repeat(Math.floor((bytes - 1) / 2))}${(bytes - 1) % 2 ? "x" : ""}`;
  try {
    for (const bytes of [54, 55]) assert.equal(Buffer.byteLength(of(bytes)), bytes);
    assert.equal(told("/t", of(54)), of(54));
    assert.equal(told("/t", of(55)), "/t");
    assert.equal(told(of(54), of(83)), of(54));
    assert.equal(told(of(55), of(84)), ".");
    assert.equal(told(`/${"x".repeat(59)}`, "/unread", "darwin"), `/${"x".repeat(59)}`);
    assert.equal(told(`/${"x".repeat(60)}`, "/unread", "darwin"), "/tmp");
  } finally {
    if (saved === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = saved;
  }
});

test("a relative TMPDIR, TMP or TEMP reaches Chrome as a whole path, as it is asked its version and as it starts, and its profile is one folder, by its whole path, in which it starts", { skip }, () => {
  const { folder, chrome } = standIn("relative-temp");
  // The stand-in writes down what it is told, in the folder of its files.
  fs.writeFileSync(chrome, `#!/bin/sh\nname=drew\n[ "$1" = --version ] && name=asked\nprintf '%s\\n' "$TMPDIR" "$TMP" "$TEMP" "$(pwd -P)" "$@" > ${h.sq(folder)}/$name\n[ "$1" = --version ] && echo 'Chromium 140.0.0.0'\nexit 1\n`.replace("exit 1", '[ "$1" = --version ]'), { mode: 0o755 });
  const start = path.join(folder, "start", "in");
  fs.mkdirSync(start, { recursive: true });
  fs.mkdirSync(path.join(folder, "start", "tmp"));
  const script = `require(${JSON.stringify(CHROME_JS)}).launch({ width: 320, height: 240 }).then(() => console.log("started"), (err) => console.log(err.message));`;
  const r = spawnSync(process.execPath, ["-e", script], { cwd: start, encoding: "utf8", timeout: 60_000, env: { ...process.env, TMPDIR: "../tmp", TMP: "./of its own", TEMP: folder, CHROME_PATH: chrome } });
  assert.equal(r.stdout, "Chrome stopped (exit 1)\n", r.stderr);
  const real = fs.realpathSync(folder);
  const tmp = path.join(folder, "start", "tmp");
  const told = (name) => fs.readFileSync(path.join(folder, name), "utf8").split("\n");
  const [askedTemp, ...asked] = told("asked");
  assert.equal(askedTemp, tmp);
  assert.deepEqual(asked.slice(0, 2), [path.join(start, "of its own"), folder]);
  assert.ok(path.basename(asked[2]).startsWith("easycaptionkit-ask-"), asked[2]);
  const drew = told("drew");
  const profile = drew.find((line) => line.startsWith("--user-data-dir=")).slice("--user-data-dir=".length);
  assert.equal(path.dirname(profile), tmp);
  assert.equal(drew[3], path.join(real, path.relative(folder, profile)));
  assert.deepEqual(drew.slice(1, 3), [path.join(start, "of its own"), folder]);
  // Its temporary folder, by the rule above, is a whole path or the one it starts in.
  assert.ok([profile, tmp, "."].includes(drew[0]), drew[0]);
  assert.deepEqual(fs.readdirSync(tmp), []);
  assert.deepEqual(fs.readdirSync(start), []);
});

test("a run stopped as Chrome is asked its version leaves no folder of the asking in the temporary folder", { skip: skip || (!h.hasFfmpeg && "needs ffmpeg") }, async () => {
  const { spawn } = require("node:child_process");
  const video = h.video({ width: 320, height: 240, seconds: 1, sound: "none" });
  const words = h.write("stopped-asking.json", { words: h.evenWords("one two", { start: 0.1, each: 0.2, gap: 0.05 }) });
  await Promise.all(["SIGINT", "SIGTERM", "SIGHUP"].map(async (signal) => {
    const { folder, chrome, tmp } = standIn(`stopped-asking-${signal}`);
    const asked = path.join(folder, "asked");
    fs.writeFileSync(chrome, `#!/bin/sh\necho asked > ${h.sq(asked)}\nexec sleep 60\n`, { mode: 0o755 });
    const child = spawn(process.execPath, [h.CLI, video, "--words", words, "--out", path.join(folder, "out")], { env: { ...process.env, TMPDIR: tmp, CHROME_PATH: chrome }, stdio: "ignore" });
    const ended = new Promise((resolve) => child.once("exit", (code, by) => resolve(by)));
    for (let waited = 0; waited < 30_000 && !fs.existsSync(asked); waited += 50) await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(fs.readdirSync(tmp).length, 1, "Chrome is asked in a folder of its own");
    child.kill(signal);
    assert.equal(await ended, signal);
    assert.deepEqual(fs.readdirSync(tmp), [], signal);
    assert.equal(fs.existsSync(path.join(folder, "out")), false);
  }));
});

test("Chrome starts with a resolver rule that fails every name and address it would reach, 127.0.0.1 too, where a proxy that a Chrome policy names may listen, and its requests still go to the kit's proxy", { skip }, async () => {
  const { args } = await started("rule-chrome");
  // Leaving 127.0.0.1 out of the rule let Chrome 155 hand its own requests to a proxy on 127.0.0.1 that a Chrome
  // policy named, which outranks --proxy-server; the kit's own proxy is there for a Chrome that loses the rule.
  assert.deepEqual(args.filter((a) => a.startsWith("--host-resolver-rules")), ["--host-resolver-rules=MAP * ^NOTFOUND"]);
  for (const kept of ["--proxy-server=http://127.0.0.1:9", "--proxy-bypass-list=<-loopback>"]) assert.ok(args.includes(kept), kept);
});

test("the README names the three holds where it speaks of the browser, says what 0.1.5 did, and says that nothing leaves the machine", () => {
  const readme = fs.readFileSync(path.resolve(__dirname, "../README.md"), "utf8");
  assert.ok(readme.includes("on Linux, Google Chrome's own package sets the sandbox up, and a container has to let it start, as Docker does with `--security-opt seccomp=unconfined`. Chrome asks no DNS over HTTPS server by itself, as its profile's Local State turns DNS over HTTPS off, `--disable-features` names `DnsOverHttpsUpgrade` and `--host-resolver-rules` fails every name and address it would reach; with easycaptionkit 0.1.5, where the machine's resolver was one Chrome knows a DNS over HTTPS server for, such as Google's, Cloudflare's, Quad9's, OpenDNS's or an ISP's like Comcast's, over IPv4 or IPv6, Chrome 155 asked that resolver for the server's address from about 5 seconds after it started and made requests to that server that go past the proxy that keeps it offline. It has been tested with Google Chrome only"), "the sentence on DNS over HTTPS");
  assert.ok(readme.includes("the browser runs offline with the font files there, and nothing leaves your machine."), "the sentence on the network");
});
