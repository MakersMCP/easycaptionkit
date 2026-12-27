"use strict";

// The user's Chrome, headless, over the DevTools protocol on a pipe (file
// descriptors 3 and 4), so no port is opened. Each run gets a throwaway
// profile, and the browser stays offline: a page and the files it names, as
// its fonts, come from the run over that pipe (see openPage()), and a
// resolver rule fails every name and address the browser would reach. Behind the rule, where no Chrome
// policy sets a proxy or a DNS over HTTPS of its own, every request goes
// to a proxy at 127.0.0.1:9 that refuses it, and the browser's DNS over
// HTTPS, whose requests Chrome sends past any proxy, is off (see launch()).
//
// On a Mac, Chrome asks for the login keychain under a fresh profile
// unless it gets a mock keychain and a basic password store.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const programs = require("./programs");
const { ofFile } = require("./given");
const { othersRename, makeTemp, isOurs, forgetTemp } = require("./temp");
const { findProgram, wholePath } = require("./program");
const { track, trackFolder, untrackFolder, removeFolder, kill, sleep } = require("./running");

// The end of each message that says no Chrome draws here: libass draws
// without one, and draws a font of fonts.css only where this ffmpeg's
// libass can use its files, which a run with --libass asks it before it
// draws.
const LIBASS = "--libass has ffmpeg draw the captions without Chrome where this ffmpeg's libass can use the font files of fonts.css.";

