"use strict";

// What a run has going at a time: the programs it started (ffmpeg,
// ffprobe, Chrome) and the temporary folders they use. A run that is
// stopped with Ctrl-C or a kill ends the programs and removes the folders,
// so no ffmpeg keeps encoding into a deleted file and no Chrome profile is
// left in the temporary folder.

const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { findProgram, wholePath } = require("./program");

const children = new Map();
const folders = new Map();

// Ends a program, and on Windows all it started with it: the ffmpeg.exe that
// Chocolatey puts on PATH starts the real one, which went on writing the video
// without it. One that has ended is left, as its number can be another's by
// then.
function kill(child) {
  try {
    const taskkill = process.platform === "win32" && child.exitCode === null && child.signalCode === null && child.pid && findProgram("taskkill");
    if (!taskkill || spawnSync(taskkill, ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true, timeout: 5000, env: wholePath(process.env) }).status !== 0) child.kill("SIGKILL");
  } catch {
    // Already gone.
  }
}

// `stop` ends the child and what it started that would outlive it, as
// Chrome's helper processes would; by default the child is killed as above.
// It runs at once, since a run that is stopped ends right after.
// What goes wrong with one of its pipes is let go, as its own error or its end
// says it: where Windows cannot start a program its pipes can fail as well, and
// one nobody listened to ended the run in Node.js's words.
function track(child, stop = () => kill(child)) {
  for (const pipe of child.stdio || []) pipe?.on("error", () => {});
  children.set(child, stop);
  const done = () => children.delete(child);
  child.once("exit", done);
  child.once("error", done);
  return child;
}

// `remove` takes the folder away; it runs when the run is stopped.
function trackFolder(dir, remove) {
  folders.set(dir, remove);
  return dir;
}

function untrackFolder(dir) {
  folders.delete(dir);
}

// Waits without letting anything else run, as a run that is stopped has
// to before it ends.
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// Removes a folder with all in it, and looks whether it is gone: Node 24's
// rmSync gives up without an error, and leaves the folder, once something in
// it goes before it comes to it, as the files of a Chrome that is ending do,
// and its own retries do not wait. What is still used, or goes meanwhile, is
// tried again, 50 ms later and then 50 ms more each time, for some 2 s in
// all, and so is what fails with no code, as a folder in use does in Node
// 24. A folder that stays is an error, as rmSync gives it, or with its name
// alone where rmSync gave none. `still` says before each try whether the name
// is the folder's yet: where it is not, nothing goes by it.
const AGAIN = new Set(["EBUSY", "EMFILE", "ENFILE", "ENOENT", "ENOTEMPTY", "EPERM"]);
function removeFolder(dir, tries = 9, still = () => true) {
  for (let n = 1; ; n++) {
    if (!still()) return;
    let failure = null;
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch (err) {
      failure = err;
    }
    if (!fs.lstatSync(dir, { throwIfNoEntry: false })) return;
    if (n >= tries || (failure && failure.code && !AGAIN.has(failure.code))) throw failure || new Error(`${dir} could not be removed`);
    sleep(50 * n);
  }
}

function stopAll() {
  const killed = children.size > 0;
  for (const [, stop] of children) stop();
  children.clear();
  // A moment for the killed programs to be gone, so none of them writes
  // into a folder after it is removed.
  if (killed && folders.size) sleep(200);
  for (const [dir, remove] of folders) {
    try {
      remove(dir);
    } catch {
      // Left for the system's temp cleanup.
    }
  }
  folders.clear();
}

// The folders a run works in, by their paths, from when the run made or first
// looked at each: the out folder, its work folder and those in it. Where
// others may write in the folder one stands in, as in one a team shares,
// another folder, or a link to one, can have its name by the run's next step,
// and what is in that is no run's. So a run looks right before each step that
// writes, moves or removes there whether every folder held on the way still
// has the number on its disk it had, and stops where one has not (kit lessons
// 3.24). Each is held open too, but on Windows, so that its number stays its
// own, and on Linux the step goes to that very folder, whatever has its name
// by then; elsewhere, and where there is no /proc or no descriptor left, it
// goes by the name. A step in a folder that is not held goes by the name.
const held = new Map();
const inside = (folder) => held.get(folder)?.open || folder;
const through = (at) => path.join(inside(path.dirname(at)), path.basename(at));
const holds = (folder) => held.has(folder);

