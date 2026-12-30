"use strict";

// The options' refusals and bounds, as the command line gives them: the
// flags' tests (cli.test.js) hold each refusal's words and each bound, and
// the parameters' tests (params.test.js) give the same calls as one JSON
// object and hold the same exit code and the same words.

// [args, words]: each refused before any work.
const REFUSALS = [
  [["a.mp4", "--words", "w.srt", "--style", "fancy"], /--style takes karaoke, line or word/],
  [["a.mp4", "--words", "w.srt", "--for", "myspace"], /--for takes tiktok.*not myspace/],
  [["a.mp4", "--words", "w.srt", "--for", ","], /--for takes tiktok, reels, shorts, youtube, x, linkedin, square, several with commas(?:\n|$)/],
  [["a.mp4", "--words", "w.srt", "--lines", "4"], /--lines takes 1, 2 or 3/],
  [["a.mp4", "--words", "w.srt", "--lines", "1.5"], /--lines takes/],
  [["a.mp4", "--words", "w.srt", "--lines", "x"], /--lines takes 1, 2 or 3/],
  [["a.mp4", "--words", "w.srt", "--max-chars", "7"], /--max-chars takes a whole number from 8 to 80/],
  [["a.mp4", "--words", "w.srt", "--max-chars", "81"], /--max-chars/],
  [["a.mp4", "--words", "w.srt", "--words-from", "soon"], /--words-from takes a time such as 750, 12:30 or 1:02:05\.5, not soon/],
  [["a.mp4", "--words", "w.srt", "--words-from", "-5"], /--words-from takes a time such as .*, not -5/],
  [["a.mp4", "--words", "w.srt", "--words-from", "1:99"], /--words-from takes a time such as .*, not 1:99/],
  [["a.mp4", "--words", "w.srt", "--words-from", "10:00:01"], /--words-from takes a time within the 10 hours of speech a run takes words for, not 10:00:01/],
  [["a.mp4", "--words", "w.srt", "--size", "1.9"], /--size takes 2 to 20/],
  [["a.mp4", "--words", "w.srt", "--size", "20.1"], /--size/],
  [["a.mp4", "--words", "w.srt", "--size", "40"], /--size takes 2 to 20, a percent of the phone's width or the frame's short side/],
  [["a.mp4", "--words", "w.srt", "--highlight", "yellowish"], /--highlight takes a color like #ffd23f, not yellowish/],
  [["a.mp4", "--words", "w.srt", "--position", "left"], /--position takes bottom, middle or top/],
  [["a.mp4", "--words", "w.srt", "--font", "x;y"], /--font takes a font family/],
  [["a.mp4", "--words", "w.srt", "--font", "a".repeat(101)], /--font takes a font family/],
  [["a.mp4", "--words", "w.srt", "--sound-tracks", "0"], /--sound-tracks takes the numbers of the video's sound tracks, counted from 1, such as 2 or 1,2/],
  [["a.mp4", "--words"], /--words needs a value/],
  [["a.mp4", "--wat"], /Unknown option: --wat/],
  // Its value alone can hold a password.
  [["a.mp4", "--wat=//ada:word@files.example/x"], /Unknown option: --wat(?!=)/],
  [["a.mp4"], /Give --words/],
  [["--words", "w.srt"], /Give one video/],
  [["a.mp4", "b.mp4", "--words", "w.srt"], /Give one video/],
  [["a.mp4", "--words", "w.srt", "--video", "b.mp4"], /--video is for subtitles/],
  [["subtitles"], /Give one words file/],
  [["subtitles", "w.json", "--words", "x"], /without --words/],
  [["subtitles", "w.json", "--libass"], /--libass is for burning/],
  [["subtitles", "w.json", "--sound-tracks", "1"], /--sound-tracks is for the sound of a captioned video/],
  [["styles", "x"], /styles takes no file/],
  [["styles", "--lines", "9"], /--lines takes 1, 2 or 3/],
];

// [flag, value]: each bound itself, taken.
const BOUNDS = [["--lines", "1"], ["--lines", "3"], ["--max-chars", "8"], ["--max-chars", "80"], ["--words-from", "0"], ["--words-from", "10:00:00"], ["--size", "2"], ["--size", "20"], ["--sound-tracks", "99"]];

module.exports = { REFUSALS, BOUNDS };
