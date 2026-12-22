"use strict";

// What kind of file the video is, told by its own first bytes before
// ffprobe or ffmpeg opens it (kinds.js, which the MakersMCP kits share), so
// that every call that opens it names its demuxer with -f (see opening() in
// ffmpeg.js). Left to guess, both go by names and by contents that open
// other files, and an HLS playlist, a DASH manifest or an ffconcat list
// saved as talk.mp4 has them open the files it names, whose picture and
// sound then stood in captioned.mp4. Here are the kinds easycaptionkit
// reads (KINDS), the opening of the file and what a refusal says of it. The
// rule is the kits' (kit lessons 2.10, 2.11 and 2.32).

const fs = require("node:fs");
const { notFile } = require("./errors");
const kinds = require("./kinds");
const { why } = require("./params");

// The kinds given to ffprobe and ffmpeg, by the ids of their rows in
// kinds.js: those of video, those of sound, so that a sound given as the
// video is said to hold no picture, and the still pictures, which a run
// refuses as such: their demuxers read the one file, as image2 does not. A
// file of any other row is told as none. A kind the shared table gains is
// read only once its id stands here.
const KINDS = new Set([
  ...["mov", "matroska", "avi", "asf", "flv", "mpegts", "mpeg", "vcd", "mpeg_in_mov", "mxf", "dv", "ogg", "gif", "apng", "webp_anim", "ivf", "yuv4mpegpipe", "nut", "rm", "swf", "wtv", "mpegvideo", "m4v", "obu", "mpjpeg"],
  ...["wav", "w64", "aiff", "caf", "au", "flac", "wv", "ape", "tta", "tak", "mpc", "mpc8", "dsf", "iff", "amr", "truehd", "mlp", "dts", "ac3", "eac3", "mp3", "aac"],
  ...["png_pipe", "jpeg_pipe", "webp_pipe", "bmp_pipe", "tiff_pipe", "heif"],
]);
const TABLE = kinds.ROWS.filter(({ id }) => KINDS.has(id));

// The kinds of video in the table, in words, as a refusal and the README
// name them.
const READS = "MP4, MOV, 3GP, Matroska, WebM, AVI, WMV, FLV, MPEG-TS, MPEG-PS, MXF, DV, Ogg, GIF, APNG, animated WebP, IVF, Y4M, NUT, RealMedia, SWF, WTV, and MPEG-1, MPEG-2, MPEG-4, AV1 or Motion JPEG video in a file of its own";

// The lists of other files or streams, by the ids kinds.js has for them: what
// a refusal calls each, and what ffmpeg would do with it.
const FILES = "a list of other files for ffmpeg to open";
const LISTS = {
  hls: `an HLS playlist, ${FILES}`,
  ffconcat: `an ffconcat list, ${FILES}`,
  dash: `a DASH manifest, ${FILES}`,
  imf: `an IMF composition, ${FILES}`,
  sdp: "an SDP description, which has ffmpeg wait for a stream from the network",
  vobsub: `a VobSub index, ${FILES}`,
};

// Up to `length` bytes of a file from `at` on.
function readAt(fd, at, length) {
  const read = Buffer.alloc(length);
  let got = 0;
  for (let n; got < length && (n = fs.readSync(fd, read, got, length - got, at + got)); ) got += n;
  return read.subarray(0, got);
}

// What the video `file` is: { format, skip }, its -f and the bytes every
// read passes before it. It is looked at before it is opened, as opening a
// named pipe waits for one to write to it and opening a device can set it
// going, and again through what was opened, as another file can have taken
// its name meanwhile. One that is no file, is empty, is a list of other
// files or is of no kind in the table is refused, each in words of its own,
// before ffprobe or ffmpeg is given it.
function tell(file) {
  const refused = (words) => new Error(`Cannot read ${file}: ${words}`);
  const look = (stat) => {
    if (stat.isDirectory()) throw new Error(`${file} is a folder, not a video`);
    const kind = notFile(stat);
    if (kind) throw refused(`it is ${kind}, and easycaptionkit reads the video from a file: save what it gives to one`);
    if (!stat.size) throw refused("it is empty");
    return stat.size;
  };
  const { O_RDONLY, O_NONBLOCK = 0 } = fs.constants;
  let fd;
  try {
    look(fs.statSync(file));
    fd = fs.openSync(file, O_RDONLY | O_NONBLOCK);
    const told = kinds.tell(look(fs.fstatSync(fd)), (at, length) => readAt(fd, at, length));
    if (told.list) throw refused(`it is ${LISTS[told.list]}, and easycaptionkit reads video files: give it the video itself`);
    if (!KINDS.has(told.row)) throw refused(`it is not a kind of video easycaptionkit reads, or it is cut short or damaged. It reads ${READS}: turn any other into an MP4 first`);
    if (told.tagged && told.format === "mov") throw refused("it starts with an ID3v2 tag, and ffmpeg can read an MP4 or a MOV behind one from the wrong place, or not at all: give a copy of it without the tag");
    return { format: told.format, skip: told.skip };
  } catch (err) {
    throw err.code ? refused(why(err, true)) : err;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

module.exports = { tell, TABLE, READS };