// A folder's number on its disk, by its path or a descriptor of it, or null
// for a link, a file or nothing.
function folderId(at) {
  try {
    const stat = typeof at === "number" ? fs.fstatSync(at, { bigint: true }) : fs.lstatSync(at, { bigint: true });
    return stat.isDirectory() ? `${stat.dev}:${stat.ino}` : null;
  } catch {
    return null;
  }
}
const isFolder = (at) => folderId(at) !== null;
const isHeld = (at) => isFolder(at) && held.get(at)?.id === folderId(at);

// Held until let go of as many times as it was held, as two runs of one
// process can be given one out folder.
function hold(at) {
  // Held since an earlier look: that folder stays the one meant.
  if (held.has(at)) {
    held.get(at).times++;
    return;
  }
  const folder = { id: folderId(at), times: 1 };
  held.set(at, folder);
  if (process.platform === "win32") return;
  try {
    folder.fd = fs.openSync(through(at), fs.constants.O_RDONLY | fs.constants.O_DIRECTORY);
    // The one opened, where another had the name for the look above alone.
    const open = `/proc/self/fd/${folder.fd}`;
    const id = folderId(`${open}/.`);
    if (id) Object.assign(folder, { id, open });
  } catch {
    // Reached by its name.
  }
}

function letGo(at) {
  const folder = held.get(at);
  if (!folder || --folder.times) return;
  held.delete(at);
  if (folder.fd !== undefined) fs.closeSync(folder.fd);
}

// The first folder held on the way to a path that is no longer the one held,
// or "", and what a message says of it.
const lostOn = (at) => [...held.keys()].find((folder) => (at === folder || at.startsWith(folder + path.sep)) && !isHeld(folder)) || "";
function lostWords(at) {
  try {
    fs.lstatSync(at);
  } catch {
    return `the folder ${at} is not there any more`;
  }
  return `something else took the place of the folder ${at} meanwhile, and nothing was moved or removed through it`;
}

// The way a step takes to a path, once the folders held on it are looked at,
// and the folder a program starts in.
function wayTo(at) {
  const folder = lostOn(at);
  if (folder) throw Object.assign(new Error(lostWords(folder)), { lost: true });
  return through(at);
}
const wayIn = (folder) => wayTo(folder) && inside(folder);

// What the system said of a step, with the folders by their names.
const byNames = (text) => text.replace(/\/proc\/self\/fd\/\d+/g, (open) => [...held.keys()].find((at) => held.get(at).open === open) || open);

// A folder made, in one held, and held from then on. One just made is empty:
// with anything in it, or not to be read, it is another that has its name by
// then, or none, and is as good as lost.
function makeFolderIn(at, mode = 0o777) {
  fs.mkdirSync(wayTo(at), { mode });
  hold(at);
  let empty = false;
  try {
    empty = !fs.readdirSync(inside(at)).length;
  } catch {
    // Not there by its name any more.
  }
  if (!empty) held.get(at).id = null;
}

// Whether a folder just made and held is this user's. Others who may write in
// the folder it stands in can give it another name and put an empty one of
// theirs, open to all, in its place before it is held. A disk can give all
// that is made on it to one number, as NFS and SMB do: a file made there now
// has that number too.
function isOwn(at) {
  if (!process.getuid) return true;
  const { fd } = held.get(at);
  const { uid } = fd === undefined ? fs.lstatSync(at) : fs.fstatSync(fd);
  if (uid === process.getuid()) return true;
  const file = path.join(at, ".whose");
  let made;
  try {
    made = fs.openSync(wayTo(file), "wx", 0o600);
    const same = fs.fstatSync(made).uid === uid;
    fs.unlinkSync(wayTo(file));
    return same;
  } catch {
    // Not to be written in, or gone.
    return false;
  } finally {
    if (made !== undefined) fs.closeSync(made);
  }
}

