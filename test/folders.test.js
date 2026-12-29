"use strict";

// The folders a run works in: the out folder, the work folder it makes there
// and those in that one (lib/running.js). Where others may write in the folder
// one of them stands in, another folder, or a link to one, can have its name
// by the run's next step, and what is in that is no run's: nothing is written,
// moved or removed there.

const assert = require("node:assert/strict");
const programs = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

// The start of a work folder's name.
const WORK = ".easycaptionkit-work-";

// What a test does around each program the kit starts in a folder, but for
// Chrome's in the temporary folder, or tells of a file in the work folder, and
// with what each was started: the kit takes spawn and spawnSync as it is
// loaded, so they are stood in for before that.
const started = { around: (start) => start(), all: [] };
for (const name of ["spawn", "spawnSync"]) {
  const start = programs[name];
  programs[name] = (...args) => {
    const [, given, { cwd } = {}] = args;
    const told = Array.isArray(given) && given.some((arg) => arg.includes(WORK));
    if (!told && (!cwd || path.dirname(cwd) === os.tmpdir())) return start(...args);
    started.all.push({ cwd, given });
    return started.around(() => start(...args));
  };
}
const { parse } = require("../skills/easycaptionkit/scripts/easycaptionkit");
const { captionVideo, makeSubtitles, writable, guard, begin, finish, abandon, bare, recover } = require("../skills/easycaptionkit/scripts/lib/caption");
const { findChrome } = require("../skills/easycaptionkit/scripts/lib/chrome");
const { makeFolderIn, writeFileIn, removeHeld } = require("../skills/easycaptionkit/scripts/lib/running");
const { writeApng } = require("../skills/easycaptionkit/scripts/lib/apng");
const { dir: folder, write, evenWords, video, fontKit, hasFfmpeg, CLI } = require("./helpers");

const needsLinks = { skip: process.platform === "win32" && "a link to a folder takes a right of its own on Windows" };
const linux = process.platform === "linux";
const libass = hasFfmpeg && / ass /.test(programs.spawnSync("ffmpeg", ["-hide_banner", "-filters"], { encoding: "utf8" }).stdout);
const isDir = (at) => Boolean(fs.lstatSync(at, { throwIfNoEntry: false })?.isDirectory());
const put = (at, files) => {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(at, name)), { recursive: true });
    fs.writeFileSync(path.join(at, name), text);
  }
};
const filesIn = (at) => fs.readdirSync(at, { recursive: true }).filter((name) => !isDir(path.join(at, name))).sort();
// Each file in a folder with its text and the time it was written, and each
// folder in it.
const all = (at) =>
  fs
    .readdirSync(at, { recursive: true })
    .sort()
    .map((name) => {
      const stat = fs.lstatSync(path.join(at, name));
      return stat.isFile() ? `${name} ${stat.mtimeMs} ${fs.readFileSync(path.join(at, name), "utf8")}` : `${name} ${stat.isDirectory() ? "a folder" : "a link"}`;
    });
// A path a run gives node:fs by the names on it: on Linux it goes through a
// folder the run holds open, as /proc/self/fd/21/captions.srt.
const byNames = (at) => String(at).replace(/^\/proc\/self\/fd\/\d+/, (open) => fs.readlinkSync(open));
const words = write("folders-words.json", { words: evenWords("one two three") });
const run = (out, from = words) => makeSubtitles(from, { ...parse(["subtitles", from, "--out", out]), log: () => {}, program: "easycaptionkit" });
const caption = (out, ...extra) => {
  const given = parse([video({ width: 320, height: 568, seconds: 3 }), "--words", words, "--fonts", fontKit("folders-kit", { ttf: true }), "--out", out, ...extra]);
  return captionVideo(given.video, { ...given, log: () => {}, program: "easycaptionkit" });
};
// Started in a folder the run holds open, and told of no file by the path of
// one.
const inHeld = ({ cwd, given }) => /^\/proc\/self\/fd\/\d+$/.test(cwd) && !given.some((arg) => arg.includes(WORK));
const OWNER = { pid: 2 ** 30, host: os.hostname(), started: "2026-01-01T00:00:00.000Z" };
const names = ["CAPTIONS.md", "captions.ass", "captions.json", "captions.srt", "captions.vtt", "words.json"];