// Chrome as a run looks for it and asks it its version (see
// programs.find()): the whole path CHROME_PATH gives, or a name on PATH,
// as FFMPEG_PATH is read; else where macOS and Windows install it, and in
// PATH's absolute folders by each of its names. It answers with a version number, as "Google
// Chrome 155.0.8059.84". On Windows, where Chrome prints no version, it is
// not asked, and taken once nothing keeps it from running.
const CHROME = {
  name: "Chrome",
  variable: "CHROME_PATH",
  args: ["--version"],
  answers: (stdout) => /\d+\.\d+/.test(stdout),
  names: ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome", "microsoft-edge", "brave-browser"],
  first: () => {
    const mac = [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Chromium.app/Contents/MacOS/Chromium",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
      "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
      path.join(os.homedir(), "Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
    ];
    const win = [
      path.join(process.env.PROGRAMFILES || "C:\\Program Files", "Google\\Chrome\\Application\\chrome.exe"),
      path.join(process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)", "Google\\Chrome\\Application\\chrome.exe"),
      path.join(process.env.LOCALAPPDATA || "", "Google\\Chrome\\Application\\chrome.exe"),
      path.join(process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)", "Microsoft\\Edge\\Application\\msedge.exe"),
    ];
    const listed = process.platform === "darwin" ? mac : process.platform === "win32" ? win : [];
    return listed.filter(Boolean).map((file) => ({ file, name: "Chrome", where: "installed on this machine" }));
  },
  ask: process.platform !== "win32",
  // A script CHROME_PATH names can leave a program running beside Chrome.
  leaves: true,
  // Asked its version as it is started to draw (see browserEnv()).
  startIn: () => {
    let made;
    try {
      made = makeTemp(tempFolder(), "easycaptionkit-ask-");
    } catch (err) {
      throw Object.assign(new Error(tempProblem() || `Chrome could not be asked its version: no folder could be made for it in ${tempFolder()} (${notMade(err)})`), { unusable: true });
    }
    // A run stopped as Chrome is asked takes the folder away too, and one
    // killed outright leaves it to a later run (see clearOldProfiles()). A
    // folder that stays, as one a wrapper still writes in, is left to that
    // run too, and stops none that Chrome answered.
    const remove = (dir) => {
      try {
        removeFolder(dir, undefined, () => isOurs(dir));
      } catch {
        // Left to a later run.
      }
      forgetTemp(dir);
    };
    const dir = trackFolder(made, remove);
    return {
      env: browserEnv(),
      cwd: dir,
      done: () => {
        untrackFolder(dir);
        remove(dir);
      },
    };
  },
  none: `easycaptionkit needs Chrome to draw the captions, and none was found. Install Google Chrome or Chromium, or set CHROME_PATH to one. ${LIBASS}`,
  advice: {
    variable: `Set CHROME_PATH to a Chrome that runs, or unset it and install Google Chrome or Chromium. ${LIBASS}`,
    found: `Install Google Chrome or Chromium, or set CHROME_PATH to a Chrome that runs. ${LIBASS}`,
    late: `Run easycaptionkit again. ${LIBASS}`,
  },
};

// The environment Chrome starts with: the run's own and `more`, with
// PATH's absolute folders alone on PATH, as every program a run starts is
// handed (program.js wholePath), and no folder of the kit's own ahead of
// them. Chrome, or a wrapper in its place, as Ubuntu's google-chrome is a
// script that starts readlink, dirname, mkdir and cat by their names,
// looks a program up on the PATH it is given, and an empty entry, "." or
// another relative one stands for the folder it starts in: a program of
// that name put there ran in its place. It starts in a folder of the run's
// own too, never the folder the user runs the kit from, which can hold
// files downloaded from anywhere: the profile as it draws, a folder made
// for the asking as it is asked its version. So a variable that names a
// temporary folder from the folder the run was started in is handed as a
// whole path.
const browserEnv = (more = {}) => wholePath({ ...process.env, ...tempsWhole(), ...more });

// The variables a temporary folder is named by, as Node's os.tmpdir() reads
// them, in its order.
const TEMP_NAMES = process.platform === "win32" ? ["TEMP", "TMP"] : ["TMPDIR", "TMP", "TEMP"];

// A path as a whole one, or as it is where the folder it is read from was
// removed since the run was started, so that nothing is there.
function whole(folder) {
  try {
    return path.resolve(folder);
  } catch {
    return folder;
  }
}

// The run's temporary folder, and each of the variables that names one from
// the folder the run was started in, all as whole paths.
const tempFolder = () => whole(os.tmpdir());
const tempsWhole = () => Object.fromEntries(TEMP_NAMES.filter((name) => process.env[name] && !path.isAbsolute(process.env[name])).map((name) => [name, whole(process.env[name])]));

// The Chrome a run would take, by what is at its place alone, not run, or
// "" where there is none.
const findChrome = () => programs.locate(CHROME);

// The Chrome that answered, for the CHROME_PATH and the PATH the run works
// with now: a run asks it once, and every Chrome it starts to draw is that
// one. A failure is not kept, so a later call asks again.
let checked = null;

// The Chrome a run draws with, found and asked its version before any work,
// so one that cannot be started or does not answer as Chrome stops the run
// with what the system or the program said, not once it begins to draw.
async function chromeReady(limit = programs.LIMIT) {
  const key = JSON.stringify([process.env.CHROME_PATH, process.env.PATH]);
  if (checked && checked.key === key) return checked.file;
  const { file } = await programs.find(CHROME, limit);
  checked = { key, file };
  return file;
}

// For a run that draws without Chrome and uses it for its pictures alone:
// why there is no Chrome to use, as words that follow "since", or "" when
// it answers.
async function chromeProblem() {
  try {
    await chromeReady();
    return "";
  } catch (err) {
    if (!err.unusable) throw err;
    return err.why;
  }
}

// An error of Chrome's own, not of a file or of ffmpeg: `start` when Chrome
// stopped before it answered at all, as one without a usable sandbox does,
// and `signal` when a signal ended it.
const failed = (message, { start = false, signal = null } = {}) => Object.assign(new Error(message), { chrome: true, start, signal });

// What is wrong with the temporary folder Chrome's profile goes in, as a
// sentence without its end, or "" when it is a folder this run can write:
// TMPDIR names a folder that is not there, a file, or one that cannot be
// written.
function tempProblem(tmp = tempFolder()) {
  const variable = TEMP_NAMES[0];
  let stat;
  try {
    stat = fs.statSync(tmp);
  } catch {
    return `${variable} is ${tmp}, and there is no folder there`;
  }
  if (!stat.isDirectory()) return `${variable} is ${tmp}, which is a file, not a folder`;
  try {
    fs.accessSync(tmp, fs.constants.W_OK);
  } catch {
    return `${variable} is ${tmp}, a folder this run cannot write to`;
  }
  return "";
}

// Why no folder could be made in the temporary folder, with what helps where
// another came in its place, which can be so only where others may give the
// folders there other names (temp.js makeTemp()).
const notMade = (err) => (err.code ? err.message : `${err.message}; set ${TEMP_NAMES[0]} to a folder only you may write in`);

// The temporary folder Chrome is told, by TMPDIR: it makes a folder of its
// own there for the socket of its lock, whose path can be 107 bytes long on
// Linux and 103 on macOS, and does not start where the socket's is longer.
// On Linux it is the profile, so that all Chrome leaves there goes with the
// profile, a file of memory it shares too, which one that was killed had no
// time to remove: by its path where the socket has room there, and else ".",
// the folder Chrome starts in, which is the profile again and leaves room
// however long the path is. The room is that of a folder's name of up to 36
// letters, where Chromium's own, org.chromium.Chromium.XXXXXX, has 28.
// Elsewhere it is the run's temporary folder, and a short one where that is
// long. It is never one where others may give the folder Chrome makes there
// another name, as the run removes that folder by its name (temp.js
// othersRename()).
//
// Chrome ends as it starts where the folder it makes there is open to
// others, as on a disk that gives every folder the same mode, whatever it
// was made with: an NTFS disk on Linux, a network share. The profile was
// made with mode 700, so where it has another its disk is such a one, and
// so is that of the run's temporary folder: Chrome is told a short one then
// too, on another disk where one is there.
const fits = (folder) => Buffer.byteLength(folder) + 1 + 36 + "/SingletonSocket".length <= 107;
const SHORT = ["/tmp", "/var/tmp"];
function chromeTemp(profile, { platform = process.platform } = {}) {
  const tmp = tempFolder();
  if (platform === "win32") return tmp;
  const made = fs.statSync(profile, { throwIfNoEntry: false });
  const open = Boolean(made) && (made.mode & 0o777) !== 0o700;
  if (!open && platform === "linux") return fits(profile) ? profile : ".";
  if (!open && tmp.length <= 60 && !othersRename(tmp)) return tmp;
  for (const dir of SHORT) {
    try {
      fs.accessSync(dir, fs.constants.W_OK);
      if (!open || fs.statSync(dir).dev !== made.dev) return dir;
    } catch {
      // Not this one.
    }
  }
  return tmp;
}

// The folder of the socket Chrome links from a profile, SingletonSocket to
// /tmp/com.google.Chrome.XXXXXX/SingletonSocket, or "": a Chrome that was
// killed, or that is killed as it closes, leaves it behind. It is taken for
// one only where it is as Chrome makes it for this profile: by such a name,
// right in the folder the profile is in or in one of SHORT, where Chrome is
// told to make it (chromeTemp()), a folder and no link, this user's own,
// with the cookie the profile has. So a folder by a profile's name with
// links of its own, as one put in the temporary folder, leads to no other
// folder: in 0.2.0 and before, any folder by such a name went, wherever it
// was, with all in it.
const SOCKET_FOLDER = /^(?:com\.google\.Chrome|org\.chromium\.Chromium|com\.microsoft\.Edge|com\.brave\.Browser)\.\w+$/;
function socketFolder(profile) {
  const cookie = (dir) => fs.readlinkSync(path.join(dir, "SingletonCookie"));
  const real = (dir) => {
    try {
      return fs.realpathSync.native(dir);
    } catch {
      return "";
    }
  };
  try {
    const socket = path.resolve(profile, fs.readlinkSync(path.join(profile, "SingletonSocket")));
    const folder = path.dirname(socket);
    if (path.basename(socket) !== "SingletonSocket" || !SOCKET_FOLDER.test(path.basename(folder))) return "";
    if (![path.dirname(profile), ...SHORT].some((dir) => real(dir) && real(dir) === real(path.dirname(folder)))) return "";
    const stat = fs.lstatSync(folder);
    return stat.isDirectory() && mine(stat) && cookie(folder) === cookie(profile) ? folder : "";
  } catch {
    // No link: Chrome cleaned up after itself, or never got that far.
    return "";
  }
}

// Whether what a stat tells of is this user's own.
const mine = (stat) => !process.getuid || stat.uid === process.getuid();

// A profile, and the folder of its socket, `socket`, as it was read while
// Chrome was up, else as the profile's link names it: of that folder only
// the two names Chrome makes in it, and the folder once it is empty. It is
// looked at once more, as Chrome removes it as it closes, and another user
// can put a link by its name in a shared temporary folder then.
// The Local State goes last, with the profile itself, once nothing else is
// in it: the sweep knows a profile by it (clearOldProfiles()), and a run that
// is killed as its profile goes, or that cannot remove a name in it, leaves
// one the sweep takes. `still` says before each step whether what has the
// profile's name is the run's to remove: its profile, or a folder that a helper
// of Chrome's made there again as it ended (temp.js isOurs()).
function removeProfile(profile, socket = "", still = () => true) {
  if (!still()) return;
  const folder = socket || socketFolder(profile);
  try {
    const stat = folder && fs.lstatSync(folder);
    if (stat && stat.isDirectory() && mine(stat)) {
      for (const name of ["SingletonSocket", "SingletonCookie"]) fs.rmSync(path.join(folder, name), { force: true });
      fs.rmdirSync(folder);
    }
  } catch {
    // Gone, as Chrome removed it.
  }
  let names = [];
  try {
    names = fs.readdirSync(profile);
  } catch {
    // Not there, or told by its own removal below.
  }
  let failure = null;
  for (const name of names) {
    if (name === STATE) continue;
    try {
      removeFolder(path.join(profile, name), failure ? 1 : undefined, still);
    } catch (err) {
      failure = failure || err;
    }
  }
  if (failure) throw failure;
  removeFolder(profile, undefined, still);
}

// The processes of a Chrome that are still going: each one whose command
// line names its profile, as Chrome gives it to every helper it starts,
// and its crash handlers, whose database is in the profile, so they are
// found once the browser that started them is gone too. Chrome writes its
// command line over as one line, so it is searched as text: in /proc on
// Linux, from ps elsewhere. With them, the brokers that serve nobody.
function profileProcesses(profile) {
  const base = path.basename(profile);
  const holds = (command) => (command.includes("--user-data-dir=") || command.includes("--database=")) && command.includes(base);
  const commands = commandLines();
  return [...commands.filter(([, command]) => holds(command)).map(([pid]) => pid), ...brokersLeft(commands)];
}

// The process Chrome has open files for a helper in its sandbox on Linux,
// by its command line, which names its type alone and no profile.
const BROKER = /[\0 ]--type=broker[\0 ]*$/;

// The brokers of helpers that have ended, in this process's own group, which
// a Chrome joins: such a one serves nobody. It ends by itself then, but not
// after Ctrl-\, which reaches it too: it waits 5 s for the answer of the
// crash handler, which has been killed. One whose helper runs, as another
// Chrome's, is left alone.
function brokersLeft(commands) {
  const brokers = commands.filter(([, command]) => BROKER.test(command)).map(([pid]) => pid);
  if (process.platform !== "linux" || !brokers.length) return [];
  const helpers = new Set(commands.filter(([, command]) => command.includes("--type=")).map(([pid]) => pid));
  const own = familyOf("self");
  return brokers.filter((pid) => {
    const its = familyOf(pid);
    return its && own && its.group === own.group && !helpers.has(its.parent);
  });
}

// The parent and the group of a process on Linux, or null once it is gone.
function familyOf(pid) {
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, "latin1");
    const [, parent, group] = stat.slice(stat.lastIndexOf(")") + 2).split(" ").map(Number);
    return { parent, group };
  } catch {
    return null;
  }
}