// Shuts a folder just made and held to what others may do there past the mode
// it was to have, `most`, where they may all the same: an ACL a network disk
// hands down can open it, and a folder of this user's that a team may write in,
// moved to its name before it was held, is no less open. A service that systemd
// runs with RestrictSUIDSGID may set no mode with the setgid bit a team's
// folder hands down, and sets the one without it (kit lessons 3.37). Returns
// whether it is empty still.
function shut(at, most) {
  const { fd } = held.get(at);
  const { mode } = fd === undefined ? { mode: 0 } : fs.fstatSync(fd);
  if (!(mode & 0o777 & ~most)) return true;
  for (const less of [mode & (0o7000 | most), mode & most]) {
    try {
      fs.fchmodSync(fd, less);
      break;
    } catch {
      // Refused for its bit, or its disk keeps no modes or lets nobody change
      // one, and it is used as it is.
    }
  }
  return !fs.readdirSync(inside(at)).length;
}

// One nobody else may add, replace or remove a file in, though the umask or a
// default ACL would let them, nor read in where `mode` is 0700: a file the run
// and its programs read there is the one they wrote. It is made with that mode
// and changed only where it is open all the same. Another user's that has its
// name by then is as good as lost.
function makeOwnFolder(at, mode = 0o755) {
  makeFolderIn(at, mode);
  if (held.get(at).id && !(isOwn(at) && shut(at, mode))) held.get(at).id = null;
}

// A file written in a folder held, never over one that is there.
function writeFileIn(at, content, mode = 0o666) {
  fs.writeFileSync(wayTo(at), content, { flag: "wx", mode });
}

// A file the run, or a program it started, wrote in a folder held, read back
// whole. A link by its name, or a file with another name too, is something
// else that has the name by now, and nothing is read through it.
function readFileIn(at) {
  const { O_RDONLY, O_NOFOLLOW = 0, O_NONBLOCK = 0 } = fs.constants;
  let fd;
  try {
    fd = fs.openSync(wayTo(at), O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
    const stat = fs.fstatSync(fd);
    if (stat.isFile() && stat.nlink < 2) return fs.readFileSync(fd);
  } catch (err) {
    if (err.code !== "ELOOP") throw err;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  throw Object.assign(new Error(`something else took the place of the file ${at} meanwhile`), { lost: true });
}

// A file or a folder moved, both ways looked at. A folder held goes on being
// held where it went, by its number there, as FAT gives it a new one: its own
// number, where it is held open, whatever has that name by then.
function rename(from, to) {
  const ways = [from, to].map(wayTo);
  fs.renameSync(...ways);
  const folder = held.get(from);
  if (!folder) return;
  held.delete(from);
  held.set(to, Object.assign(folder, { id: folderId(folder.fd ?? ways[1]) }));
}

// Removes a folder held, and those of `folders` it holds, with the files in
// them one at a time: a folder removed with all in it goes on in whatever has
// its name by then. The file `last` goes last, so a run killed on the way
// leaves a folder the next run knows by it, or an empty one. Another folder
// in it is no run's and stays, and the folder with it, without that file.
// What is still used is tried again as removeFolder tries it, as long as the
// folder has its name, and so is a folder in it that a link came in the place
// of meanwhile (ENOTDIR).
function removeHeld(dir, folders, last) {
  for (let n = 1; ; n++) {
    try {
      for (const folder of [...folders, dir]) {
        if (folder !== dir && !isHeld(folder)) continue;
        for (const name of fs.readdirSync(inside(folder))) {
          const at = path.join(folder, name);
          if (at === last || isFolder(at)) continue;
          // A link at the name of a folder held goes as the link it is.
          letGo(at);
          fs.rmSync(wayTo(at), { force: true });
        }
        if (folder === dir) fs.rmSync(wayTo(last), { force: true });
        if (fs.readdirSync(inside(folder)).length) continue;
        fs.rmdirSync(wayTo(folder));
        letGo(folder);
      }
      return;
    } catch (err) {
      wayTo(dir);
      if (n >= 9 || (err.code && err.code !== "ENOTDIR" && !AGAIN.has(err.code))) throw err;
    }
    sleep(50 * n);
  }
}

module.exports = { track, trackFolder, untrackFolder, removeFolder, stopAll, kill, sleep, inside, through, holds, isFolder, hold, letGo, lostOn, lostWords, wayTo, wayIn, byNames, makeFolderIn, makeOwnFolder, writeFileIn, readFileIn, rename, removeHeld };
