"use strict";

// Loaded with --require before the kit: a run fails once its parameters are
// taken, with words of FAILS_LONG bytes, as a stand-in for a failure that
// says much, past the 64 KiB a pipe takes at once.

const caption = require("../../skills/easycaptionkit/scripts/lib/caption");

const size = Number(process.env.FAILS_LONG);
for (const name of ["makeSubtitles", "captionVideo"]) {
  caption[name] = async () => {
    throw new Error(`the run failed as the test makes it: ${"y".repeat(size)}`);
  };
}