// Every process's command line but this one's, [pid, command], as text.
function commandLines() {
  const found = [];
  if (process.platform === "win32") return found;
  if (process.platform === "linux") {
    let names = [];
    try {
      names = fs.readdirSync("/proc");
    } catch {
      return found;
    }
    for (const name of names) {
      if (!/^\d+$/.test(name) || Number(name) === process.pid) continue;
      try {
        found.push([Number(name), fs.readFileSync(`/proc/${name}/cmdline`, "latin1")]);
      } catch {
        // Gone while it was read.
      }
    }
    return found;
  }
  // ps by the whole path found in PATH's absolute folders, handed those
  // alone (programs.js).
  const ps = findProgram("ps");
  if (!ps) return found;
  const r = spawnSync(ps, ["-A", "-ww", "-o", "pid=,command="], { encoding: "utf8", timeout: 5000, env: wholePath(process.env) });
  for (const line of String(r.stdout || "").split("\n")) {
    const m = /^\s*(\d+)\s+(.*)$/.exec(line);
    if (m && Number(m[1]) !== process.pid) found.push([Number(m[1]), m[2]]);
  }
  return found;
}

// The profiles that runs killed outright (kill -9, or the system as
// memory ran out) left in the temporary folder, where they stay, since
// such a run cannot tidy up: each of this user's that no process names
// and that has not changed for a day goes as the next Chrome starts. A
// profile is known by the Local State each one has, which launch() writes
// first, or holds nothing yet; the folder Chrome was asked its version in,
// easycaptionkit-ask-, goes where it is empty. A folder by such a name with
// anything else in it is no run's, and stays, as another user's does, as
// the system would not let it go. On Windows, where no command lines are
// read, they stay, and so they do in a temporary folder where others may give
// what is there another name, as something else of the user's can have a
// profile's name by the step that removes it.
const DAY = 24 * 3600 * 1000;
const STATE = "Local State";
function clearOldProfiles(tmp = tempFolder(), now = Date.now()) {
  if (process.platform === "win32" || othersRename(tmp)) return;
  let names = [];
  try {
    names = fs.readdirSync(tmp);
  } catch {
    return;
  }
  const old = names
    .filter((name) => /^easycaptionkit-(?:chrome|ask)-\w{6}$/.test(name))
    .map((name) => path.join(tmp, name))
    .filter((dir) => {
      const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
      return stat && stat.isDirectory() && now - stat.mtimeMs > DAY && mine(stat);
    });
  if (!old.length) return;
  const commands = commandLines().map(([, command]) => command);
  for (const dir of old) {
    if (commands.some((command) => command.includes(path.basename(dir)))) continue;
    try {
      const state = path.basename(dir).startsWith("easycaptionkit-chrome-") && fs.lstatSync(path.join(dir, STATE), { throwIfNoEntry: false });
      if (state && state.isFile()) removeProfile(dir);
      else fs.rmdirSync(dir);
    } catch {
      // Not empty, another user's, or gone already.
    }
  }
}

