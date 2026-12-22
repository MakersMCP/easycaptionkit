"use strict";

// What a run has going at a time: the programs it started (ffmpeg,
// ffprobe, Chrome) and the temporary folders they use. A run that is
// stopped with Ctrl-C or a kill ends the programs and removes the folders,
// so no ffmpeg keeps encoding into a deleted file and no Chrome profile is
// left in the temporary folder.

const fs = require("node:fs");

const children = new Map();
const folders = new Map();

function kill(child) {
  try {
    child.kill("SIGKILL");
  } catch {
    // Already gone.
  }
}

// `stop` ends the child and what it started that would outlive it, as
// Chrome's helper processes would; by default the child alone is killed.
// It runs at once, since a run that is stopped ends right after.
function track(child, stop = () => kill(child)) {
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
// alone where rmSync gave none.
const AGAIN = new Set(["EBUSY", "EMFILE", "ENFILE", "ENOENT", "ENOTEMPTY", "EPERM"]);
function removeFolder(dir, tries = 9) {
  for (let n = 1; ; n++) {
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

module.exports = { track, trackFolder, untrackFolder, removeFolder, stopAll, kill, sleep };