// Every step of each kind of run, with another folder at the name of one it
// works in from that step on: on Linux after the look at the folder that comes
// before each step, as a run goes to the folder it holds open there, and once
// more by its name, as elsewhere, where the change comes before that look. The
// other folder comes as a link to it, with a file under every name a run uses,
// so a step that writes finds one in its way, or with nothing but a letter, so
// one that adds a file shows, or as the folder itself: all of them at each
// step, both ways, for the work folder of the first kind of run, and in turns,
// step by step, for the rest. Where the run holds its folders open, the other
// one also has the name for two reads alone, as a small file is looked at and
// then opened, for all steps but two or four, or right at each step, after the
// look at it and until the next: such a run ends well.
test("a folder that comes to have the name of one a run works in, and a folder a link there leads to, keep every file as it was, whenever in the run that is: what the run says of the out folder is true, and once its own folder has its name again the next run puts all right", needsLinks, async (t) => {
  const parent = fs.mkdtempSync(path.join(folder, "taken-"));
  const reads = ["openSync", "lstatSync", "statSync", "readdirSync"];
  const steps = ["mkdirSync", "writeFileSync", "renameSync", "rmSync", "rmdirSync"];
  const own = Object.fromEntries([...reads, ...steps].map((name) => [name, fs[name]]));
  const { wait } = Atomics;
  const { PATH } = process.env;
  t.after(() => {
    Object.assign(fs, own);
    Atomics.wait = wait;
    process.env.PATH = PATH;
  });
  // What cannot be removed is tried again after a pause, which nothing here
  // needs.
  Atomics.wait = () => "timed-out";
  // What an earlier run left, of other words than the next one's.
  const earlier = path.join(parent, "earlier");
  await run(earlier, write("folders-earlier.json", { words: evenWords("four five six seven") }));
  // What a run killed outright left: as it wrote its files, as it moved the
  // earlier ones away, and once its own were in place.
  const killed = `${WORK}999999999-deadbeef`;
  const owned = (files) => (out) => put(path.join(out, killed), { "owner.json": JSON.stringify(OWNER), ...files });
  // One of 0.2.2 made its files in the work folder itself.
  const written = owned({ "new/captions.srt": "killed", "captions.vtt": "killed", "fonts/Inter.ttf": "killed" });
  const moved = (out) => {
    owned({ "new/captions.srt": "killed" })(out);
    fs.mkdirSync(path.join(out, killed, ".before"));
    for (const name of ["captions.srt", "words.json"]) fs.renameSync(path.join(out, name), path.join(out, killed, ".before", name));
  };
  const placed = owned({ ".replaced/captions.srt": "killed", ".replaced/words.json": "killed" });
  // Each run with the folders whose names are taken, from its work folder:
  // from one step on, for two reads alone, for all steps but a few, or at
  // each step.
  const runs = {
    "a run over an earlier one": { on: ["", "new", ".before", ".replaced", ".."], once: [".."], each: ["", "new", ".replaced", ".."], turns: 6 },
    "a first run": { first: true, on: [""], each: ["", ".."] },
    "a run that fails as it writes": { fails: ["writeFileSync", "new/words.json"], on: [""] },
    "a run whose last move fails": { fails: ["renameSync", "new/CAPTIONS.md"], on: ["", ".before"] },
    "a run into a folder where a file changed": { changed: true, on: ["", "../easycaptionkit-new"] },
    "a run after one killed as it wrote": { left: written, on: ["", "new", "fonts"], but: [""], away: 3 },
    "a run after one killed as it moved the earlier files away": { left: moved, on: ["", ".before"], but: [""], away: 2 },
    "a run after one killed with its files in place": { left: placed, on: ["", ".replaced"], but: [""], away: 3 },
  };
  const few = (n, step, turn) => n >= step && n < step + 2 + 2 * turn;
  const taken = { on: (n, step) => n >= step, once: few, but: (...args) => !few(...args), each: (n) => n > 0 };
  const every = Object.fromEntries(["", "new/", ".before/", ".replaced/", "fonts/"].flatMap((at) => [...names, "letter.txt", "owner.json", "fontconfig.conf", "Inter.ttf"].map((name) => [at + name, `the user's own ${at}${name}`])));
  const kinds = [{ kind: "a link", link: true, full: true }, { kind: "a link to a folder with a letter", link: true }, { kind: "a folder", full: true }, { kind: "a folder with a letter" }];
  for (const [i, one] of kinds.entries()) {
    one.other = path.join(parent, `other${i}`);
    put(one.other, one.full ? every : { "letter.txt": "mine" });
    one.was = all(one.other);
  }
  const truth = /something else took the place of the folder \S+ meanwhile, and nothing was moved or removed through it|^EEXIST: file already exists, mkdir '\S+'$|^Could not move the new files into \S+: EIO\. The (?:folder is as it was|earlier .+ could not be put back and (?:is|are) in the folder that had the name \S+: once it has it again the next run into the folder puts (?:it|them) back)$|^words\.json changed in \S+ while this run was going, so the run left the folder as it was\. Its files are in `\S+`: move them where you want them, or run again$|^EIO$/i;
  // And what a look at the way there says of the moment it is asked in (links.js holdWay()).
  const why = "(?:it is a link, and easycaptionkit writes to no folder that is one: give the folder it leads to as --out|\\S+, on its way, is a link easycaptionkit cannot follow to its end: give a folder that is not below it as --out|another folder came in its place while the run worked)";
  const asked = new RegExp(`^(?:Cannot write to \\S+: ${why}|Could not move the new files into \\S+: ${why}\\. The folder is as it was)$`);
  // The out folder without the work folders of runs.
  const outIn = (at) => (fs.existsSync(at) ? all(at).filter((line) => !line.startsWith(WORK)) : []);
  // But for the folders of the way to it, which links.js opens without waiting
  // and keeps open to the end of the process.
  const kept = (fd) => {
    try {
      return Boolean(parseInt(/^flags:\s*(\d+)/m.exec(fs.readFileSync(`/proc/self/fdinfo/${fd}`, "utf8"))[1], 8) & fs.constants.O_NONBLOCK);
    } catch {
      return true;
    }
  };
  const openNow = () => (linux ? fs.readdirSync("/proc/self/fd").filter((fd) => !kept(fd)).length : 0);
  const before = openNow();
  let n = 0;
  const trials = Object.entries(runs).flatMap(([what, kind]) =>
    Object.keys(taken).flatMap((when) => (when === "on" || linux ? kind[when] || [] : []).flatMap((inner) => Array.from({ length: { once: 1, but: 2, each: 2 }[when] || (inner && inner !== ".replaced" ? 1 : kind.turns || 2) }, (_, turn) => ({ what, kind, when, inner, turn })))),
  );
  for (const { what, kind: sort, when, inner, turn } of trials) {
    // What a killed run left can also have changed before the run.
    for (let step = sort.left && when === "on" ? 0 : 1; ; step++) {
      const open = linux && (when !== "on" || (step + turn) % 2 === 0);
      // A link there is no work folder of a run's from the first look on, so
      // for all steps but a few it is a folder. A folder in what a killed run
      // left is known by its name alone, so there it is a link.
      const { kind, link, full, other, was } = kinds[{ once: 0, but: sort.away, each: turn }[when] ?? (step + turn) % (sort.left && inner ? 2 : 3)];
      const at = path.join(parent, String(++n));
      const [out, aside] = ["out", "aside"].map((name) => path.join(at, name));
      if (!sort.first) fs.cpSync(earlier, out, { recursive: true, preserveTimestamps: true });
      else fs.mkdirSync(at);
      const as = outIn(out);
      if (sort.left) sort.left(out);
      let work = sort.left ? path.join(out, killed) : "";
      let done = 0;
      let theirs = false;
      const place = () => path.join(inner.startsWith("..") ? path.join(out, "work") : work, inner);
      // For the reads of the out folder, from when the run holds it to begin,
      // the second time after a look at what earlier runs left there; links.js
      // opens it with a flag more.
      let begun = Boolean(sort.left);
      let holds = 0;
      // The other folder comes to the name, or the run's own has it again.
      const change = (to) => {
        if (to === theirs) return;
        theirs = to;
        const it = place();
        if (to && fs.existsSync(it)) own.renameSync(it, aside);
        if (link && to) fs.symlinkSync(other, it);
        else if (link) fs.existsSync(it) && fs.unlinkSync(it);
        else own.renameSync(...(to ? [other, it] : [it, other]));
        if (!to && fs.existsSync(aside)) own.renameSync(aside, it);
      };
      const come = (args) => {
        const places = [work, place(), aside].filter(Boolean);
        // A name not there yet, or a folder that is held by this very step.
        if (when === "each" && (!fs.existsSync(place()) || (args[1] & fs.constants.O_DIRECTORY && byNames(args[0]) === place()))) return;
        if (!begun || !args.slice(0, 2).some((arg) => places.some((from) => byNames(arg).startsWith(from))) || !isDir(path.dirname(place()))) return;
        done++;
        change(taken[when](done, step, turn));
      };
      for (const name of { on: steps, once: reads, but: [...reads, ...steps], each: [...steps, "openSync", "readdirSync"] }[when]) {
        fs[name] = (...args) => {
          // A look at a folder by its number is no step.
          const look = name === "lstatSync" && args[1]?.bigint && !("throwIfNoEntry" in args[1]);
          const after = !open && !(work && full && ["mkdirSync", "writeFileSync"].includes(name));
          begun ||= when === "once" && args[0] === out && args[1] === fs.constants.O_DIRECTORY && ++holds === 2;
          if (!look && !after) come(args);
          const [failing, file] = sort.fails || [];
          if (name === failing && byNames(args[0]) === path.join(work, file)) throw Object.assign(new Error("EIO"), { code: "EIO" });
          try {
            return own[name](...args);
          } finally {
            if (!work && name === "mkdirSync" && path.basename(args[0]).startsWith(WORK)) {
              work = byNames(args[0]);
              if (sort.changed) own.writeFileSync(path.join(out, "words.json"), "fixed by hand");
            }
            begun ||= Boolean(work);
            if (after) come(args);
            // The step alone, up to the look that comes next.
            else if (when !== "on") change(when === "but");
          }
        };
      }
      // By its name, as where no descriptor is left or there is no /proc.
      if (!open && step % 4 < 2) {
        fs.openSync = (file, flags, ...rest) => {
          if (flags & fs.constants.O_DIRECTORY) throw Object.assign(new Error("EMFILE"), { code: "EMFILE" });
          return own.openSync(file, flags, ...rest);
        };
      } else if (!open) {
        fs.lstatSync = (file, ...rest) => {
          if (String(file).startsWith("/proc/")) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
          return own.lstatSync(file, ...rest);
        };
      }
      // The first round asks fontconfig for the captions' font, and the rest,
      // which is faster, goes without.
      process.env.PATH = when === "each" || (sort.turns && when === "on" && !inner && !turn) ? PATH : "";
      if (taken[when](0, step, turn)) change(true);
      started.all = [];
      const said = await run(out).then(() => "", (err) => err.message);
      Object.assign(fs, own);
      if (done < step) {
        change(false);
        assert.ok(step > 3, `${what}: only ${step - 1} steps`);
        break;
      }
      const it = place();
      const told = `${what}, ${open ? "held open" : "by its name"}, ${kind} at the name of ${inner || "the work folder"} ${{ on: "from", once: "for two from", but: `but for ${2 + 2 * turn} from`, each: "at each step, not only" }[when]} step ${step}: ${said || "it ended well"}`;
      if (theirs) assert.deepEqual(all(link ? other : it), was, told);
      // The folder has its name again, where there still is a place for it.
      if (isDir(path.dirname(it))) change(false);
      assert.deepEqual(all(theirs && !link ? it : other), was, told);
      if (said && !asked.test(said)) assert.match(said, truth, told);
      if (when === "each") assert.equal(said, "", told);
      if (when === "each") assert.deepEqual(started.all.filter((one) => !inHeld(one)), [], told);
      // Its files go, though a folder goes by its own name and so stays here.
      if (when === "each" && !["new", ".replaced"].includes(inner)) assert.deepEqual(filesIn(out), names, told);
      assert.doesNotMatch(said, /\/proc\//, told);
      if (!said) assert.match(fs.readFileSync(path.join(out, "captions.srt"), "utf8"), /one two three/, told);
      // The process of the run is gone, and the next run puts the earlier
      // files back. Where new ones have their names, as the run ended well or
      // said that the folder holds them, it asks the user to.
      if (fs.existsSync(path.join(work, "owner.json"))) fs.writeFileSync(path.join(work, "owner.json"), JSON.stringify(OWNER));
      try {
        recover(out, out);
      } catch (err) {
        assert.notEqual(inner, ".replaced", told);
        assert.match(err.message, /holds the earlier .+ that a run could not put back, and \S+ has (?:a file by that name|files by those names) again\. /, told);
        assert.match(said, /^$|\. The new .+ (?:is|are) still in the folder that had the name \S+, and the earlier .+ in \S+ there(?:\. Something else took the place of the folder \S+ meanwhile, and nothing was moved or removed through it)?$/, told);
        for (const name of fs.readdirSync(path.join(work, ".before"))) fs.renameSync(path.join(work, ".before", name), path.join(out, name));
        fs.rmSync(work, { recursive: true });
      }
      if (sort.changed) assert.equal(fs.readFileSync(path.join(out, "words.json"), "utf8"), "fixed by hand", told);
      else if (said && step) assert.deepEqual(outIn(out), as, told);
      if (!sort.changed && (said || fs.readdirSync(out).length > names.length)) {
        await run(out);
        // A folder stays only where it is no run's.
        assert.deepEqual(fs.readdirSync(out).filter((name) => inner && !link ? !name.startsWith(WORK) : true).sort(), names, told);
      }
      fs.rmSync(at, { recursive: true, force: true });
      if (when === "each") break;
    }
  }
  assert.equal(openNow(), before, "a run leaves no folder open");
});

// Every step of a run, with the folder it was started in, or one between that
// and the out folder, moved away once the step before it is done. Another
// project, or a link to one, has its name then, with what the run found in its
// own; a link to where the folder went leads to the very one the run holds, and
// the run goes on.
test("a run whose start folder, or one on the way to its --out, is moved away while it works, with another project at its name or behind a link there, makes, moves and removes nothing in that one from its next step on, and says so; with a link to where the folder went it goes on in it", needsLinks, async (t) => {
  const steps = ["mkdirSync", "writeFileSync", "renameSync", "rmSync", "rmdirSync"];
  const own = Object.fromEntries(["accessSync", ...steps].map((name) => [name, fs[name]]));
  const here = process.cwd();
  const { PATH } = process.env;
  t.after(() => {
    Object.assign(fs, own);
    process.chdir(here);
    process.env.PATH = PATH;
  });
  process.env.PATH = "";
  const parent = fs.mkdtempSync(path.join(folder, "start-"));
  const earlier = path.join(parent, "earlier");
  await run(earlier, write("folders-start.json", { words: evenWords("four five six seven") }));
  const over = (out) => fs.cpSync(earlier, out, { recursive: true, preserveTimestamps: true });
  const killed = (files) => (out) => {
    over(out);
    put(path.join(out, `${WORK}999999999-deadbeef`), { "owner.json": JSON.stringify(OWNER), ...files });
  };
  const moving = (out) => {
    killed({ ".before/of-no-run": "" })(out);
    fs.renameSync(path.join(out, "captions.srt"), path.join(out, `${WORK}999999999-deadbeef`, ".before", "captions.srt"));
  };
  const [other, above, away, link] = ["another project", "another project below the start folder", "a link to another project", "a link to where it went"];
  const kinds = {
    "over an earlier one": { lay: over, by: [other, above, away, link] },
    "after one killed as it wrote": { lay: killed({ "captions.srt": "killed" }), by: [other] },
    "after one killed as it moved the earlier files away": { lay: moving, by: [other, above] },
    "after one killed as it began": { lay: (out) => over(out) || fs.mkdirSync(path.join(out, `${WORK}999999999-deadbeef`)), by: [other] },
    "as the first, where the other has an empty folder": { lay: fs.mkdirSync, first: true, by: [other, link] },
    "as the first": { first: true, by: [other, above, away] },
  };
  for (const [kind, { lay, first, by }] of Object.entries(kinds)) {
    for (const name of by) {
      let refused = 0;
      for (let step = 0; ; step++) {
        const at = fs.mkdtempSync(path.join(parent, "at-"));
        const [project, moved, theirs] = ["project", "moved", "theirs"].map((each) => path.join(at, each));
        const out = path.join(project, "out");
        for (const each of [project, theirs]) fs.mkdirSync(each);
        if (lay && !first) lay(out);
        if (lay) lay(path.join(theirs, "out"));
        const was = all(theirs);
        let done = -1;
        const next = () => {
          if (++done !== step) return;
          own.renameSync(project, moved);
          if (name === other || name === above) own.renameSync(theirs, project);
          else fs.symlinkSync(name === link ? moved : theirs, project);
        };
        // The last look of the run as it takes its --out, then each step.
        fs.accessSync = (...args) => {
          own.accessSync(...args);
          if (done < 0) next();
        };
        for (const each of steps) {
          fs[each] = (...args) => {
            const made = own[each](...args);
            if (done >= 0) next();
            return made;
          };
        }
        process.chdir(name === above ? at : project);
        const said = await run(out).then(() => "", (err) => err.message);
        process.chdir(here);
        Object.assign(fs, own);
        if (done < step) break;
        const told = `a run ${kind}, ${name} at the name after step ${step}: ${said || "it ended well"}`;
        assert.deepEqual(all(fs.existsSync(theirs) ? theirs : project), was, told);
        if (said) assert.match(said, /^(?:Cannot write to|Could not move the new files into) \S+: (?:the folder easycaptionkit runs in was moved or removed, or another came in its place, while the run worked|another folder came in (?:its place|the place of \S+) while the run worked|something else took the place of the folder \S+ meanwhile, and nothing was moved or removed through it|the folder \S+ is not there any more)(?:$|\. )/, told);
        // It ends well only with its files in its own folder.
        else assert.deepEqual([...names, ...fs.readdirSync(path.join(moved, "out")).filter((each) => each.startsWith(WORK))].sort(), fs.readdirSync(path.join(moved, "out")).sort(), told);
        if (said) refused++;
        fs.rmSync(at, { recursive: true, force: true });
      }
      assert.ok(name === link ? !refused : refused > 10, `a run ${kind}, ${name}: ${refused} refused`);
    }
  }
});

test("a run whose words file is in the folder its --out goes to holds that folder from its first look at the words: another that has its name by the time the --out is looked at gets no captions", needsLinks, async (t) => {
  const { statSync } = fs;
  t.after(() => Object.assign(fs, { statSync }));
  const at = fs.mkdtempSync(path.join(folder, "home-"));
  const [project, moved, other] = ["project", "moved", "other"].map((name) => path.join(at, name));
  for (const each of [project, other]) put(each, { "words.json": fs.readFileSync(words, "utf8") });
  fs.statSync = (file, ...rest) => {
    const stat = statSync(file, ...rest);
    if (file !== project || fs.existsSync(moved)) return stat;
    fs.renameSync(project, moved);
    fs.renameSync(other, project);
    return stat;
  };
  const out = path.join(project, "out");
  await assert.rejects(run(out, path.join(project, "words.json")), { message: `Cannot write to ${out}: the folder ${path.join(project, "words.json")} is in was moved or removed, or another came in its place, while the run worked` });
  assert.deepEqual([filesIn(project), filesIn(moved)], [["words.json"], ["words.json"]]);
  const say = (...name) => fs.readFileSync(path.join(__dirname, "..", ...name), "utf8");
  assert.ok(say("README.md").includes("where one was moved away meanwhile and another, or a link to one, has its name, the run writes nothing there"));
  assert.ok(say("skills", "easycaptionkit", "SKILL.md").includes('Where it says that a folder "was moved or removed" or that another "came in its place", "while the run worked"'));
});

test("the way to the out folder is asked about right before each step of a run that makes, moves or removes something there, but for the removal of the run's own work folder", async (t) => {
  const steps = ["mkdirSync", "writeFileSync", "renameSync", "rmSync", "rmdirSync"];
  const own = Object.fromEntries(steps.map((name) => [name, fs[name]]));
  t.after(() => Object.assign(fs, own));
  const at = path.join(folder, "asked");
  const out = path.join(at, "deep", "out");
  fs.mkdirSync(at);
  let asked = false;
  const way = { wrong: () => ((asked = true), null) };
  // What the kit does in the out folder or around it as `step` goes, and whether the way was asked about since the step before.
  let mine = "";
  const taken = [];
  const during = (step) => {
    for (const name of steps) {
      fs[name] = (...args) => {
        const files = args.slice(0, name === "renameSync" ? 2 : 1).map(byNames);
        if (name === "mkdirSync" && path.basename(files[0]).startsWith(WORK)) mine = files[0];
        if (files.some((file) => file === out || path.dirname(file) === out || out.startsWith(file + path.sep)) && !(name === "rmdirSync" && files[0] === mine)) {
          taken.push(`${name}${asked ? "" : ", not asked"}`);
          asked = false;
        }
        return own[name](...args);
      };
    }
    try {
      return step();
    } finally {
      Object.assign(fs, own);
    }
  };
  during(() => abandon(begin(out, way)));
  assert.deepEqual([fs.readdirSync(at), taken.splice(0)], [[], ["mkdirSync", "mkdirSync", "rmdirSync", "rmdirSync"]]);
  // Over an earlier run, one killed as it moved the files of that away, and one killed as it began.
  await run(out);
  const work = path.join(out, `${WORK}999999999-deadbeef`);
  put(work, { "owner.json": JSON.stringify(OWNER), "captions.srt": "killed", ".before/of-no-run": "" });
  for (const name of names.slice(0, 2)) fs.renameSync(path.join(out, name), path.join(work, ".before", name));
  fs.mkdirSync(path.join(out, `${WORK}999999999-cafecafe`));
  const files = Object.fromEntries(names.map((name) => [name, "new"]));
  const over = during(() => begin(out, way));
  put(over.work, files);
  const view = guard(out, { words }, { subtitles: true, options: {} });
  during(() => finish(over, names, { stale: false, view }));
  assert.deepEqual(taken.splice(0), ["mkdirSync", "rmdirSync", "renameSync", "renameSync", "rmdirSync", "mkdirSync", ...names.flatMap(() => ["renameSync", "renameSync"])]);
  assert.deepEqual(fs.readdirSync(out).sort(), names);
  // One into whose folder files came meanwhile puts its own in a folder of their own.
  const late = during(() => begin(out, way));
  put(late.work, files);
  assert.throws(() => during(() => finish(late, names, { stale: false, view })), /changed in \S+ while this run was going, so the run left the folder as it was\. Its files are in `\S+easycaptionkit-new`/);
  during(() => abandon(late));
  assert.deepEqual(taken, ["mkdirSync", "mkdirSync", "mkdirSync"]);
});

// On Windows Node.js gives the first folder mkdir made with \\?\ in front.
test("a run that fails takes away the folders it made and leaves the user's own empty one above them, also where mkdir gives the first it made with \\\\?\\ in front", (t) => {
  const { mkdirSync } = fs;
  t.after(() => Object.assign(fs, { mkdirSync }));
  const own = path.join(folder, "their-own", "empty");
  fs.mkdirSync(own, { recursive: true });
  fs.mkdirSync = (...asked) => mkdirSync(...asked)?.replace(/^(?!\\\\\?\\)/, "\\\\?\\");
  abandon(begin(path.join(own, "deep", "out")));
  assert.deepEqual(all(path.join(folder, "their-own")), ["empty a folder"]);
  // On a share too, whose \\ mkdir gives as \\?\UNC\.
  for (const [given, told] of [["\\\\?\\UNC\\files\\work\\out", "\\\\files\\work\\out"], ["\\\\?\\C:\\work\\out", "C:\\work\\out"], ["/work/out", "/work/out"]]) assert.equal(bare(given), told);
});

test("a folder above the out folder that another run made for its own, and took away again as it failed, is made anew by a run that had looked at it, and taken away again where that one fails too", () => {
  const at = fs.mkdtempSync(path.join(folder, "beside-"));
  const [out, other] = ["one", "two"].map((name) => path.join(at, "shared", name));
  for (const ends of [abandon, (one) => finish(one, ["captions.srt"], { stale: false })]) {
    const theirs = begin(other);
    const way = writable(out);
    abandon(theirs);
    assert.deepEqual(fs.readdirSync(at), []);
    const mine = begin(out, way);
    put(mine.work, { "captions.srt": "mine" });
    ends(mine);
    assert.deepEqual(filesIn(at), ends === abandon ? [] : [path.join("shared", "one", "captions.srt")]);
    assert.equal(fs.existsSync(path.join(at, "shared")), ends !== abandon);
  }
  // One the run made itself is not made again.
  const way = writable(path.join(at, "new", "one"));
  const mine = begin(path.join(at, "new", "one"), way);
  fs.renameSync(path.join(at, "new"), path.join(at, "moved"));
  assert.throws(() => finish(mine, [], { stale: false }), /something else took the place|is not there any more|was moved or removed/);
  abandon(mine);
  assert.deepEqual(fs.readdirSync(at).sort(), ["moved", "shared"]);
});

test("on a disk that gives a file another number once the system has let it go from its memory, as FAT does, a run goes on with the files it was given and replaces those of an earlier run, and one written over meanwhile stops it all the same", async (t) => {
  const own = Object.fromEntries(["statSync", "lstatSync", "fstatSync", "mkdirSync"].map((name) => [name, fs[name]]));
  t.after(() => Object.assign(fs, own));
  let [gone, step] = [0n, 1000003n];
  let meanwhile = () => {};
  for (const name of ["statSync", "lstatSync", "fstatSync"]) {
    fs[name] = (...asked) => {
      const stat = own[name](...asked);
      if (stat && stat.isFile()) stat.ino += typeof stat.ino === "bigint" ? gone : Number(gone);
      return stat;
    };
  }
  // Each file has another number from the moment the run makes a folder on.
  fs.mkdirSync = (...asked) => {
    gone += step;
    meanwhile();
    return own.mkdirSync(...asked);
  };
  const out = path.join(folder, "numbers");
  await run(out);
  const next = write("folders-numbers.json", { words: evenWords("four five six") });
  await run(out, next);
  assert.deepEqual(filesIn(out), names);
  assert.match(fs.readFileSync(path.join(out, "captions.srt"), "utf8"), /four five six/i);
  // The same size and the same time, and another content, with another number or the same one.
  const srt = path.join(out, "captions.srt");
  const made = fs.readFileSync(srt, "utf8");
  const other = made.replace("five", "FIVE");
  assert.notEqual(other, made);
  const save = (text) => {
    fs.writeFileSync(srt, text);
    fs.utimesSync(srt, 1700000000, 1700000000);
  };
  for (const moves of [1000003n, 0n]) {
    step = moves;
    save(made);
    meanwhile = () => save(other);
    await assert.rejects(run(out, next), /^Error: captions\.srt changed in \S+ while this run was going/);
    assert.equal(fs.readFileSync(srt, "utf8"), other);
  }
});

// The same for a run with a video, once for each way it draws the captions:
// the pictures, the page Chrome opens, the font files and what ffmpeg writes
// all go to the run's own work folder, though a link has its name right at
// each step and as each program starts.
for (const [how, extra, skip] of [
  ["ffmpeg's libass", ["--libass"], (!hasFfmpeg && "needs ffmpeg") || (!libass && "needs libass")],
  ["Chrome", [], (!hasFfmpeg && "needs ffmpeg") || (!findChrome() && "needs Chrome")],
]) {
  test(`a run with a video whose captions ${how} draws writes and reads every file in its own work folder, though a link to another folder has its name right at each step`, { skip: needsLinks.skip || (!linux && "goes by the name but on Linux") || skip }, async (t) => {
    const steps = ["mkdirSync", "writeFileSync", "openSync", "linkSync", "copyFileSync", "renameSync", "rmSync", "rmdirSync"];
    const own = Object.fromEntries(steps.map((name) => [name, fs[name]]));
    const { around } = started;
    t.after(() => {
      Object.assign(fs, own);
      Object.assign(started, { around });
    });
    const parent = fs.mkdtempSync(path.join(folder, "video-"));
    const [out, aside, other] = ["out", "aside", "other"].map((name) => path.join(parent, name));
    // Names the run gives files it writes over or removes: with any other it
    // would add one.
    put(other, Object.fromEntries([...names, "captioned.mp4", "fontconfig.conf", "matrix.ass", "fonts.ass", "states.apng", "letter.txt"].map((name) => [name, "mine"])));
    const was = all(other);
    const made = new Set();
    let work = "";
    let taken = false;
    const at = (step, args) => {
      // Before it is made and once it is gone, for the step that holds it, and
      // for a read.
      if (!work || taken || !fs.existsSync(work) || byNames(args[0]) === work || args[1] === "r") return step();
      for (const arg of args.slice(0, 2)) if (byNames(arg).startsWith(work + path.sep)) made.add(path.relative(work, byNames(arg)));
      taken = true;
      own.renameSync(work, aside);
      fs.symlinkSync(other, work);
      try {
        return step();
      } finally {
        fs.unlinkSync(work);
        own.renameSync(aside, work);
        taken = false;
      }
    };
    started.around = (start) => at(start, []);
    started.all = [];
    for (const name of steps) {
      fs[name] = (...args) => {
        try {
          return at(() => own[name](...args), args);
        } finally {
          if (name === "mkdirSync" && path.basename(args[0]).startsWith(WORK)) work = byNames(args[0]);
        }
      };
    }
    await caption(out, ...extra);
    Object.assign(fs, own);
    assert.deepEqual(all(other), was);
    assert.ok(made.size > 12, [...made].join(", "));
    assert.ok(started.all.length > 2);
    assert.deepEqual(started.all.filter((one) => !inHeld(one)), []);
    assert.deepEqual(fs.readdirSync(out).filter((name) => name.startsWith(".")), []);
    assert.ok(fs.statSync(path.join(out, "captioned.mp4")).size > 1000);
  });
}

// Anyone who may write in the out folder can give a folder of the user's a
// work folder's name. A run's own has the owner.json it wrote there first, or
// nothing yet.
test("a folder by a work folder's name without a run's owner.json stays as it was, with all in it, and an empty one goes", async () => {
  const out = path.join(folder, "no-owner");
  const theirs = path.join(out, `${WORK}4242-0123abcd`);
  put(theirs, { "letter.txt": "mine", ".before/captions.srt": "mine", "fonts/Inter.ttf": "mine" });
  fs.chmodSync(theirs, 0o700);
  fs.utimesSync(theirs, 1, 1);
  const was = all(theirs);
  fs.mkdirSync(path.join(out, `${WORK}4242-89abcdef`));
  await run(out);
  assert.deepEqual(all(theirs), was);
  assert.deepEqual(fs.readdirSync(out).sort(), [path.basename(theirs), ...names].sort());
});

// It goes file by file, its owner.json last.
test("a removal cut short at any step leaves a work folder the next run clears, but for a folder in it that no run made", async (t) => {
  const { rmSync, rmdirSync } = fs;
  t.after(() => Object.assign(fs, { rmSync, rmdirSync }));
  const out = path.join(folder, "cut-short");
  await run(out);
  const work = path.join(out, `${WORK}999999999-deadbeef`);
  const killed = { "owner.json": JSON.stringify(OWNER), ...Object.fromEntries([...names, "captions.srt", "fonts/Inter.ttf"].map((name, i) => [i < names.length ? `new/${name}` : name, "killed"])) };
  // A killed run's folder first, then the run's own.
  let cut = 1;
  for (let done = 1; done >= cut - 1; cut++) {
    done = 0;
    put(work, killed);
    for (const [name, remove] of Object.entries({ rmSync, rmdirSync })) {
      fs[name] = (...args) => {
        if (byNames(args[0]).includes(WORK) && ++done >= cut) throw Object.assign(new Error("EIO"), { code: "EIO" });
        return remove(...args);
      };
    }
    await run(out).catch(() => {});
    Object.assign(fs, { rmSync, rmdirSync });
    for (const name of fs.readdirSync(out).filter((name) => name.startsWith(WORK))) {
      const left = fs.readdirSync(path.join(out, name));
      assert.ok(!left.length || left.includes("owner.json"), `cut at ${cut}: ${left.join(", ")}`);
      if (left.length) fs.writeFileSync(path.join(out, name, "owner.json"), JSON.stringify(OWNER));
    }
    await run(out);
    assert.deepEqual(fs.readdirSync(out).sort(), names, `cut at ${cut}`);
  }
  assert.ok(cut > 15, `only ${cut} cuts`);
  const theirs = { "fonts/letters/letter.txt": "mine", "letters/letter.txt": "mine" };
  put(work, { ...killed, ...theirs });
  for (let runs = 0; runs < 2; runs++) {
    await run(out);
    assert.deepEqual(filesIn(work), Object.keys(theirs).map((name) => path.normalize(name)));
  }
});

test("whether the out folder has a file by a name is looked at in the folder held, so an empty one that has its name right then has no earlier file replaced", { skip: !linux && "goes by the name but on Linux" }, async (t) => {
  const { lstatSync, renameSync } = fs;
  const back = () => Object.assign(fs, { lstatSync, renameSync });
  t.after(back);
  const [out, aside] = ["out", "aside"].map((name) => path.join(folder, "looked-at", name));
  await run(out);
  const was = all(out);
  const lookEmpty = (at, ...rest) => {
    if (path.dirname(byNames(at)) !== out || !names.includes(path.basename(at))) return lstatSync(at, ...rest);
    renameSync(out, aside);
    fs.mkdirSync(out);
    try {
      return lstatSync(at, ...rest);
    } finally {
      fs.rmdirSync(out);
      renameSync(aside, out);
    }
  };
  const first = begin(out);
  put(first.work, Object.fromEntries(names.map((name) => [name, "new"])));
  fs.lstatSync = lookEmpty;
  fs.renameSync = (from, to) => {
    if (byNames(from) === path.join(first.work, names.at(-1))) throw Object.assign(new Error("EIO"), { code: "EIO" });
    return renameSync(from, to);
  };
  assert.throws(() => finish(first, names), /: EIO\. The folder is as it was$/);
  back();
  abandon(first);
  assert.deepEqual(all(out), was);
  // The same as an earlier file is put back that a killed run had moved away.
  const work = path.join(out, `${WORK}999999999-deadbeef`);
  put(work, { "owner.json": JSON.stringify(OWNER), ".before/captions.srt": "earlier" });
  fs.lstatSync = lookEmpty;
  assert.throws(() => recover(out, out), /holds the earlier captions\.srt that a run could not put back, and \S+ has a file by that name again\. /);
  back();
  assert.equal(fs.readFileSync(path.join(work, ".before", "captions.srt"), "utf8"), "earlier");
  fs.rmSync(work, { recursive: true });
  assert.deepEqual(all(out), was);
});

test("a link that came to the name of a folder held goes as the link it is with the folder it is in, and what it leads to stays", needsLinks, () => {
  const [at, other] = ["held", "other"].map((name) => path.join(folder, "links-go", name));
  put(other, { "letter.txt": "mine" });
  const [inner, last] = ["in", "last"].map((name) => path.join(at, name));
  makeFolderIn(at);
  makeFolderIn(inner);
  writeFileIn(last, "");
  fs.rmdirSync(inner);
  fs.symlinkSync(other, inner);
  removeHeld(at, [inner], last);
  assert.equal(fs.existsSync(at), false);
  assert.equal(fs.readFileSync(path.join(other, "letter.txt"), "utf8"), "mine");
});

test("a file a run writes in its work folder never takes the place of one that is there, nor goes through a link there to another file", needsLinks, async (t) => {
  const { writeFileSync, linkSync } = fs;
  const back = () => Object.assign(fs, { writeFileSync, linkSync });
  t.after(back);
  const letter = write("folders-letter.txt", "mine");
  const out = path.join(folder, "over");
  await run(out);
  const was = all(out);
  for (const name of ["owner.json", ...names]) {
    fs.writeFileSync = (at, ...rest) => {
      if (path.basename(at) === name) fs.symlinkSync(letter, at);
      return writeFileSync(at, ...rest);
    };
    await assert.rejects(run(out), { code: "EEXIST" }, name);
    back();
    assert.equal(fs.readFileSync(letter, "utf8"), "mine", name);
    assert.deepEqual(all(out), was, name);
  }
  const dot = path.join(folder, "dot.png");
  fs.writeFileSync(dot, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
  assert.throws(() => writeApng(letter, [{ png: dot, ms: 40 }]), { code: "EEXIST" });
  // A font file is linked there, or copied.
  if (libass) {
    fs.linkSync = (from, to) => {
      fs.symlinkSync(letter, to);
      return linkSync(from, to);
    };
    await assert.rejects(caption(out, "--libass"), { code: "EEXIST" });
    back();
    assert.deepEqual(all(out), was);
  }
  assert.equal(fs.readFileSync(letter, "utf8"), "mine");
});

test("a picture read back from the work folder is the one the run wrote: a link that has its name by then, or a file with another name too, is not read, and the run says so", needsLinks, () => {
  const at = path.join(folder, "read-back");
  fs.mkdirSync(at);
  const dot = path.join(folder, "read-back.png");
  fs.writeFileSync(dot, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
  const [own, link, name] = ["own.png", "link.png", "name.png"].map((file) => path.join(at, file));
  fs.copyFileSync(dot, own);
  fs.symlinkSync(dot, link);
  fs.linkSync(dot, name);
  assert.equal(writeApng(path.join(at, "own.apng"), [{ png: own, ms: 40 }]), 1);
  for (const png of [link, name]) assert.throws(() => writeApng(path.join(at, "other.apng"), [{ png, ms: 40 }]), { message: `something else took the place of the file ${png} meanwhile` });
});

test("others may add, replace or remove nothing in the work folder of a run or in the one there for the earlier files, whatever the umask lets them, nor write in the file that says which process runs, and reach nothing the run makes, nor the user's own fonts, until its files are in place", { skip: process.platform === "win32" && "no such modes on Windows" }, async (t) => {
  const { mkdirSync, writeFileSync } = fs;
  const umask = process.umask(0);
  t.after(() => {
    Object.assign(fs, { mkdirSync, writeFileSync });
    process.umask(umask);
  });
  const out = path.join(folder, "modes");
  const modes = {};
  const files = {};
  const modeOf = (at) => (fs.statSync(at).mode & 0o777).toString(8);
  fs.mkdirSync = (at, ...rest) => {
    const made = mkdirSync(at, ...rest);
    modes[path.basename(at).replace(/^(\.easycaptionkit-work)-.*/, "$1")] = modeOf(at);
    return made;
  };
  fs.writeFileSync = (at, ...rest) => {
    writeFileSync(at, ...rest);
    files[path.basename(at)] = modeOf(at);
  };
  for (let runs = 0; runs < 2; runs++) await run(out);
  assert.deepEqual(modes, { modes: "777", ".easycaptionkit-work": "755", new: "700", ".before": "755" });
  const readme = fs.readFileSync(path.join(__dirname, "..", "README.md"), "utf8");
  assert.ok(readme.includes("the hidden folder it works in until then is made with mode 755, so others who may write in the out folder can add, replace or remove no file in it, and what the run makes is in a folder of mode 700 inside, which nobody else may open. Once in place, the files have the access your umask, or an access list of the out folder, gives them."));
  // The files of the out folder have the access the umask gives there too.
  const { "fontconfig.conf": asked = "600", ...rest } = files;
  assert.equal(asked, "600");
  assert.deepEqual(rest, { "owner.json": "644", ...Object.fromEntries(names.map((name) => [name, "666"])) });
  if (linux && !programs.spawnSync("fc-match", ["--version"]).error) assert.ok("fontconfig.conf" in files);
  if (!libass) return;
  await caption(out, "--libass");
  assert.equal(modes.fonts, "700");
});

test("another user's folder that has the name of the work folder by the time the run holds it is not taken for the one it made, though it is empty and open to all, and one on a disk that gives all that is made there to one number is", { skip: !process.getuid && "no such users on Windows" }, async (t) => {
  const { getuid } = process;
  const { mkdirSync, fstatSync, lstatSync } = fs;
  const out = path.join(folder, "whose");
  const away = path.join(folder, "whose-away");
  t.after(() => {
    process.getuid = getuid;
    Object.assign(fs, { mkdirSync, fstatSync, lstatSync });
  });
  process.getuid = () => getuid() + 1;
  await run(out);
  assert.deepEqual(fs.readdirSync(out).sort(), names);
  process.getuid = getuid;
  const was = all(out);
  // Theirs, whose number is another than that of what this user makes in it.
  let theirs = null;
  const of = (stat) => {
    if (stat && Number(stat.ino) === theirs) stat.uid += typeof stat.uid === "bigint" ? 1n : 1;
    return stat;
  };
  fs.fstatSync = (...args) => of(fstatSync(...args));
  fs.lstatSync = (...args) => of(lstatSync(...args));
  let work = "";
  fs.mkdirSync = (at, ...rest) => {
    const made = mkdirSync(at, ...rest);
    if (work || !path.basename(at).startsWith(WORK)) return made;
    work = path.basename(at);
    fs.renameSync(at, away);
    mkdirSync(at);
    fs.chmodSync(at, 0o777);
    theirs = lstatSync(at).ino;
    return made;
  };
  await assert.rejects(run(out), { message: /something else took the place of the folder \S+ meanwhile, and nothing was moved or removed through it/ });
  assert.deepEqual(fs.readdirSync(path.join(out, work)), []);
  fs.rmdirSync(path.join(out, work));
  assert.deepEqual(all(out), was);
});

test("a folder of the user's own that a team may write in, moved to the name of the work folder before the run holds it, keeps its files and its access where it has any, and is shut to the others before the run works in it where it is empty", { skip: process.platform === "win32" && "no such modes on Windows" }, (t) => {
  const { mkdirSync } = fs;
  t.after(() => Object.assign(fs, { mkdirSync }));
  const out = path.join(folder, "whose-own");
  const mode = (at) => (fs.statSync(at).mode & 0o777).toString(8);
  // Moves the folder made aside and one of the user's own to its name.
  const swapped = (files) => {
    const own = path.join(folder, `whose-own-${Object.keys(files).length}`);
    mkdirSync(own);
    put(own, files);
    fs.chmodSync(own, 0o775);
    fs.mkdirSync = (at, ...rest) => {
      const made = mkdirSync(at, ...rest);
      if (!path.basename(at).startsWith(WORK)) return made;
      fs.mkdirSync = mkdirSync;
      fs.renameSync(at, `${own}-aside`);
      fs.renameSync(own, at);
      return made;
    };
  };
  swapped({ "letter.txt": "mine" });
  assert.throws(() => begin(out), /something else took the place of the folder \S+ meanwhile, and nothing was moved or removed through it/);
  const [name, ...others] = fs.readdirSync(out);
  assert.deepEqual([others, mode(path.join(out, name)), filesIn(path.join(out, name))], [[], "775", ["letter.txt"]]);
  fs.rmSync(path.join(out, name), { recursive: true });
  swapped({});
  const run = begin(out);
  assert.deepEqual([mode(run.hidden), fs.readdirSync(run.hidden).sort()], ["755", ["new", "owner.json"]]);
  assert.equal(abandon(run), "");
  assert.ok(!fs.existsSync(run.hidden));
});

test("the folders a run makes for itself are shut where a disk opens them all the same, as an access list a network disk hands down does, also where the setgid bit of a team's folder may not be set again, as under systemd's RestrictSUIDSGID", { skip: process.platform === "win32" && "no such modes on Windows" }, async (t) => {
  const { mkdirSync, fchmodSync, renameSync, linkSync } = fs;
  t.after(() => Object.assign(fs, { mkdirSync, fchmodSync, renameSync, linkSync }));
  const out = path.join(folder, "opened");
  await run(out);
  const mode = (at) => (fs.statSync(at).mode & 0o7777).toString(8);
  let opened = 0;
  fs.mkdirSync = (at, ...rest) => {
    const made = mkdirSync(at, ...rest);
    fs.chmodSync(at, opened);
    return made;
  };
  for (const [open, bit, refused] of [[0o2755, "2", false], [0o2777, "2", false], [0o2777, "", true]]) {
    opened = open;
    fs.fchmodSync = (fd, to) => {
      if (refused && to & 0o7000) throw Object.assign(new Error("EPERM: operation not permitted, fchmod"), { code: "EPERM" });
      return fchmodSync(fd, to);
    };
    const own = begin(out);
    const modes = [mode(own.hidden), mode(own.work)];
    put(own.work, Object.fromEntries(names.map((name) => [name, "new"])));
    fs.renameSync = (...args) => {
      if (modes.length < 3) modes.push(mode(path.join(own.hidden, ".before")));
      return renameSync(...args);
    };
    finish(own, names, { stale: false });
    fs.renameSync = renameSync;
    assert.deepEqual(modes, [`${bit}755`, `${bit}700`, `${bit}755`]);
  }
  if (!libass) return;
  // So is the one libass finds the user's own font files in.
  let fonts = "";
  fs.linkSync = (from, to) => {
    fonts ||= mode(path.dirname(to));
    return linkSync(from, to);
  };
  await caption(path.join(folder, "opened-video"), "--libass");
  assert.equal(fonts, "700");
});

test("a work folder another user's killed run left, which this user may not remove, stays, and the run goes on beside it, with the earlier files it held put back, or stops and says so where only that user may put them back; one of the user's own that cannot be removed stops the run", { skip: (!process.getuid && "no such users on Windows") || (process.getuid() === 0 && "root may remove any folder") }, async (t) => {
  const { getuid } = process;
  const out = path.join(folder, "of-another");
  const work = path.join(out, `${WORK}999999999-deadbeef`);
  const before = path.join(work, ".before");
  await run(out);
  put(work, { "owner.json": JSON.stringify(OWNER), "captions.srt": "killed", ".before/of-no-run": "" });
  const away = (name) => fs.renameSync(path.join(out, name), path.join(work, ".before", name));
  away("captions.vtt");
  fs.chmodSync(work, 0o555);
  t.after(() => {
    process.getuid = getuid;
    for (const at of [work, before]) if (fs.existsSync(at)) fs.chmodSync(at, 0o755);
  });
  await assert.rejects(run(out), { code: "EACCES" });
  assert.ok(fs.existsSync(path.join(out, "captions.vtt")));
  // Earlier files this user may not move out of there stop the run too, which says who may.
  away("captions.srt");
  fs.chmodSync(before, 0o555);
  const was = all(out);
  await assert.rejects(run(out), { code: "EACCES" });
  process.getuid = () => getuid() + 1;
  await assert.rejects(run(out), (err) => {
    assert.match(err.message, /^`\S+of-another\/\.easycaptionkit-work-999999999-deadbeef\/\.before` holds the earlier captions\.srt that another user's run, which was killed, had moved out of the way, and only they may put it back: their next run into \S+of-another does\. Ask them for that, or pick another --out$/);
    return true;
  });
  assert.deepEqual(all(out), was);
  // Killed a moment later, as its new files went in: the folder has the names
  // again, and what to do with the earlier ones is for that user to say.
  put(out, { "captions.srt": "new" });
  const later = all(out);
  const only = /^`\S+of-another\/\.easycaptionkit-work-999999999-deadbeef\/\.before` holds the earlier captions\.srt that another user's run, which was killed, had moved out of the way, and \S+of-another has a file by that name again\. Only they may move it and remove `\S+of-another\/\.easycaptionkit-work-999999999-deadbeef`: ask them for that, or pick another --out$/;
  const own = /^`\S+of-another\/\.easycaptionkit-work-999999999-deadbeef\/\.before` holds the earlier captions\.srt that a run could not put back, and \S+of-another has a file by that name again\. Move it where you want it, remove `\S+of-another\/\.easycaptionkit-work-999999999-deadbeef` and run again$/;
  const says = (words) => assert.throws(() => recover(out, out), (err) => {
    assert.match(err.message, words);
    return true;
  });
  // Both folders have to let this user write for the steps it is given.
  for (const [mode, inner, words] of [[0o555, 0o555, only], [0o755, 0o555, only], [0o555, 0o755, only], [0o755, 0o755, own]]) {
    fs.chmodSync(work, 0o755);
    fs.chmodSync(before, inner);
    fs.chmodSync(work, mode);
    says(words);
  }
  process.getuid = getuid;
  fs.chmodSync(before, 0o555);
  says(own);
  process.getuid = () => getuid() + 1;
  assert.deepEqual(all(out), later);
  fs.rmSync(path.join(out, "captions.srt"));
  fs.chmodSync(work, 0o555);
  fs.chmodSync(before, 0o755);
  const left = new RegExp(`^Another user's run that was killed left its work folder ${path.basename(work)} in \\S+of-another\\. It stays there, as only they may remove it, and their next run into the folder does\\.$`);
  const said = recover(out, out);
  assert.equal(said.length, 2);
  assert.match(said[0], /^The earlier captions\.srt, which a run could not put back, went back into \S+of-another before this run started\.$/);
  assert.match(said[1], left);
  assert.ok(fs.existsSync(path.join(out, "captions.srt")));
  await run(out);
  const { notes } = JSON.parse(fs.readFileSync(path.join(out, "captions.json"), "utf8"));
  assert.equal(notes.filter((note) => left.test(note)).length, 1, notes.join("\n"));
  assert.deepEqual(fs.readdirSync(out).sort(), [path.basename(work), ...names].sort());
  assert.deepEqual(filesIn(work), ["captions.srt", "owner.json"]);
  // Nor may this one look into the folder there that holds what a run since 0.2.3 made.
  fs.chmodSync(work, 0o755);
  fs.mkdirSync(path.join(work, "new"), { mode: 0 });
  assert.match(recover(out, out).join("\n"), left);
  assert.ok(fs.existsSync(path.join(work, "owner.json")));
  // Its owner's next run removes it.
  process.getuid = getuid;
  fs.chmodSync(path.join(work, "new"), 0o700);
  await run(out);
  assert.deepEqual(fs.readdirSync(out).sort(), names);
});

test("what ffmpeg writes in the work folder goes through no link that comes to its name there as ffmpeg starts, and the run fails and says so", { skip: needsLinks.skip || (!hasFfmpeg && "needs ffmpeg") || (!libass && "needs libass") }, async (t) => {
  const { around } = started;
  t.after(() => Object.assign(started, { around }));
  const letter = write("folders-ffmpeg-letter.txt", "mine");
  const out = path.join(folder, "over-by-ffmpeg");
  await run(out);
  const was = all(out);
  // The film, and a picture of a frame of it.
  for (const name of ["captioned.mp4", "zone-frame.png"]) {
    let came = 0;
    started.around = (start) => {
      const { cwd, given } = started.all.at(-1);
      if (given.at(-1) === `./${name}` && !came++) fs.symlinkSync(letter, path.join(cwd, name));
      return start();
    };
    await assert.rejects(caption(out, "--libass"), new RegExp(`^Error: ffmpeg could not .+: File '\\./${name.replace(".", "\\.")}' already exists\\. Exiting\\.$`), name);
    assert.equal(came, 1, name);
    assert.equal(fs.readFileSync(letter, "utf8"), "mine", name);
    assert.deepEqual(all(out), was, name);
  }
});

test("a removal tried again after a pause looks first whether the work folder is still the one it began with, so another that came to its name meanwhile stays as it was", async (t) => {
  const { rmSync } = fs;
  const { wait } = Atomics;
  const back = () => {
    Object.assign(fs, { rmSync });
    Atomics.wait = wait;
  };
  t.after(back);
  for (const killed of [false, true]) {
    const at = fs.mkdtempSync(path.join(folder, "again-"));
    const [out, other, aside] = ["out", "other", "aside"].map((name) => path.join(at, name));
    await run(out);
    if (killed) put(path.join(out, `${WORK}999999999-deadbeef`), { "owner.json": JSON.stringify(OWNER), "captions.srt": "killed" });
    put(other, { "owner.json": "mine", "captions.srt": "mine", ".replaced/captions.srt": "mine" });
    const was = all(other);
    // The first removal fails, as of a file another program reads.
    let work = "";
    let pauses = 0;
    fs.rmSync = (...args) => {
      if (!work) throw Object.assign(new Error("EBUSY"), { code: "EBUSY" });
      return rmSync(...args);
    };
    Atomics.wait = () => {
      pauses++;
      if (!work) {
        work = path.join(out, fs.readdirSync(out).find((name) => name.startsWith(WORK)));
        fs.renameSync(work, aside);
        fs.renameSync(other, work);
      }
      return "timed-out";
    };
    const said = await run(out).then(() => "", (err) => err.message);
    back();
    assert.equal(pauses, 1);
    assert.deepEqual(all(work), was, said);
    assert.match(said, killed ? /: something else took the place of the folder \S+ meanwhile, and nothing was moved or removed through it$/ : /^$/);
  }
});

test("a second run of one process into the out folder of a first is refused, and the first goes on looking at the folders it works in", () => {
  const at = path.join(folder, "two-runs");
  const first = begin(at);
  assert.throws(() => begin(at), /Another easycaptionkit run \(process \d+\) is writing to /);
  put(first.work, { "captions.srt": "new" });
  fs.renameSync(first.hidden, path.join(folder, "two-runs-aside"));
  put(first.hidden, { "captions.srt": "mine", "letter.txt": "mine" });
  const was = all(first.hidden);
  assert.throws(() => finish(first, ["captions.srt"]), /^Error: something else took the place of the folder \S+ meanwhile, and nothing was moved or removed through it$/);
  assert.match(abandon(first), /^something else took the place of the folder /);
  assert.deepEqual(all(first.hidden), was);
  const last = begin(path.join(folder, "gone"));
  fs.rmSync(last.hidden, { recursive: true });
  assert.equal(abandon(last), `the folder ${last.hidden} is not there any more`);
  // An empty folder that came to the name of the one a run made is not removed in its place.
  const made = path.join(folder, "gone-too");
  const third = begin(made);
  fs.renameSync(made, `${made}-aside`);
  fs.mkdirSync(made);
  assert.equal(abandon(third), `something else took the place of the folder ${made} meanwhile, and nothing was moved or removed through it`);
  assert.ok(isDir(made));
});

test("a run that a signal stops, or that ends before it is done, removes nothing in another folder that has its work folder's name by then, and says so", { skip: process.platform === "win32" && "needs a POSIX signal" }, () => {
  for (const [end, code, signal, said] of [
    ['process.kill(process.pid, "SIGINT")', null, "SIGINT", "stopped"],
    ["process.exit()", 1, null, "the run ended before it was done"],
  ]) {
    const at = fs.mkdtempSync(path.join(folder, "stopped-"));
    const [out, other, aside, hook] = ["out", "other", "aside", "hook.cjs"].map((name) => path.join(at, name));
    put(other, { "owner.json": "mine", "captions.srt": "mine", "letter.txt": "mine" });
    const was = all(other);
    // Once the last file is written, as the run looks whether it was stopped.
    fs.writeFileSync(
      hook,
      `const fs = require("node:fs");
const { writeFileSync, renameSync, readdirSync } = fs;
fs.writeFileSync = (at, ...rest) => {
  writeFileSync(at, ...rest);
  if (!at.endsWith("captions.json")) return;
  const work = ${JSON.stringify(out + path.sep)} + readdirSync(${JSON.stringify(out)})[0];
  renameSync(work, ${JSON.stringify(aside)});
  renameSync(${JSON.stringify(other)}, work);
  ${end};
};`,
    );
    const r = programs.spawnSync(process.execPath, ["--require", hook, CLI, "subtitles", words, "--out", out], { encoding: "utf8", timeout: 60_000 });
    assert.deepEqual([r.status, r.signal], [code, signal], r.stderr);
    const work = path.join(out, fs.readdirSync(out)[0]);
    assert.deepEqual(all(work), was);
    assert.ok(r.stderr.endsWith(`easycaptionkit: ${said}, so ${out} is as it was. Something else took the place of the folder ${work} meanwhile, and nothing was moved or removed through it\n`), r.stderr);
  }
});