// Ends a Chrome and every helper it started. Chrome and the helpers it
// draws with run in the process group of the run, as the programs a run
// starts do, so that whatever keeps the run's group (makersmcp's
// supervisor does) keeps its Chrome too. Its crash handlers start a
// session of their own, and end once Chrome is gone. They are all found
// by its profile, but the brokers, which are found once their helpers have
// gone (brokersLeft()). A helper can start another as the first ones go,
// so they are looked for again.
function stopChrome(child, profile) {
  kill(child);
  for (let round = 0; round < 3; round++) {
    const left = profileProcesses(profile);
    if (!left.length) return;
    for (const pid of left) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // Gone already.
      }
    }
    sleep(50);
  }
}

// Why Chrome stopped, from what it printed: its last FATAL line, else its
// last line that is not crashpad's noise about the machine.
function whyStopped(stderr, temp) {
  const lines = String(stderr).split("\n").map((line) => line.trim()).filter(Boolean);
  const line = lines.filter((l) => /:FATAL:/.test(l)).pop() || lines.filter((l) => !/crashpad/i.test(l)).pop() || "";
  const text = line.replace(/^\[[^\]]*\]\s*/, "");
  if (/Socket path too long/i.test(text)) return `the temporary folder's path is too long for Chrome's socket (${temp}); set TMPDIR to a shorter folder`;
  if (/No usable sandbox/i.test(text)) return `Chrome could not start its sandbox here (${text})`;
  return text;
}

