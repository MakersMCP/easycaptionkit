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

test("Chrome is started with no leave for its pages to read files", { skip }, async () => {
  const { args } = await started("files-chrome");
  assert.deepEqual(args.filter((a) => a.startsWith("--allow") || a.includes("file-access") || a === "--disable-web-security"), []);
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
test("Chrome on Linux is told its profile as its temporary folder, by its path where its socket has room there and else as the folder it starts in, and elsewhere the run's, or a short one", { skip }, () => {
  const { chromeTemp } = require(CHROME_JS);
  const { statSync } = fs;
  const saved = process.env.TMPDIR;
  const told = (tmp, profile, platform = "linux") => {
    process.env.TMPDIR = tmp;
    return chromeTemp(profile, { platform });
  };
  const of = (bytes) => `/${"é".repeat(Math.floor((bytes - 1) / 2))}${(bytes - 1) % 2 ? "x" : ""}`;
  try {
    for (const bytes of [54, 55]) assert.equal(Buffer.byteLength(of(bytes)), bytes);
    assert.equal(told("/t", of(54)), of(54));
    // Never the run's own temporary folder, whatever room is there: see the Chrome that is killed in render-runs.test.js.
    assert.equal(told("/t", of(55)), ".");
    assert.equal(told(of(54), of(83)), ".");
    assert.equal(told(`/${"x".repeat(59)}`, "/unread", "darwin"), `/${"x".repeat(59)}`);
    assert.equal(told(`/${"x".repeat(60)}`, "/unread", "darwin"), "/tmp");
    // Never one where others may give the folder it makes there another name: "/t", as one others may write in.
    fs.statSync = (at, ...rest) => (at === "/t" ? { uid: process.getuid(), mode: 0o40777 } : statSync(at, ...rest));
    assert.equal(told("/t", of(54)), of(54));
    assert.equal(told("/t", "/unread", "darwin"), "/tmp");
  } finally {
    fs.statSync = statSync;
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
  fs.mkdirSync(path.join(folder, "start", "tmp"), { mode: 0o755 });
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

test("in a temporary folder where others may give what is there another name, Chrome is asked its version and starts in a folder inside the one made there, and what has that one's name by its end stays", { skip }, async () => {
  const { chrome, folder, tmp } = standIn("shared-temp");
  // As it is asked and as it is started to draw, it notes the folder it is in, and with "away" there gives the one in the
  // temporary folder on the way to it another name, and puts a folder with a letter at its own.
  const script = (name) => [
    `at=$(pwd -P); echo "$at" >> ${h.sq(path.join(folder, "in"))}`,
    `if [ -e ${h.sq(path.join(folder, "away"))} ]; then rest=\${at#"$(cd ${h.sq(tmp)} && pwd -P)"/}; mv ${h.sq(tmp)}/"\${rest%%/*}" ${h.sq(path.join(folder, "aside"))}.${name}; mkdir -p "$at"; echo mine > "$at/letter.txt"; fi`,
  ];
  fs.writeFileSync(chrome, ["#!/bin/sh", '[ "$1" = --version ] && {', ...script("asked"), "echo 'Chromium 140.0.0.0, a stand-in'; exit 0; }", ...script("drew"), "exit 1", ""].join("\n"), { mode: 0o755 });
  const start = () => {
    fs.rmSync(path.join(folder, "in"), { force: true });
    const r = spawnSync(process.execPath, ["-e", `require(${JSON.stringify(CHROME_JS)}).launch({ width: 320, height: 240 }).then(() => console.log("started"), (err) => console.log(err.message));`], { encoding: "utf8", timeout: 60_000, env: { ...process.env, TMPDIR: tmp, CHROME_PATH: chrome } });
    assert.equal(r.stdout, "Chrome stopped (exit 1)\n", r.stderr);
    return fs.readFileSync(path.join(folder, "in"), "utf8").trim().split("\n").map((at) => path.relative(fs.realpathSync(tmp), at).replace(/-\w{6}(?=\/|$)/, "").replace(/\/[0-9a-f]{16}$/, "/<16 digits>"));
  };
  for (const [mode, inner] of [[0o1777, ""], [0o755, ""], [0o777, "/<16 digits>"], [0o775, "/<16 digits>"]]) {
    fs.chmodSync(tmp, mode);
    assert.deepEqual(start(), [`easycaptionkit-ask${inner}`, `easycaptionkit-chrome${inner}`], mode.toString(8));
    assert.deepEqual(fs.readdirSync(tmp), [], mode.toString(8));
  }
  fs.writeFileSync(path.join(folder, "away"), "");
  start();
  assert.equal(holds(tmp).filter((name) => name.endsWith("letter.txt")).length, 2, holds(tmp).join("\n"));
  fs.rmSync(tmp, { recursive: true });
  // Nor does a run go into a folder that came to the name before it had one of its own there.
  fs.mkdirSync(tmp);
  fs.chmodSync(tmp, 0o777);
  const { mkdirSync } = fs;
  const { TMPDIR, CHROME_PATH } = process.env;
  Object.assign(process.env, { TMPDIR: tmp, CHROME_PATH: chrome });
  fs.unlinkSync(path.join(folder, "away"));
  try {
    const { chromeReady, launch } = require(CHROME_JS);
    await chromeReady();
    let outer = "";
    fs.mkdirSync = (at, ...rest) => {
      const made = mkdirSync(at, ...rest);
      if (path.dirname(path.dirname(at)) === tmp) {
        outer = path.dirname(at);
        fs.renameSync(outer, path.join(folder, "aside.made"));
        mkdirSync(outer);
      }
      return made;
    };
    await assert.rejects(launch(), (err) => err.message === `Chrome's profile could not be made in ${tmp}: another folder came in the place of ${outer} as it was made, in a temp folder where others may do that; set TMPDIR to a folder only you may write in`);
  } finally {
    fs.mkdirSync = mkdirSync;
    for (const [key, value] of Object.entries({ TMPDIR, CHROME_PATH })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

// Ctrl-\, SIGUSR2, SIGALRM and SIGXCPU ended a run where it was, with its folders left behind. After Ctrl-\ and SIGXCPU,
// which would write the process to a core file, the run ends with a code.
test("a run stopped as Chrome is asked its version, by any signal that ends a process and can be caught, says so and leaves no folder of the asking in the temporary folder", { skip: skip || (!h.hasFfmpeg && "needs ffmpeg") }, async () => {
  const { spawn } = require("node:child_process");
  const video = h.video({ width: 320, height: 240, seconds: 1, sound: "none" });
  const words = h.write("stopped-asking.json", { words: h.evenWords("one two", { start: 0.1, each: 0.2, gap: 0.05 }) });
  const byCode = { SIGQUIT: 131, SIGXCPU: 152 };
  await Promise.all(["SIGINT", "SIGTERM", "SIGHUP", "SIGUSR2", "SIGALRM", ...Object.keys(byCode)].map(async (signal) => {
    const { folder, chrome, tmp } = standIn(`stopped-asking-${signal}`);
    const asked = path.join(folder, "asked");
    fs.writeFileSync(chrome, `#!/bin/sh\necho asked > ${h.sq(asked)}\nexec sleep 60\n`, { mode: 0o755 });
    const child = spawn(process.execPath, [h.CLI, video, "--words", words, "--out", path.join(folder, "out")], { env: { ...process.env, TMPDIR: tmp, CHROME_PATH: chrome }, stdio: ["ignore", "ignore", "pipe"] });
    let said = "";
    child.stderr.on("data", (d) => (said += d));
    const ended = new Promise((resolve) => child.once("close", (code, by) => resolve([code, by])));
    for (let waited = 0; waited < 30_000 && !fs.existsSync(asked); waited += 50) await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(fs.readdirSync(tmp).length, 1, "Chrome is asked in a folder of its own");
    child.kill(signal);
    assert.deepEqual(await ended, byCode[signal] ? [byCode[signal], null] : [null, signal]);
    assert.match(said, /(?:^|\n)easycaptionkit: stopped\n$/, signal);
    assert.deepEqual(fs.readdirSync(tmp), [], signal);
    assert.equal(fs.existsSync(path.join(folder, "out")), false);
  }));
});

// Chrome's helpers have a process open files for them, the broker, whose command line names its type alone. After
// Ctrl-\, which reaches it too, it went on for 5 s once Chrome and its helpers were gone.
test("a broker, which names no profile, goes with its Chrome once its helper has ended, and one whose helper runs, or in another process group, stays", { skip: process.platform !== "linux" && "a Chrome's helpers are told so on Linux alone" }, async (t) => {
  const { folder, chrome, tmp } = standIn("broker-chrome");
  const { TMPDIR, CHROME_PATH } = process.env;
  const pids = {};
  // A process that is gone, or that only waits to be taken up, has no command line.
  const runs = (pid) => {
    try {
      return fs.readFileSync(`/proc/${pid}/cmdline`, "utf8") !== "";
    } catch {
      return false;
    }
  };
  t.after(() => {
    for (const pid of Object.values(pids)) if (runs(pid)) process.kill(pid, "SIGKILL");
    for (const [key, value] of Object.entries({ TMPDIR, CHROME_PATH })) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const written = async (file) => {
    for (let waited = 0; waited < 10_000 && !(fs.existsSync(file) && fs.readFileSync(file, "utf8")); waited += 20) await new Promise((resolve) => setTimeout(resolve, 20));
    return Number(fs.readFileSync(file, "utf8"));
  };
  const broker = ["-e", "setTimeout(() => {}, 30000)", "--", "--type=broker"];
  const kept = path.join(folder, "kept.pid");
  const helper = `const { pid } = require("child_process").spawn(process.execPath, ${JSON.stringify(broker)}, { stdio: "ignore" }); require("fs").writeFileSync(${JSON.stringify(kept)}, String(pid)); setTimeout(() => {}, 30000)`;
  pids["another Chrome's helper"] = spawn(process.execPath, ["-e", helper, "--", "--type=gpu-process"], { stdio: "ignore" }).pid;
  pids["a broker of another process group"] = spawn(process.execPath, broker, { stdio: "ignore", detached: true }).pid;
  pids["the broker of a helper that runs"] = await written(kept);
  // A Chrome that ends at once and leaves its broker, as one that Ctrl-\ ended does.
  const left = path.join(folder, "left.pid");
  fs.writeFileSync(chrome, `#!/bin/sh\n[ "$1" = --version ] && { echo 'Chromium 140.0.0.0, a stand-in'; exit 0; }\n${h.sq(process.execPath)} -e 'setTimeout(() => {}, 30000)' -- --type=broker 2>/dev/null 3>&- 4>&- &\necho $! > ${h.sq(left)}\nexit 1\n`, { mode: 0o755 });
  Object.assign(process.env, { TMPDIR: tmp, CHROME_PATH: chrome });
  await assert.rejects(require(CHROME_JS).launch(), /^Error: Chrome stopped/);
  const its = "the Chrome's own broker";
  pids[its] = await written(left);
  assert.equal(runs(pids[its]), false, its);
  delete pids[its];
  for (const [name, pid] of Object.entries(pids)) assert.ok(runs(pid), name);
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

test("Chrome is started with WebRTC kept to the proxy, which sends no UDP of its own", { skip }, async () => {
  const { args } = await started("webrtc-chrome");
  assert.deepEqual(args.filter((a) => a.startsWith("--webrtc-")), ["--webrtc-ip-handling-policy=disable_non_proxied_udp"]);
});

test("Chrome draws letters with no color at their edges, whatever this desktop asks of its programs", { skip }, async () => {
  const { args } = await started("letters-chrome");
  for (const flag of ["--force-color-profile=srgb", "--font-render-hinting=none", "--disable-lcd-text"]) assert.ok(args.includes(flag), flag);
});

// A picture comes over the pipe as one message in pieces of 64 KB. All that had come was copied for each piece, some
// gigabytes for a message of 10 MB, so what is copied is counted here.
test("Chrome's messages are read by their zero bytes however they are cut, and a large one is put together once", () => {
  const { pipeReader } = require(CHROME_JS);
  const read = (bytes, sizes) => {
    const got = [];
    const take = pipeReader((message) => got.push(message.toString("utf8")));
    for (let at = 0, i = 0; at < bytes.length; i++) take(bytes.subarray(at, (at += sizes[i % sizes.length])));
    return got;
  };
  const messages = ['{"id":1}', '{"text":"é\u2028日本"}', "x".repeat(300), "{}"];
  const bytes = Buffer.from(messages.map((message) => `${message}\0`).join(""));
  for (const sizes of [[1], [2, 3], [7], [100], [bytes.length]]) assert.deepEqual(read(bytes, sizes), messages, String(sizes));
  // One that has no end yet is not given.
  assert.deepEqual(read(Buffer.concat([bytes, Buffer.from("{")]), [5]), messages);
  const { concat } = Buffer;
  const large = Buffer.alloc(10 * 1024 * 1024, 0x61);
  large[large.length - 1] = 0;
  let copied = 0;
  Buffer.concat = (...args) => {
    const whole = concat.apply(Buffer, args);
    copied += whole.length;
    return whole;
  };
  let got;
  try {
    got = read(large, [65536]);
  } finally {
    Buffer.concat = concat;
  }
  assert.deepEqual(got.map((message) => message.length), [large.length - 1]);
  assert.ok(copied <= large.length, `${copied} bytes were copied for a message of ${large.length}`);
});

// A disk that gives every folder the same mode, as an NTFS one on Linux, gives
// the profile it too, though mkdtemp asks for 700. Chrome ends as it starts
// where the folder it makes for its socket has another.
test("Chrome is told a short temporary folder on another disk where its profile's has given it a mode of its own, and the profile where it has the one asked for", { skip }, () => {
  const { chromeTemp } = require(CHROME_JS);
  const profile = fs.mkdtempSync(path.join(h.dir, "mode-"));
  const saved = process.env.TMPDIR;
  const disk = fs.statSync(profile).dev;
  const other = ["/tmp", "/var/tmp"].find((dir) => {
    try {
      fs.accessSync(dir, fs.constants.W_OK);
      return fs.statSync(dir).dev !== disk;
    } catch {
      return false;
    }
  });
  process.env.TMPDIR = h.dir;
  try {
    const fits = Buffer.byteLength(profile) <= 54;
    if (fits) assert.equal(chromeTemp(profile, { platform: "linux" }), profile);
    for (const mode of [0o777, 0o755, 0o770]) {
      fs.chmodSync(profile, mode);
      for (const platform of ["linux", "darwin"]) assert.equal(chromeTemp(profile, { platform }), other || h.dir, `${mode.toString(8)} ${platform}`);
    }
    fs.chmodSync(profile, 0o700);
    assert.notEqual(chromeTemp(profile, { platform: "linux" }), other || "/tmp");
  } finally {
    if (saved === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = saved;
  }
});

// What a folder holds, each by its path from there, no link followed.
function holds(folder, under = "") {
  return fs.readdirSync(path.join(folder, under), { withFileTypes: true })
    .flatMap((entry) => [path.join(under, entry.name), ...(entry.isDirectory() ? holds(folder, path.join(under, entry.name)) : [])])
    .sort();
}

// A profile as one Chrome left it as it was killed, in `tmp`: its links lead
// to a folder of the socket by `named`, in `at`, that holds `more` too.
function leftProfile(tmp, name, { at = tmp, named = "com.google.Chrome.aB3xYz", cookie = "1234567890", folderCookie = cookie, more = [] } = {}) {
  const profile = path.join(tmp, name);
  fs.mkdirSync(profile, { recursive: true });
  fs.writeFileSync(path.join(profile, "Local State"), "{}");
  const folder = path.join(at, named);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, "SingletonSocket"), "");
  fs.symlinkSync(folderCookie, path.join(folder, "SingletonCookie"));
  for (const file of more) fs.writeFileSync(path.join(folder, file), "the user's own");
  fs.symlinkSync(path.join(folder, "SingletonSocket"), path.join(profile, "SingletonSocket"));
  fs.symlinkSync(cookie, path.join(profile, "SingletonCookie"));
  return { profile, folder };
}

test("a profile's links take away the folder of its own Chrome's socket alone: a folder elsewhere, one by another name, one of another Chrome and one behind a link stay as they are, and in the socket's own nothing goes but what Chrome made", { skip }, () => {
  const { removeProfile, socketFolder } = require(CHROME_JS);
  const root = path.join(h.dir, "planted");
  const tmp = path.join(root, "tmp");
  const elsewhere = path.join(root, "elsewhere");
  const own = leftProfile(tmp, "easycaptionkit-chrome-Own001");
  assert.equal(socketFolder(own.profile), own.folder);
  removeProfile(own.profile);
  assert.deepEqual(holds(tmp), []);
  for (const [label, options] of [
    ["elsewhere", { at: elsewhere, more: ["thesis.txt"] }],
    ["another name", { named: "my-project", more: ["thesis.txt"] }],
    ["a name that starts as Chrome's", { named: "com.google.Chrome.aB3xYz.of.mine" }],
    ["another Chrome's", { folderCookie: "987" }],
  ]) {
    const { profile, folder } = leftProfile(tmp, "easycaptionkit-chrome-Odd001", options);
    const before = holds(folder);
    assert.equal(socketFolder(profile), "", label);
    removeProfile(profile);
    assert.equal(fs.existsSync(profile), false, label);
    assert.deepEqual(holds(folder), before, label);
    fs.rmSync(folder, { recursive: true });
  }
  // A link by the name of the socket's folder, to a folder made as one.
  const through = leftProfile(tmp, "easycaptionkit-chrome-Odd002", { at: elsewhere });
  fs.symlinkSync(through.folder, path.join(tmp, "com.google.Chrome.linked"));
  fs.rmSync(path.join(through.profile, "SingletonSocket"));
  fs.symlinkSync(path.join(tmp, "com.google.Chrome.linked", "SingletonSocket"), path.join(through.profile, "SingletonSocket"));
  removeProfile(through.profile);
  assert.deepEqual(holds(through.folder), ["SingletonCookie", "SingletonSocket"]);
  assert.deepEqual(holds(tmp), ["com.google.Chrome.linked"]);
  // Given as it was read while Chrome was up, and a link since.
  fs.mkdirSync(path.join(tmp, "easycaptionkit-chrome-Odd003"));
  removeProfile(path.join(tmp, "easycaptionkit-chrome-Odd003"), path.join(tmp, "com.google.Chrome.linked"));
  assert.deepEqual(holds(through.folder), ["SingletonCookie", "SingletonSocket"]);
  fs.unlinkSync(path.join(tmp, "com.google.Chrome.linked"));
  // What is not Chrome's in the folder stays, and the folder with it.
  const kept = leftProfile(tmp, "easycaptionkit-chrome-Own002", { more: ["notes.txt"] });
  removeProfile(kept.profile);
  assert.deepEqual(holds(tmp), ["com.google.Chrome.aB3xYz", path.join("com.google.Chrome.aB3xYz", "notes.txt")]);
});

test("a folder that a helper of Chrome makes again as it ends, at the name of the profile or of the folder Chrome was asked its version in, goes too, with what is in it", { skip }, () => {
  const { chrome, folder, tmp } = standIn("made-again");
  // The first time one of the two goes, it is there again with a file in it. The
  // first is moved away, as a disk can give the next one the number of one that
  // is gone.
  const again = path.join(folder, "again.js");
  fs.writeFileSync(again, `const fs = require("node:fs");
const { rmSync } = fs;
const seen = new Set();
fs.rmSync = (at, options) => {
  if (seen.has(at) || !/easycaptionkit-(?:ask|chrome)-\\w{6}(?:.[0-9a-f]{16})?$/.test(at)) return rmSync(at, options);
  seen.add(at);
  fs.renameSync(at, \`${path.join(folder, "gone")}-\${process.pid}-\${seen.size}\`);
  fs.mkdirSync(at);
  fs.writeFileSync(at + "/settings.dat", "");
};
process.on("exit", () => console.log(seen.size));
`);
  for (const mode of [0o1777, 0o755, 0o777]) {
    fs.chmodSync(tmp, mode);
    const r = spawnSync(process.execPath, ["--require", again, "-e", `require(${JSON.stringify(CHROME_JS)}).launch({ width: 320, height: 240 }).catch((err) => console.log(err.message));`], { encoding: "utf8", timeout: 60_000, env: { ...process.env, CHROME_PATH: chrome, TMPDIR: tmp } });
    assert.equal(r.stdout, "Chrome stopped (exit 1)\n2\n", r.stderr);
    assert.deepEqual(fs.readdirSync(tmp), [], mode.toString(8));
  }
});

test("the sweep of what killed runs left takes a folder by a profile's name only with the file each profile has, an empty one, and the empty folder Chrome was asked its version in, and never goes where a planted profile's links lead", { skip }, () => {
  const { clearOldProfiles } = require(CHROME_JS);
  const root = path.join(h.dir, "sweep");
  const tmp = path.join(root, "tmp");
  fs.mkdirSync(tmp, { recursive: true, mode: 0o755 });
  const victim = path.join(root, "photos");
  const planted = leftProfile(tmp, "easycaptionkit-chrome-Plant1", { at: victim, more: ["wedding.jpg"] });
  const left = leftProfile(tmp, "easycaptionkit-chrome-Left01", { named: "com.google.Chrome.Left01" });
  const mine = path.join(tmp, "easycaptionkit-chrome-Notes1");
  fs.mkdirSync(mine);
  fs.writeFileSync(path.join(mine, "notes.txt"), "the user's own");
  for (const name of ["easycaptionkit-chrome-Empty1", "easycaptionkit-ask-Empty1", "easycaptionkit-ask-toolong"]) fs.mkdirSync(path.join(tmp, name));
  const asked = path.join(tmp, "easycaptionkit-ask-Files1");
  fs.mkdirSync(asked);
  fs.writeFileSync(path.join(asked, "a file"), "");
  // Nothing is a day old yet.
  const before = holds(tmp);
  clearOldProfiles(tmp);
  assert.deepEqual(holds(tmp), before);
  // Nor does any go where others may give another folder its name.
  fs.chmodSync(tmp, 0o777);
  clearOldProfiles(tmp, Date.now() + 2 * 24 * 3600 * 1000);
  assert.deepEqual(holds(tmp), before);
  for (const [text, whose] of [["README.md", "you clear"], ["skills/easycaptionkit/SKILL.md", "the user clears"]]) assert.match(fs.readFileSync(path.join(__dirname, "..", text), "utf8"), new RegExp(`except on Windows and in a temporary folder where others may give what is there another name[^.]*: there it stays until Windows or ${whose} it\\.`), text);
  fs.chmodSync(tmp, 0o755);
  clearOldProfiles(tmp, Date.now() + 2 * 24 * 3600 * 1000);
  assert.deepEqual(holds(tmp), ["easycaptionkit-ask-Files1", path.join("easycaptionkit-ask-Files1", "a file"), "easycaptionkit-ask-toolong", "easycaptionkit-chrome-Notes1", path.join("easycaptionkit-chrome-Notes1", "notes.txt")]);
  assert.deepEqual([planted.profile, left.profile, left.folder].filter((folder) => fs.existsSync(folder)), []);
  assert.deepEqual(holds(victim), ["com.google.Chrome.aB3xYz", ...["SingletonCookie", "SingletonSocket", "wedding.jpg"].map((name) => path.join("com.google.Chrome.aB3xYz", name))]);
});

// A run can be killed outright as it removes its profile, by a second Ctrl-C or
// by what stops a job that takes too long. What is left is known for a profile
// by its Local State, so that goes last.
test("a profile's Local State goes last, once nothing else is in it, so the sweep takes one whose removal was cut short, or that held a name that would not go", { skip }, () => {
  const { removeProfile, clearOldProfiles } = require(CHROME_JS);
  const tmp = path.join(h.dir, "cut-short");
  fs.mkdirSync(tmp, { mode: 0o755 });
  const profile = path.join(tmp, "easycaptionkit-chrome-Half01");
  const lay = () => {
    for (const name of ["Default", "GrShaderCache", "config"]) {
      fs.mkdirSync(path.join(profile, name, "in"), { recursive: true });
      fs.writeFileSync(path.join(profile, name, "in", "a file"), "x");
    }
    for (const name of ["First Run", "Last Version", "Local State", "Variations"]) fs.writeFileSync(path.join(profile, name), "{}");
  };
  const real = fs.rmSync;
  // Every name there as each removal starts.
  lay();
  const seen = [];
  fs.rmSync = (at, options) => {
    if (at === profile || at === path.join(profile, "Local State")) seen.push(fs.readdirSync(profile));
    return real(at, options);
  };
  try {
    removeProfile(profile);
  } finally {
    fs.rmSync = real;
  }
  assert.deepEqual(seen, [["Local State"]]);
  assert.deepEqual(fs.readdirSync(tmp), []);
  // Whether the profile's name is its own yet is asked before each step.
  const { profile: asked, folder } = leftProfile(tmp, "easycaptionkit-chrome-Asked1");
  const steps = [];
  fs.rmSync = (at, options) => {
    steps.push(at === asked ? "the profile" : path.dirname(at) === folder ? "Chrome's folder" : "a name in the profile");
    return real(at, options);
  };
  try {
    removeProfile(asked, "", () => Boolean(steps.push("asked")));
  } finally {
    fs.rmSync = real;
  }
  assert.deepEqual(steps, ["asked", "Chrome's folder", "Chrome's folder", "asked", "a name in the profile", "asked", "a name in the profile", "asked", "the profile"]);
  assert.deepEqual(fs.readdirSync(tmp), []);
  // The process ends at the n-th removal.
  for (let most = 0, ended = true; ended; most++) {
    lay();
    ended = false;
    let calls = 0;
    fs.rmSync = (at, options) => {
      if (ended || calls++ === most) {
        ended = true;
        throw Object.assign(new Error("killed"), { code: "KILLED" });
      }
      return real(at, options);
    };
    try {
      removeProfile(profile);
    } catch (err) {
      assert.equal(err.code, "KILLED");
    } finally {
      fs.rmSync = real;
    }
    if (ended) assert.ok(fs.existsSync(path.join(profile, "Local State")), `at removal ${most + 1}`);
    clearOldProfiles(tmp, Date.now() + 2 * 24 * 3600 * 1000);
    assert.deepEqual(fs.readdirSync(tmp), [], `at removal ${most + 1}`);
  }
  // A name that will not go: every other one goes, and the profile is told.
  if (process.getuid && process.getuid() === 0) return;
  lay();
  const held = path.join(profile, "GrShaderCache", "in");
  fs.chmodSync(held, 0o500);
  try {
    assert.throws(() => removeProfile(profile), { code: "EACCES" });
    assert.deepEqual(fs.readdirSync(profile).sort(), ["GrShaderCache", "Local State"]);
  } finally {
    fs.chmodSync(held, 0o700);
  }
  clearOldProfiles(tmp, Date.now() + 2 * 24 * 3600 * 1000);
  assert.deepEqual(fs.readdirSync(tmp), []);
});

// Chrome takes the links to its socket's folder out of its profile as it closes,
// and then the folder. One killed in between, as close() kills one that has not
// ended in two seconds, leaves the folder with nothing that names it.
test("the folder of the socket of a Chrome that is killed as it closes goes with its profile, though the profile does not name it any more", { skip }, async () => {
  const { launch } = require(CHROME_JS);
  const folder = path.join(h.dir, "closing");
  const tmp = path.join(folder, "tmp");
  fs.mkdirSync(tmp, { recursive: true });
  const chrome = path.join(folder, "chrome");
  // It hears on 3 and answers on 4, in JSON ended by a NUL, as Chrome does, and
  // has the socket beside the profile, as Chrome has it on a Mac.
  const script = `#!${process.execPath}
const fs = require("fs");
const path = require("path");
if (process.argv.includes("--version")) {
  console.log("Chromium 140.0.0.0, a stand-in");
  process.exit(0);
}
const profile = process.argv.find((a) => a.startsWith("--user-data-dir=")).slice("--user-data-dir=".length);
const socket = path.join(fs.mkdtempSync(path.join(path.dirname(profile), "org.chromium.Chromium.")), "SingletonSocket");
fs.writeFileSync(${JSON.stringify(path.join(folder, "socket"))}, path.dirname(socket));
fs.writeFileSync(socket, "");
for (const dir of [profile, path.dirname(socket)]) fs.symlinkSync("0123456789", path.join(dir, "SingletonCookie"));
fs.symlinkSync(socket, path.join(profile, "SingletonSocket"));
let heard = "";
fs.createReadStream(null, { fd: 3 }).on("data", (text) => {
  heard += text;
  for (let end; (end = heard.indexOf("\0")) >= 0; ) {
    const { id, method } = JSON.parse(heard.slice(0, end));
    heard = heard.slice(end + 1);
    if (method === "Browser.close") for (const name of ["SingletonSocket", "SingletonCookie"]) fs.unlinkSync(path.join(profile, name));
    else fs.writeSync(4, JSON.stringify({ id, result: {} }) + "\0");
  }
});
setInterval(() => {}, 1000);
`;
  fs.writeFileSync(chrome, script, { mode: 0o755 });
  const saved = { TMPDIR: process.env.TMPDIR, CHROME_PATH: process.env.CHROME_PATH };
  process.env.TMPDIR = tmp;
  process.env.CHROME_PATH = chrome;
  try {
    const browser = await launch({ width: 320, height: 240 });
    const socket = fs.readFileSync(path.join(folder, "socket"), "utf8");
    assert.deepEqual(fs.readdirSync(socket).sort(), ["SingletonCookie", "SingletonSocket"]);
    await browser.close();
    assert.equal(fs.existsSync(socket), false, socket);
    assert.deepEqual(fs.readdirSync(tmp), []);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

// Node 24's rmSync ends with no error, and the folder there, once a name in it
// goes away while it walks, as Chrome's helpers remove files as they end; and
// the error it throws for a folder in use has an empty code.
test("a folder rmSync leaves behind without a word, or finds busy, is removed again until it is gone, and one that cannot be is told", { skip }, () => {
  const { removeFolder } = require("../skills/easycaptionkit/scripts/lib/running");
  const real = fs.rmSync;
  const folder = path.join(h.dir, "left-behind");
  const asked = (answers) => {
    fs.mkdirSync(path.join(folder, "in"), { recursive: true });
    let calls = 0;
    fs.rmSync = (dir, options) => {
      const answer = answers[calls++];
      if (answer) throw Object.assign(new Error(`${answer}: no`), { code: answer === "no code" ? "" : answer });
      return answer === "" ? undefined : real(dir, options);
    };
    try {
      removeFolder(folder);
      return [calls, fs.existsSync(folder)];
    } catch (err) {
      return [calls, fs.existsSync(folder), err.message];
    } finally {
      fs.rmSync = real;
    }
  };
  assert.deepEqual(asked([undefined]), [1, false]);
  assert.deepEqual(asked(["", "", undefined]), [3, false]);
  assert.deepEqual(asked(["EBUSY", "ENOTEMPTY", undefined]), [3, false]);
  assert.deepEqual(asked(["no code", "no code", undefined]), [3, false]);
  assert.deepEqual(asked(["EACCES"]), [1, true, "EACCES: no"]);
  assert.deepEqual(asked(Array(9).fill("")), [9, true, `${folder} could not be removed`]);
  assert.deepEqual(asked(Array(9).fill("EBUSY")), [9, true, "EBUSY: no"]);
  fs.rmSync(folder, { recursive: true });
  removeFolder(folder);
});
