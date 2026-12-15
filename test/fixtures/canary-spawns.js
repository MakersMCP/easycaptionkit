"use strict";

// Loaded with --require before the kit: each program the kit starts,
// through any of child_process's ways, as a line in the file CANARY_SPAWNS
// names, with its name, whether its arguments hold the canary the file
// CANARY_WORDS holds other than as part of an absolute path given to ffmpeg
// or ffprobe (the one place the owner's rule I3 lets a local run's own file
// names go), whether its environment holds it, and whether the file
// SPAWNED_WATCH names, a --params-once file, was still there. It sees every
// program the kit starts, where /proc read every 50 ms can miss one that
// ends sooner, as fc-match does.

const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");

const canary = fs.readFileSync(process.env.CANARY_WORDS, "utf8");
const log = process.env.CANARY_SPAWNS;
const watch = process.env.SPAWNED_WATCH || "";
for (const name of ["spawn", "spawnSync", "execFile", "execFileSync", "exec", "execSync", "fork"]) {
  const original = cp[name];
  cp[name] = function (file, ...rest) {
    const args = Array.isArray(rest[0]) ? rest[0] : [];
    const options = (Array.isArray(rest[0]) ? rest[1] : rest[0]) || {};
    const program = path.basename(String(file));
    const held = [file, ...args].map(String).filter((a) => a.includes(canary));
    const argv = held.length > 0 && !(/^ff(mpeg|probe)$/.test(program) && held.every((a) => path.isAbsolute(a)));
    const env = Object.entries(options.env || process.env).some(([k, v]) => `${k}=${v}`.includes(canary));
    fs.appendFileSync(log, `${JSON.stringify({ name, program, argv, env, watched: watch ? fs.existsSync(watch) : null })}\n`);
    return original.call(this, file, ...rest);
  };
}