// Hands on each message Chrome sends, which ends with a zero byte, from the
// pieces it comes in: a large one, as a picture is, in hundreds of 64 KB,
// which are put together once, when its end is there.
function pipeReader(take) {
  let parts = [];
  return (chunk) => {
    let at = 0;
    for (let end; (end = chunk.indexOf(0, at)) >= 0; at = end + 1) {
      const last = chunk.subarray(at, end);
      const whole = parts.length ? Buffer.concat([...parts, last]) : last;
      parts = [];
      take(whole);
    }
    if (at < chunk.length) parts.push(chunk.subarray(at));
  };
}

// Starts the Chrome a run checked before any work (see chromeReady()),
// asking it first where it was not. A start the system refuses says what
// the system said, never its code alone.
async function launch({ width = 1920, height = 1080 } = {}) {
  let chrome;
  try {
    chrome = await chromeReady();
  } catch (err) {
    throw failed(err.message, { start: true });
  }
  const refused = (err) => failed(programs.startFailure(chrome, err, "Chrome").message, { start: true });
  clearOldProfiles();
  // A profile Chrome cannot have is a Chrome that cannot start. Its path is
  // whole, as Chrome starts in it.
  let made;
  try {
    made = makeTemp(tempFolder(), "easycaptionkit-chrome-");
  } catch (err) {
    throw failed(tempProblem() || `Chrome's profile could not be made in ${tempFolder()}: ${notMade(err)}`, { start: true });
  }
  // The folder of Chrome's socket, once Chrome is up: as it closes it removes
  // the profile's link to it first, so one killed right then leaves a folder
  // that nothing leads to.
  let socket = "";
  const remove = (dir) => {
    removeProfile(dir, socket, () => isOurs(dir));
    forgetTemp(dir);
  };
  const profile = trackFolder(made, remove);
  const temp = chromeTemp(profile);
  const drop = () => {
    untrackFolder(profile);
    try {
      remove(profile);
    } catch {
      // Left for the system's temp cleanup.
    }
  };
  // The browser asks no DNS over HTTPS server by itself. Measured on Chrome
  // 155.0.8059.84 (2026-12-01): where the machine's resolver was one Chrome
  // knows a DNS over HTTPS server for, as Google's, Cloudflare's, Quad9's,
  // OpenDNS's or an ISP's like Comcast's, over IPv4 or IPv6, a browser that
  // lived past about 5 s turned to that server by itself. It asked the
  // resolver for the server's address over UDP port 53 and made requests to
  // the server that Chrome makes to go past any proxy, so they went past
  // the one below: where the resolver answered, it connected to the server
  // on port 443 itself, over QUIC as well where the answer offered HTTP/3.
  // Where no Chrome policy was set, each of three holds stopped that alone,
  // and the run's files stayed the same byte for byte. All three are here,
  // so that on such a machine no one of them is the only thing that does:
  // the Local State written here before Chrome starts, which sets its DNS
  // over HTTPS mode off; DnsOverHttpsUpgrade in --disable-features; and the
  // resolver rule (both below). A Chrome policy outranks the Local State
  // and the proxy switches, and the feature name does not stop a DNS over
  // HTTPS policy that names its own server. Under such a policy, and under
  // one that sets a proxy, only the rule kept Chrome 155's requests in the
  // browser, as it fails addresses as well as names. A profile that cannot
  // be given the file starts no Chrome.
  try {
    fs.writeFileSync(path.join(profile, STATE), JSON.stringify({ dns_over_https: { mode: "off" } }));
  } catch (err) {
    drop();
    throw failed(`Chrome's profile could not be made in ${tempFolder()}: its Local State, which turns Chrome's own DNS over HTTPS off, could not be written (${err.message})`, { start: true });
  }
  const args = [
    "--headless=new", "--hide-scrollbars", "--mute-audio", "--no-first-run", "--no-default-browser-check",
    "--disable-extensions", "--disable-sync", "--disable-default-apps", "--disable-background-networking",
    "--disable-component-update", "--disable-domain-reliability", "--disable-breakpad", "--metrics-recording-only",
    // Chrome reads one value of this switch, the last, so every name the
    // kit turns off is in this one. DnsOverHttpsUpgrade keeps Chrome from
    // upgrading the machine's resolver to its DNS over HTTPS server, and
    // leaves its mode at automatic with no server to turn to; the Local
    // State above sets the mode off. Chrome passes over a feature name it
    // does not know without a word, so the file holds where a later Chrome
    // has no feature by this name, unless a Chrome policy sets DNS over
    // HTTPS, which outranks the file; the rule below holds either way.
    "--disable-features=Translate,MediaRouter,OptimizationHints,AutofillServerCommunication,DnsOverHttpsUpgrade",
    "--use-mock-keychain", "--password-store=basic",
    // The same colors and the same letters on every computer: sRGB, no
    // hinting, and none of the red and blue edges a desktop's own setting can
    // give to letters.
    "--force-color-profile=srgb", "--font-render-hinting=none", "--disable-lcd-text",
    // Chrome's sandbox does not start as root; anyone else keeps it.
    ...(process.getuid && process.getuid() === 0 ? ["--no-sandbox"] : []),
    ...(process.platform === "linux" ? ["--disable-dev-shm-usage"] : []),
    // The rule fails every name and address the browser would reach, as
    // the kit needs none: its pages and what they name come over the pipe
    // DevTools runs on. With the rule alone, Chrome 155 still started its
    // DNS over HTTPS requests, and they ended in the browser with
    // ERR_NAME_NOT_RESOLVED, nothing asked and nothing sent. It fails
    // 127.0.0.1 too, where a local proxy agent may listen: a Chrome policy
    // that names a proxy there outranks the proxy switches, and with
    // 127.0.0.1 left out of the rule, Chrome 155 handed such an agent its
    // own requests, which the agent sends on. The proxy switches send every
    // request, loopback's too, to a proxy at 127.0.0.1:9 that refuses it,
    // but not those Chrome makes to go past any proxy, as its DNS over
    // HTTPS requests are. With the rule, Chrome 155 did not reach that
    // proxy either, as the rule fails its address too, and its requests
    // ended in the browser. The proxy is there for a Chrome that loses the
    // rule to a later --host-resolver-rules, as Chrome reads the last.
    "--host-resolver-rules=MAP * ^NOTFOUND",
    "--proxy-server=http://127.0.0.1:9", "--proxy-bypass-list=<-loopback>",
    // WebRTC sends UDP past a proxy, to an address as well as to a name,
    // unless it is held to one that carries UDP, which this one does not. No
    // page of the kit's uses it.
    "--webrtc-ip-handling-policy=disable_non_proxied_udp",
    "--remote-debugging-pipe", `--user-data-dir=${profile}`, `--window-size=${width},${height}`, "about:blank",
  ];
  // A helper process left running writes into the profile after it is
  // removed: each stop ends them all. On Linux, Chrome keeps its crash
  // reports where its own config would be, not in the profile it is given,
  // and a dump of a crash would stay in the user's own Chrome folder for
  // good: that place is in the profile too, so they go with it. The
  // user's fontconfig stays where it is.
  let child;
  const stop = () => stopChrome(child, profile);
  try {
    child = track(spawn(chrome, args, { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"], cwd: profile, env: browserEnv({ TMPDIR: temp, CHROME_CONFIG_HOME: path.join(profile, "config") }) }), stop);
  } catch (err) {
    drop();
    throw refused(err);
  }
  // Settles when Chrome is gone, whether it exited or never started.
  const gone = new Promise((resolve) => {
    child.once("exit", resolve);
    child.once("error", resolve);
  });
  // With no file descriptor left for them Node makes no pipes, and says
  // why a moment later.
  if (!child.stdio || !child.stderr || !child.stdio[3] || !child.stdio[4]) {
    const err = await new Promise((resolve) => child.once("error", resolve));
    drop();
    throw refused(err);
  }
  let stderr = "";
  child.stderr.on("data", (d) => (stderr = (stderr + d).slice(-8000)));
  const told = new Promise((resolve) => child.stderr.once("close", resolve));
  const pending = new Map();
  const listeners = new Set();
  let id = 0;
  let dead = null;
  // Fails with Chrome's own error once Chrome is gone, so that a wait for
  // something Chrome would have sent, as a page's load, ends with it: once
  // Chrome is gone nothing else is left to keep the process going, and it
  // would end in the middle of the run, its code 0, with nothing said.
  let fall = () => {};
  const lost = new Promise((resolve, reject) => (fall = reject));
  lost.catch(() => {});
  // Whether Chrome has answered once: what stops it before that stops it
  // at the start.
  let answered = false;
  child.on("exit", async (code, signal) => {
    // What Chrome printed last can come in after it exits. The wait keeps
    // the process going, so the error is there for what waits on Chrome.
    let wait = null;
    await Promise.race([told, new Promise((resolve) => (wait = setTimeout(resolve, 500)))]);
    clearTimeout(wait);
    // Where this process was busy as the time ran out, what came in
    // meanwhile is read before an immediate, but not before a timer.
    await new Promise((resolve) => setImmediate(resolve));
    const why = whyStopped(stderr, temp);
    // SIGKILL is how the system stops a program when memory runs out, as
    // on a machine running many jobs, and such a program says nothing.
    const how = signal === "SIGKILL" ? "Chrome was stopped by SIGKILL, as the system stops a program when memory runs out" : `Chrome stopped (${signal ? `killed by ${signal}` : `exit ${code}`})${why ? `: ${why}` : ""}`;
    dead = failed(how, { start: !answered, signal });
    for (const waiting of pending.values()) waiting.reject(dead);
    pending.clear();
    fall(dead);
    // A program that a wrapper script left running beside Chrome holds the
    // other ends of its pipes, and the run's process waited for that program
    // to end before it did, the run over.
    for (const pipe of [child.stderr, child.stdio[3], child.stdio[4]]) pipe.destroy();
  });
  child.on("error", (err) => {
    dead = refused(err);
    for (const waiting of pending.values()) waiting.reject(dead);
    pending.clear();
    fall(dead);
  });
  child.stdio[4].on("data", pipeReader((bytes) => {
    const message = JSON.parse(bytes.toString("utf8"));
    if (message.id && pending.has(message.id)) {
      const waiting = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) waiting.reject(failed(message.error.message));
      else waiting.resolve(message.result || {});
    } else for (const listener of listeners) listener(message);
  }));
  child.stdio[3].on("error", () => {});
  // A call with no answer in `wait` ms, 60 s unless the call says, is an
  // error, not a hang.
  const send = (method, params = {}, sessionId, wait = 60_000) =>
    new Promise((resolve, reject) => {
      if (dead) return reject(dead);
      const n = ++id;
      const timer = setTimeout(() => {
        if (pending.delete(n)) reject(failed(`Chrome did not answer ${method} within ${wait / 1000} s`, { start: !answered }));
      }, wait);
      timer.unref();
      pending.set(n, { resolve: (v) => (clearTimeout(timer), resolve(v)), reject: (e) => (clearTimeout(timer), reject(e)) });
      child.stdio[3].write(JSON.stringify({ id: n, method, params, ...(sessionId ? { sessionId } : {}) }) + "\0");
    });
  try {
    await send("Browser.getVersion");
    answered = true;
    socket = socketFolder(profile);
  } catch (err) {
    stop();
    await gone;
    drop();
    throw err;
  }
  return {
    send,
    lost,
    on: (fn) => listeners.add(fn),
    off: (fn) => listeners.delete(fn),
    async page() {
      const { targetId } = await send("Target.createTarget", { url: "about:blank" });
      const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
      return { sessionId, targetId, call: (method, params, wait) => send(method, params, sessionId, wait) };
    },
    // Asks Chrome to quit, so it clears its own temp files, and kills it
    // when it does not within two seconds. The profile goes after.
    async close() {
      if (!dead) send("Browser.close").catch(() => {});
      const timer = setTimeout(stop, 2000);
      await gone;
      clearTimeout(timer);
      // A helper process still going would write into the profile.
      stop();
      drop();
    },
  };
}

// Runs an expression in a page and gives its value, waiting for a promise
// it gives: for `timeout` ms, which Chrome holds it to, and a moment more
// for Chrome's answer, where a call is otherwise given 60 s, so the fit of
// a hundred thousand words gets the two minutes it is given.
async function evaluate(page, expression, timeout = 30_000) {
  const r = await page.call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, timeout }, timeout + 10_000);
  if (r.exceptionDetails) {
    const d = r.exceptionDetails;
    throw failed(`the captions page failed: ${((d.exception && d.exception.description) || d.text || "error").split("\n")[0]}`);
  }
  return r.result ? r.result.value : undefined;
}

// The address a page has: its own, and one that leads nowhere.
const PAGE = "https://easycaptionkit.invalid/";
// Chrome takes a DevTools message of up to 100 MB and answers nothing more
// past that, so a larger file, as base64 makes it, is not there for a page.
const MOST_HANDED = 64 * 1024 * 1024;

// What a page gets for an address it asks for: its own HTML, the file it
// names, or null.
function handed(url, html, files) {
  const name = url.startsWith(PAGE) ? url.slice(PAGE.length) : null;
  const file = name === "" ? Buffer.from(html) : name !== null && Object.hasOwn(files, name) ? files[name] : null;
  if (file === null) return null;
  if (Buffer.isBuffer(file)) return file.length > MOST_HANDED ? null : file;
  try {
    return ofFile(file, (fd, stat) => (stat.size > MOST_HANDED ? null : fs.readFileSync(fd)));
  } catch {
    // Not there any more, or not to be read: the page does without it.
    return null;
  }
}

// Opens a page of the given size from its HTML, with a see-through
// background when `transparent`, and waits for it to load, for 30 s at
// most, or until Chrome is gone, with Chrome's own error. The timer keeps
// the process going while it waits.
//
// `files` are those the page names, by the names it has for them: each its
// bytes, or the path of a file the run was given, as a font of fonts.css,
// read once the page asks for it. The page and its files go to Chrome over
// the pipe and none is opened from the disk, so a page is always the one the
// run made, whatever is in the folders it works in. Chrome lets a page at
// such an address open no file of the machine's, and any other address the
// page asks for fails here.
async function openPage(browser, html, { width, height, transparent = false, files = {} }) {
  const page = await browser.page();
  browser.on((message) => {
    if (message.sessionId !== page.sessionId || message.method !== "Fetch.requestPaused") return;
    const { requestId, request } = message.params;
    const body = handed(request.url, html, files);
    const refuse = () => page.call("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" });
    const responseHeaders = [
      { name: "Content-Type", value: request.url === PAGE ? "text/html; charset=utf-8" : "application/octet-stream" },
      { name: "Cache-Control", value: "no-store" },
    ];
    // What Chrome does not take fails too, and with Chrome gone so does the
    // wait below.
    (body ? page.call("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders, body: body.toString("base64") }).catch(refuse) : refuse()).catch(() => {});
  });
  await page.call("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
  await page.call("Page.enable");
  await page.call("Runtime.enable");
  await page.call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  if (transparent) await page.call("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
  let timer = null;
  let on = null;
  const loaded = new Promise((resolve) => {
    on = (message) => {
      if (message.sessionId === page.sessionId && message.method === "Page.loadEventFired") resolve(true);
    };
    browser.on(on);
    timer = setTimeout(() => resolve(false), 30_000);
  });
  try {
    const { errorText } = await page.call("Page.navigate", { url: PAGE });
    if (errorText) throw failed(`the captions page did not load (${errorText})`);
    if (!(await Promise.race([loaded, browser.lost]))) throw failed("the captions page did not load within 30 s");
  } finally {
    clearTimeout(timer);
    browser.off(on);
  }
  return page;
}

module.exports = { CHROME, findChrome, chromeReady, chromeProblem, tempProblem, launch, evaluate, openPage, whyStopped, chromeTemp, pipeReader, socketFolder, removeProfile, clearOldProfiles };
