"use strict";

// The kinds of video easycaptionkit reads (lib/media.js): each is told by
// its own first bytes and opened with its format named, so that neither the
// name of a video nor what is in it has ffprobe or ffmpeg open another file.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");
const { tell, TABLE, READS } = require("../skills/easycaptionkit/scripts/lib/media");
const { ROWS } = require("../skills/easycaptionkit/scripts/lib/kinds");
const { keepGiven, forgetGiven } = require("../skills/easycaptionkit/scripts/lib/given");
const { ready, readVideo, probe, packetsOf: timesOf } = require("../skills/easycaptionkit/scripts/lib/ffmpeg");
const { findChrome } = require("../skills/easycaptionkit/scripts/lib/chrome");
const { dir, hasFfmpeg, ffmpeg, video, write, evenWords, run, sq } = require("./helpers");

const skip = !hasFfmpeg && "needs ffmpeg";
const standIns = skip || (process.platform === "win32" && "the stand-ins are shell scripts");
const at = (name) => path.join(dir, name);
const json = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const which = (name) => spawnSync("sh", ["-c", `command -v ${name}`], { encoding: "utf8" }).stdout.trim();
const listed = (kind) => (hasFfmpeg ? spawnSync("ffmpeg", ["-hide_banner", `-${kind}`], { encoding: "utf8", maxBuffer: 1 << 26 }).stdout : "");
const encoders = new Set([...listed("encoders").matchAll(/^ [A-Z.]{6} (\S+)/gm)].map((m) => m[1]));
const demuxers = new Set([...listed("demuxers").matchAll(/^ [D ]..? ?(\S+)/gm)].flatMap((m) => m[1].split(",")));
const libass = / subtitles /.test(listed("filters"));
const words = () => write("media-words.json", { words: evenWords("said over it", { start: 0.1, each: 0.2, gap: 0.05 }) });

// A run of each command on `file` into a folder of its own, `name`.
const subtitles = (file, name, options) => run(["subtitles", words(), "--video", file, "--out", at(name), "--json"], options);
const caption = (file, name, options = {}) => run([file, "--words", words(), "--libass", "--for", "square", "--out", at(name), "--json"], { ...options, env: { ...(options.env || process.env), CHROME_PATH: "/nonexistent/chrome" } });

// Stand-ins for ffmpeg and ffprobe that write the arguments of each start
// to `log`, a start on one line, and then run the real one, with `first`
// before it for a start whose arguments hold the word `on`: the environment
// that names them, and starts(), what they wrote.
let made = 0;
function logged({ on = null, first = "" } = {}) {
  const bin = at(`logged-${++made}`);
  fs.mkdirSync(bin);
  const log = path.join(bin, "starts.txt");
  const env = { ...process.env };
  for (const [name, variable] of [["ffmpeg", "FFMPEG_PATH"], ["ffprobe", "FFPROBE_PATH"]]) {
    const file = path.join(bin, name);
    fs.writeFileSync(file, `#!/bin/sh\nprintf '%s\\037' ${name} "$@" '\n' >> ${sq(log)}\n${on ? `for a in "$@"; do [ "$a" = ${sq(on)} ] && { ${first}; break; }; done\n` : ""}exec ${sq(which(name))} "$@"\n`, { mode: 0o755 });
    env[variable] = file;
  }
  return { env, starts: () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").split("\x1f\n\x1f").filter(Boolean).map((line) => line.split("\x1f")) : []) };
}

// The packets of a file's picture, each its size and its checksum.
function packets(file) {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-nostdin", "-v", "error", "-i", file, "-map", "0:V:0", "-c", "copy", "-f", "framecrc", "pipe:1"], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.split("\n").filter((l) => /^\d/.test(l)).map((l) => l.split(",").slice(4, 6).join(",").trim());
}

const latin = (text) => Buffer.from(text, "latin1");
const u32 = (n) => Buffer.from([n >>> 24, n >>> 16, n >>> 8, n]);
const box = (kind, ...body) => Buffer.concat([u32(8 + Buffer.concat(body).length), latin(kind), ...body]);
const chunk = (kind, length) => Buffer.concat([u32(length), latin(kind), Buffer.alloc(length + 4)]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// `n` frames of `length` bytes, each starting with `header`.
const frames = (header, length, n = 4) => Buffer.concat(Array(n).fill(Buffer.concat([Buffer.from(header), Buffer.alloc(length - header.length, 0x11)])));
const ebml = (type) => Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x80 | (7 + type.length), 0x42, 0x86, 0x81, 1, 0x42, 0x82, 0x80 | type.length]), latin(type)]);
const packetsOf = (size, first = 0) => Buffer.concat([Buffer.alloc(first), ...Array(6).fill(Buffer.concat([Buffer.from([0x47, 1, 0, 0x10]), Buffer.alloc(size - 4, 0xff)]))]);
// Bytes of no kind, as a part of a packet or a recorder's own head can be.
const junk = (length) => Buffer.alloc(length, 0x55);
// A start code of an MPEG video, with a few bytes of what it starts.
const code = (id, length = 40) => Buffer.concat([Buffer.from([0, 0, 1, id]), Buffer.alloc(length, 0x66)]);
// A pack of an MPEG-PS, as MPEG-2 and as MPEG-1 have it, and a packet.
const pack2 = Buffer.from([0, 0, 1, 0xba, 0x44, 0, 4, 0, 4, 1, 0, 0, 3, 0xf8 | 2, 0xff, 0xff]);
const pack1 = Buffer.from([0, 0, 1, 0xba, 0x21, 0, 1, 0, 1, 0x80, 0, 1]);
const packet = (id, length = 200) => Buffer.concat([Buffer.from([0, 0, 1, id, length >> 8, length & 255]), Buffer.alloc(length, 0x33)]);
// A MOV whose one track is an MPEG-PS, as QuickTime wrapped an MPEG-1 film.
const packed = (ps) => Buffer.concat([box("moov", box("trak", box("mdia", box("hdlr", Buffer.alloc(4), latin("mhlrMPEG"), Buffer.alloc(12))))), box("mdat", ps)]);
// The sectors of a Video CD, 2352 bytes each, which hold `ps`, 2324 bytes a
// sector, between their own, after `empty` ones.
const sectors = (ps, empty = 0) =>
  Buffer.concat(
    Array.from({ length: empty + Math.ceil(ps.length / 2324) }, (_, n) => {
      const sector = Buffer.alloc(2352);
      Buffer.from([0, ...Array(10).fill(0xff), 0, 0, 2, n % 75, 2, 1, 1, 0x62, 0x0f, 1, 1, 0x62, 0x0f]).copy(sector);
      if (n >= empty) ps.copy(sector, 24, (n - empty) * 2324, (n - empty + 1) * 2324);
      return sector;
    }),
  );
const vp8x = (flags) => Buffer.concat([latin("RIFF\0\0\0\0WEBPVP8X\x0a\0\0\0"), Buffer.from([flags]), Buffer.alloc(9)]);
// An ID3v2 tag that holds one title, with a footer if it is to have one.
const seven = (n) => Buffer.from([(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]);
function id3(title = "a title", footer = false) {
  const text = Buffer.concat([Buffer.from([3]), latin(title)]);
  const frame = Buffer.concat([latin("TIT2"), seven(text.length), Buffer.alloc(2), text]);
  const head = (mark) => Buffer.concat([latin(mark), Buffer.from([4, 0, footer ? 0x10 : 0]), seven(frame.length)]);
  return Buffer.concat([head("ID3"), frame, ...(footer ? [head("3DI")] : [])]);
}

// First bytes of each format of the table, one or more of each. The sound
// of the AMR and the picture of the Y4M hold no zero byte, and the letters a
// manifest and a description of a stream are told by.
const HEADS = {
  wav: [latin("RIFF\0\0\0\0WAVEfmt "), latin("RF64\0\0\0\0WAVEds64"), latin("BW64\0\0\0\0WAVEds64")],
  w64: [Buffer.concat([latin("riff\x2e\x91\xcf\x11\xa5\xd6\x28\xdb\x04\xc1\0\0"), Buffer.alloc(8), latin("wave\xf3\xac\xd3\x11\x8c\xd1\0\xc0\x4f\x8e\xdb\x8a")])],
  aiff: [latin("FORM\0\0\0\0AIFFCOMM"), latin("FORM\0\0\0\0AIFCFVER")],
  caf: [latin("caff\0\x01\0\0desc")],
  au: [latin(".snd\0\0\0\x18\0\0\0\0")],
  flac: [latin("fLaC\0\0\0\x22")],
  ogg: [latin("OggS\0\x02")],
  wv: [latin("wvpk\0\0\0\0")],
  ape: [latin("MAC \x96\x0f")],
  tta: [latin("TTA1\x01\0")],
  tak: [latin("tBaK\x01")],
  mpc: [latin("MP+\x07"), latin("MP+\x17")],
  mpc8: [latin("MPCKSH")],
  dsf: [latin("DSD \x1c\0\0\0\0\0\0\0")],
  iff: [latin("FRM8\0\0\0\0\0\0\0\x20DSD FVER")],
  amr: [latin("#!AMR\n<"), latin("#!AMR-WB\n\x04"), latin(`#!AMR\n${"<".repeat(300)}<MPD\nc=IN IP4 ${"<".repeat(3000)}`)],
  // With its type, and with a header that gives none and an empty one.
  matroska: [ebml("matroska"), ebml("webm"), Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x84, 0x42, 0x86, 0x81, 1, 0x18, 0x53, 0x80, 0x67]), Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x80, 0x18, 0x53, 0x80, 0x67])],
  asf: [Buffer.from([0x30, 0x26, 0xb2, 0x75, 0x8e, 0x66, 0xcf, 0x11, 0xa6, 0xd9, 0, 0xaa, 0, 0x62, 0xce, 0x6c])],
  avi: [latin("RIFF\0\0\0\0AVI LIST"), latin("RIFF\0\0\0\0AMV LIST"), latin("ON2 \0\0\0\0ON2fLIST")],
  flv: [latin("FLV\x01\x05\0\0\0\x09\0\0\0\0")],
  mxf: [Buffer.from([6, 0x0e, 0x2b, 0x34, 2, 5, 1, 1, 0x0d, 1, 2, 1, 1, 2, 4, 0, 0x83, 0, 0, 0x78, 0, 1, 0, 3])],
  dv: [Buffer.from([0x1f, 7, 0, 0x3f, 0, 0]), Buffer.from([0x1f, 7, 0, 0xbf, 0, 0])],
  ivf: [latin("DKIF\0\0\x20\0VP80")],
  yuv4mpegpipe: [latin("YUV4MPEG2 W2 H2 F25:1 Ip\nFRAME\n"), latin(`YUV4MPEG2 W64 H64 F25:1 Ip C420jpeg\nFRAME\n${"F".repeat(900)}<MpD\nc=IN IP${"F".repeat(5000)}`)],
  nut: [latin("nut/multimedia container\0NM")],
  rm: [latin(".RMF\0\0\0\x12")],
  swf: [latin("FWS\x08\0\0\0\0"), latin("CWS\x08\0\0\0\0"), latin("ZWS\x0d\0\0\0\0")],
  wtv: [Buffer.from([0xb7, 0xd8, 0, 0x20, 0x37, 0x49, 0xda, 0x11, 0xa6, 0x4e, 0, 7, 0xe9, 0x5e, 0xad, 0x8d])],
  apng: [Buffer.concat([PNG, chunk("IHDR", 13), chunk("iCCP", 9000), chunk("acTL", 8), chunk("IDAT", 4)])],
  gif: [latin("GIF87a\x01\0"), latin("GIF89a\x01\0")],
  webp_anim: [vp8x(0x02), vp8x(0x12)],
  png_pipe: [Buffer.concat([PNG, chunk("IHDR", 13), chunk("IDAT", 4), chunk("acTL", 8)])],
  jpeg_pipe: [Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]), Buffer.from([13, 10, 0xff, 0xd8, 0xff, 0xe0, 0, 16])],
  mpjpeg: [latin("--frame\r\nContent-Type: image/jpeg\r\nContent-Length: 3\r\n\r\n\xff\xd8\xff"), latin("--a\nX-Time: 1.5\ncontent-type:image/jpeg\n\n\xff\xd8\xff")],
  webp_pipe: [latin("RIFF\0\0\0\0WEBPVP8 "), vp8x(0x10)],
  bmp_pipe: [latin("BM\x36\x10\0\0\0\0\0\0\x36\0\0\0\x28\0\0\0\x10\0\0\0")],
  tiff_pipe: [latin("II*\0\x08\0\0\0"), latin("MM\0*\0\0\0\x08")],
  mov: [Buffer.concat([box("ftyp", latin("isom\0\0\0\0")), box("moov", Buffer.alloc(8))]), box("wide"), box("skip", Buffer.alloc(4)), Buffer.concat([box("abcd", Buffer.alloc(4)), box("moov")]), Buffer.concat([box("styp", latin("msdh\0\0\0\0")), box("moof")]), Buffer.concat([u32(1), latin("mdat"), Buffer.from([0, 0, 0, 0, 0, 0, 0, 24]), Buffer.alloc(8)])],
  // The last starts with null packets, which say that they hold nothing.
  mpegts: [packetsOf(188), packetsOf(192, 4), packetsOf(204), Buffer.concat(Array(6).fill(Buffer.concat([Buffer.from([0x47, 0x1f, 0xff, 0]), Buffer.alloc(184)])))],
  mpeg: [Buffer.from([0, 0, 1, 0xba, 0x44]), latin("RIFF\0\0\0\0CDXAfmt "), packed(pack2)],
  mpegvideo: [Buffer.from([0, 0, 1, 0xb3, 0x14, 0]), Buffer.concat([Buffer.alloc(40), Buffer.from([0, 0, 1, 0xb3, 0x14, 0])])],
  m4v: [Buffer.from([0, 0, 1, 0xb0, 1, 0]), Buffer.from([0, 0, 1, 0, 0, 0, 1, 0x20, 0, 0xc4, 0, 0, 1, 0xb6, 0x10]), Buffer.from([0, 0, 0, 1, 0x20, 0, 0xc4, 0, 0, 1, 0xb6, 0x10])],
  obu: [Buffer.from([0x12, 0, 0x0a, 0x0b])],
  truehd: [Buffer.from([0x40, 0, 0, 0, 0xf8, 0x72, 0x6f, 0xba])],
  mlp: [Buffer.from([0x40, 0, 0, 0, 0xf8, 0x72, 0x6f, 0xbb])],
  dts: [[0x7f, 0xfe, 0x80, 1], [0xfe, 0x7f, 1, 0x80], [0x1f, 0xff, 0xe8, 0], [0xff, 0x1f, 0, 0xe8]].map((sync) => Buffer.from([...sync, 0, 0])),
  ac3: [frames([0x0b, 0x77, 0, 0, 0x14, 0x40], 768), Buffer.concat([Buffer.alloc(300), frames([0x0b, 0x77, 0, 0, 0x14, 0x40], 768)])],
  eac3: [frames([0x0b, 0x77, 0, 0xff, 0x34, 0x80], 512), Buffer.concat([Buffer.alloc(300), frames([0x0b, 0x77, 0, 0xff, 0x34, 0x80], 512)])],
  mp3: [frames([0xff, 0xfb, 0x90, 0], 417), Buffer.concat([Buffer.alloc(300), frames([0xff, 0xfb, 0x90, 0], 417)])],
  aac: [frames([0xff, 0xf1, 0x50, 0x80, 0x0c, 0x9f, 0xfc], 100)],
};

const none = (file) => ({ message: `Cannot read ${file}: it is not a kind of video easycaptionkit reads, or it is cut short or damaged. It reads ${READS}: turn any other into an MP4 first` });
const TAGGED = "it starts with an ID3v2 tag, and ffmpeg can read an MP4 or a MOV behind one from the wrong place, or not at all: give a copy of it without the tag";

test("each format of the table is told by the file's own first bytes, also behind one ID3v2 tag or more, whatever the file is called, but for an MP4 behind one, which is refused, and a kind of file outside the table is told as none", () => {
  assert.deepEqual(Object.keys(HEADS).sort(), [...new Set(TABLE.map((row) => row.format))].sort());
  const file = at("told.mkv");
  for (const [format, heads] of Object.entries(HEADS)) {
    for (const [i, head] of heads.entries()) {
      // Frames after zero bytes are read from their first on.
      const lead = ["ac3", "eac3", "mp3"].includes(format) ? [0, 300][i] : 0;
      fs.writeFileSync(file, head);
      assert.deepEqual(tell(file), { format, skip: lead }, `${format} ${i}`);
      for (const tags of [[id3()], [id3("with a footer", true), id3("x".repeat(3000))]]) {
        const { length } = Buffer.concat(tags);
        fs.writeFileSync(file, Buffer.concat([...tags, head]));
        if (format === "mov") assert.throws(() => tell(file), { message: `Cannot read ${file}: ${TAGGED}` });
        else {
          // Every read passes the tags, whatever the ffmpeg.
          assert.deepEqual(tell(file), { format, skip: length + lead }, `${format} ${i} behind ${tags.length}`);
        }
      }
    }
  }
  // Text, bytes with no mark, a document type no Matroska file has, a
  // Matroska's header cut before its type, a RIFF of another kind, a JPEG XL
  // and a JPEG 2000 in their boxes, a raw H.264 stream, a PSD, a multipart
  // answer of no JPEG, a tag with nothing after it, and marks cut short.
  const others = [latin("some notes\n"), Buffer.alloc(5000), Buffer.alloc(5000, 0xff), ebml("other"), ebml("matroska").subarray(0, 9), latin("RIFF\0\0\0\0ACONanih"), Buffer.concat([box("JXL ", Buffer.from([0x0d, 0x0a, 0x87, 0x0a])), box("ftyp", latin("jxl \0\0\0\0jxl "))]), Buffer.concat([box("jP  ", Buffer.from([0x0d, 0x0a, 0x87, 0x0a])), box("ftyp", latin("jp2 \0\0\0\0jp2 "))]), Buffer.from([0, 0, 0, 1, 0x67, 0x42]), latin("8BPS\0\x01"), latin("--a\r\nContent-Type: text/html\r\n\r\nimage/jpeg"), id3(), latin("RIF"), Buffer.from([0x1a, 0x45]), latin("G")];
  for (const [i, body] of others.entries()) {
    fs.writeFileSync(file, body);
    assert.throws(() => tell(file), none(file), `other ${i}: ${body.subarray(0, 8).toString("hex")}`);
  }
});

// What the kinds the shared table has and this kit does not read start with.
const UNREAD = {
  svg: latin("<svg xmlns='http://www.w3.org/2000/svg' width='9' height='9'/>"),
  ico: Buffer.concat([Buffer.from([0, 0, 1, 0, 1, 0, 16, 16, 0, 0, 1, 0, 32, 0, 0x68, 4, 0, 0, 22, 0, 0, 0]), Buffer.alloc(1128)]),
};

test("a kind of file the shared table has and this kit does not read, a drawing or an icon, is told as none, and nothing opens it", { skip: standIns }, () => {
  assert.deepEqual(ROWS.filter((row) => !TABLE.includes(row)).map(({ id }) => id).sort(), Object.keys(UNREAD).sort());
  const { env, starts } = logged();
  for (const [id, body] of Object.entries(UNREAD)) {
    const file = at(`${id} named.mp4`);
    fs.writeFileSync(file, body);
    assert.throws(() => tell(file), none(file), id);
    const r = subtitles(file, "unread", { env });
    assert.equal(r.status, 1, id);
    assert.equal(r.stderr, `easycaptionkit: ${none(file).message}\n`);
  }
  assert.ok(!starts().flat().some((word) => word.includes(" named.mp4")), "given to ffprobe or ffmpeg");
});

test("a stream whose own start lies after other bytes, as far in as ffmpeg looks for it, is told as one, as a recording begun in its middle is, and so is a DV or an MPEG video that starts inside a frame, and a list of files whose lines stand as far apart as the packets of an MPEG-TS as a list", () => {
  const file = at("later.mkv");
  const told = (...parts) => {
    fs.writeFileSync(file, Buffer.concat(parts));
    return tell(file).format;
  };
  const ts = packetsOf(188);
  const mxf = HEADS.mxf[0];
  const later = {
    // One sync byte lost among the first, a recorder's head, and a cut.
    mpegts: [Buffer.concat([ts.subarray(0, 188), Buffer.from([0]), ts.subarray(189), ts]), Buffer.concat([junk(3760), ts]), Buffer.concat([junk(1_000_000), packetsOf(192)])],
    // Zeros, the rest of a packet, streams of packets with no pack, and the
    // sectors of a Video CD, each a pack and a packet, cut in one of them.
    mpeg: [Buffer.concat([Buffer.alloc(40), pack2, packet(0xbb, 18), packet(0xe0)]), Buffer.concat([junk(700), pack2, packet(0xe0), packet(0xc0)]), Buffer.concat([junk(1_000_000), pack1, packet(0xe0), packet(0xc0)]), Buffer.concat([packet(0xe0), packet(0xc0), packet(0xe0)]), sectors(Buffer.concat(Array(4).fill(Buffer.concat([pack1, packet(0xe0, 2306)])))).subarray(1000)],
    mxf: [Buffer.concat([junk(1), mxf]), Buffer.concat([junk(65536), mxf])],
    // A box of another kind first, however long.
    mov: [Buffer.concat([box("thmb", junk(1_200_000)), box("ftyp", latin("isom\0\0\0\0")), box("moov")])],
    // The header of each of a frame's sequences, the first at 9,000 bytes.
    dv: [Buffer.concat([junk(9000), ...[0, 1, 2, 3, 4].map((n) => Buffer.concat([Buffer.from([0x1f, (n << 4) | 7, 0, 0x3f]), junk(11996)]))])],
    // From a group of pictures, a picture and the inside of one on.
    mpegvideo: [Buffer.concat([code(0xb8), code(0), code(1), code(0xb3), code(0xb5), code(0)]), Buffer.concat([code(0), code(1), code(0xb3), code(0)]), Buffer.concat([junk(5000), code(2), code(0), code(1), code(0xb3)])],
    m4v: [Buffer.concat([code(0xb2), code(0xb0), code(0xb5), code(0), code(0x20), code(0xb6)]), Buffer.concat([junk(5000), code(0xb6), code(0xb3), code(0), code(0x20), code(0xb6)])],
  };
  for (const [format, heads] of Object.entries(later)) for (const [i, head] of heads.entries()) assert.equal(told(head), format, `${format} ${i}`);
  // Not one farther in, nor bytes that only read like a packet's first, nor
  // an H.264 stream whose first codes read like an MPEG-4 one's; nor, as an
  // MPEG video, the damaged packets of an MPEG-PS, which hold one between
  // their own codes, or an AVS stream, whose codes are of the same form.
  const holds = Buffer.concat([code(0xb3), code(0), code(1), code(0x20), code(0xb6)]);
  for (const head of [Buffer.concat([junk(1 << 20), ts]), Buffer.concat([junk(1 << 20), pack2, packet(0xe0), packet(0xc0)]), Buffer.concat([junk(65537), mxf]), Buffer.alloc(5000, 0x47), Buffer.concat([packet(0xe0), junk(500)]), Buffer.from([0, 0, 1, 9, 0x10, 0, 0, 1, 0x27, 0x42, 0, 0x1e, 0, 0, 1, 0x65, 0x88]), Buffer.concat([junk(9), code(0xe0), holds]), Buffer.concat([junk(9), code(0xb0), code(0xb3), code(0), code(1), code(0xb6), code(0)])]) assert.throws(() => told(head), none(file));
  // Nor a piece of an AVI, whose picture's chunks are the frames of an MPEG-4
  // or an MPEG-2 stream, behind the head of each: read as the stream alone it
  // would be a video without the file's sound, and as long as that piece.
  const frame = (kind, body) => Buffer.concat([latin(kind), Buffer.from([body.length & 255, body.length >> 8, 0, 0]), body]);
  for (const body of [Buffer.concat([code(0), code(0x20), code(0xb6)]), Buffer.concat([code(0xb3), code(0), code(1)])]) {
    for (const kind of ["00dc", "00db", "12dc"]) {
      for (const first of [junk(5000), Buffer.alloc(512)]) assert.throws(() => told(first, frame(kind, body), frame("01wb", junk(300)), frame(kind, body)), none(file), kind);
    }
    assert.match(told(junk(5000), latin("00dx"), Buffer.alloc(4), body), /^(?:m4v|mpegvideo)$/);
  }
  // Nor fifteen that look like packets in the middle of other bytes, nor a
  // long page that holds a letter G at the distance of a packet, however often.
  for (const size of [188, 192, 204]) {
    const some = junk(300_000);
    for (let n = 0; n < 15; n++) some.write("\x47\x01\x00\x10", 9000 + n * size, "latin1");
    assert.throws(() => told(some), none(file), `fifteen ${size} apart`);
    const page = Buffer.from(`<!DOCTYPE html>\n${"a page of text, ".repeat(20_000)}`);
    for (let n = 0; n < 60; n++) page.write("Gxx1", 9000 + n * size, "latin1");
    assert.throws(() => told(page), none(file), `a page with letters ${size} apart`);
  }
  const line = (n) => `#EXTINF:6.0,\nhttps://example.com/G/${String(n).padStart(4, "0")}.ts?token=`;
  for (const size of [188, 192, 204]) {
    const list = `#EXTM3U\n${Array.from({ length: 20 }, (_, n) => `${line(n).padEnd(size - 1, "Gx")}\n`).join("")}`;
    assert.throws(() => told(Buffer.from(list)), /: it is an HLS playlist, a list of other files/, `lines of ${size}`);
  }
});

test("the README names every kind of video the table reads, as a refusal names them, and SKILL.md says what the refusals of the others mean", () => {
  const read = (...file) => fs.readFileSync(path.join(__dirname, "..", ...file), "utf8");
  assert.ok(read("README.md").includes(`The video is read as what it holds, told by its own first bytes and never by its name: ${READS}.`), READS);
  const skill = read("skills", "easycaptionkit", "SKILL.md");
  for (const said of ["it is not a kind of video easycaptionkit reads, or it is cut short or damaged", "it is an HLS playlist", "it starts with an ID3v2 tag"]) assert.ok(skill.includes(`"${said}`), said);
});

test("a folder, an empty file, a named pipe and a device given as the video are refused as what they are, without waiting for one, by both commands, and leave no folder", { skip: standIns }, () => {
  const folder = at("a folder.mp4");
  const empty = at("empty.mp4");
  const pipe = at("pipe.mp4");
  fs.mkdirSync(folder);
  fs.writeFileSync(empty, "");
  assert.equal(spawnSync("mkfifo", [pipe]).status, 0);
  const save = "and easycaptionkit reads the video from a file: save what it gives to one";
  for (const [file, why] of [[folder, `${folder} is a folder, not a video`], [empty, `Cannot read ${empty}: it is empty`], [pipe, `Cannot read ${pipe}: it is a named pipe, ${save}`], ["/dev/null", `Cannot read /dev/null: it is a device, ${save}`]]) {
    for (const start of [subtitles, caption]) {
      const { env, starts } = logged();
      const r = start(file, "no-file", { env, timeout: 30_000, killSignal: "SIGKILL" });
      assert.equal(r.status, 1, `${r.signal} ${r.stderr}`);
      assert.equal(r.stderr, `easycaptionkit: ${why}\n`);
      assert.ok(!fs.existsSync(at("no-file")));
      assert.ok(!starts().some((words) => words.includes(file)), `${file} was given to ffprobe or ffmpeg`);
    }
  }
});

test("a file of each kind whose encoder this ffmpeg has is read as its own kind under any name, with its size and its length", { skip }, async () => {
  const bins = await ready();
  const picture = ["-f", "lavfi", "-i", "testsrc2=s=320x240:r=25:d=2"];
  const kinds = [
    ["matroska", "a.mkv", "mpeg4"], ["matroska", "a.webm", "libvpx"], ["avi", "a.avi", "mpeg4"], ["asf", "a.wmv", "wmv2"], ["flv", "a.flv", "flv"], ["ogg", "a.ogv", "libtheora"], ["ivf", "a.ivf", "libvpx"],
    ["yuv4mpegpipe", "a.y4m", "wrapped_avframe"], ["nut", "a.nut", "mpeg4"], ["rm", "a.rm", "rv10"], ["swf", "a.swf", "flv"], ["wtv", "a.wtv", "mpeg2video"], ["gif", "a.gif", "gif"], ["apng", "a.apng", "apng", ["-f", "apng"]],
    ["mov", "a.mov", "mpeg4"], ["mov", "a.mp4", "libx264", ["-pix_fmt", "yuv420p"]], ["mov", "a.3gp", "mpeg4"], ["mov", "fragments.mp4", "mpeg4", ["-movflags", "frag_keyframe+empty_moov"]], ["mpegts", "a.ts", "mpeg2video"], ["mpegts", "a.m2ts", "mpeg2video"], ["mpeg", "a.mpg", "mpeg1video"],
    ["mpegvideo", "a.m2v", "mpeg2video", ["-f", "mpeg2video"]], ["m4v", "a.m4v", "mpeg4", ["-f", "m4v"]], ["mxf", "a.mxf", "mpeg2video"], ["jpeg_pipe", "a.mjpeg", "mjpeg", ["-f", "mjpeg"]], ["mpjpeg", "a.mjpg", "mjpeg", ["-f", "mpjpeg"]],
    ...(demuxers.has("webp_anim") ? [["webp_anim", "a.webp", "libwebp_anim"]] : []),
  ];
  const read = new Set();
  for (const [format, name, codec, more = []] of kinds) {
    if (!encoders.has(codec)) continue;
    const file = at(`kind of ${name}`);
    ffmpeg([...picture, "-c:v", codec, ...more, file]);
    // Under a name that says nothing of it.
    const named = at(`kind ${read.size}.txt`);
    fs.renameSync(file, named);
    assert.deepEqual(tell(named), { format, skip: 0 }, name);
    const v = await readVideo(named, bins);
    assert.deepEqual([v.format, v.width, v.height, Math.abs(v.frames - 50) <= 1], [format, 320, 240, true], `${name}: ${v.frames} frames`);
    assert.ok(Math.abs(v.duration - 2) < 0.35, `${name}: ${v.duration} s`);
    read.add(format);
  }
  for (const format of ["matroska", "avi", "mov", "mpegts", "mpeg", "gif", "jpeg_pipe"]) assert.ok(read.has(format), [...read].join(" "));
});

test("a video behind an ID3v2 tag, or two, one of them longer than ffmpeg 9 looks past, is captioned as without it, on every ffmpeg", { skip }, function () {
  const bare = {};
  for (const [name, codec] of [["tagged.avi", "mpeg4"], ["tagged.mkv", "mpeg4"], ["tagged.ts", "mpeg2video"], ["tagged.ogv", "libtheora"]]) {
    if (!encoders.has(codec)) continue;
    const plain = at(`bare ${name}`);
    ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=320x240:r=25:d=1", "-f", "lavfi", "-i", "sine=d=1", "-c:v", codec, ...(name === "tagged.ogv" ? ["-an"] : ["-c:a", "mp2"]), plain]);
    const tagged = at(name);
    fs.writeFileSync(tagged, Buffer.concat([id3("one", true), id3("a cover ".repeat(10_000)), fs.readFileSync(plain)]));
    const [without, behind] = [plain, tagged].map((file, i) => {
      const r = subtitles(file, `tagged-${i}-${name}`);
      assert.equal(r.status, 0, `${name}: ${r.stderr}`);
      const { file: _, from, ...facts } = JSON.parse(r.stdout).video;
      return facts;
    });
    assert.equal(without.frames, 25, name);
    assert.deepEqual(behind, without, name);
    bare[name] = [plain, tagged];
  }
  if (!libass) return;
  const [without, behind] = bare["tagged.avi"].map((file, i) => {
    const r = caption(file, `tagged-caption-${i}`);
    assert.equal(r.status, 0, r.stderr);
    return packets(path.join(at(`tagged-caption-${i}`), "captioned.mp4"));
  });
  assert.ok(without.length >= 25);
  assert.deepEqual(behind, without);
});

test("a recording begun in its middle is read from there on: an MPEG-TS behind a recorder's head as without it, and an MPEG-PS, a DV, an MPEG-2 and an MPEG-4 stream cut at a byte from their next packet, frame or header on", { skip }, async () => {
  const bins = await ready();
  const made = (name, args, size = "320x240") => {
    ffmpeg(["-f", "lavfi", "-i", `testsrc2=s=${size}:r=25:d=4`, ...args, at(name)]);
    return fs.readFileSync(at(name));
  };
  const read = async (name, ...parts) => {
    if (parts.length) fs.writeFileSync(at(name), Buffer.concat(parts));
    const { width, height, duration, frames: count } = await readVideo(at(name), bins);
    return { width, height, duration, count };
  };
  const ts = made("middle.ts", ["-c:v", "mpeg2video"]);
  const bare = await read("middle.ts");
  assert.ok(bare.width === 320 && bare.duration > 3.9, JSON.stringify(bare));
  assert.deepEqual(await read("middle junk.ts", junk(3760), ts), bare);
  const ps = made("middle.mpg", ["-c:v", "mpeg1video", "-g", "12", "-f", "mpeg"]);
  const cut = await read("middle cut.mpg", ps.subarray(Math.floor(ps.length / 4) + 5));
  assert.ok(cut.width === 320 && cut.duration > 2 && cut.duration < 3.95, JSON.stringify(cut));
  for (const [name, codec, args, size] of [["middle.dv", "dvvideo", ["-pix_fmt", "yuv420p"], "720x576"], ["middle.m2v", "mpeg2video", ["-g", "12", "-f", "mpeg2video"]], ["middle.m4v", "mpeg4", ["-g", "12", "-f", "m4v"]]]) {
    const body = made(name, ["-c:v", codec, ...args], size);
    const whole = await read(name);
    // In the 27th of a DV's 100 frames, a third of the way in, and in one of
    // the first pictures of the others, which take the most bytes.
    const rest = await read(`cut ${name}`, body.subarray(Math.floor(body.length * 0.2633)));
    assert.deepEqual([rest.width, rest.height], [whole.width, whole.height], name);
    assert.ok(whole.count >= 99 && rest.count >= 60 && rest.count < whole.count, `${name}: ${JSON.stringify([whole, rest])}`);
  }
});

test("a Video CD's file, whose sectors stand between the packets, is read as the film on it, whole or cut in its middle, and so is a MOV that holds an MPEG-PS as its one track", { skip }, async () => {
  const bins = await ready();
  const film = at("disc.mpg");
  ffmpeg(["-f", "lavfi", "-i", "testsrc2=s=352x288:r=25:d=4", "-f", "lavfi", "-i", "sine=d=4:r=44100", "-target", "pal-vcd", film]);
  const ps = fs.readFileSync(film);
  const read = async (name, body) => {
    if (body) fs.writeFileSync(at(name), body);
    const { width, height, duration, frames: count, audio } = await readVideo(at(name), bins);
    return { width, height, duration, count, sound: audio.length };
  };
  const bare = await read("disc.mpg");
  assert.deepEqual([bare.width, bare.height, bare.count, bare.sound], [352, 288, 100, 1]);
  const riff = latin("RIFF\0\0\0\0CDXAfmt \x10\0\0\0\0\0\0\0\x11\x11XA\0\0\0\0\0\0data\0\0\0\0");
  // The 30 empty sectors a disc's track starts with come to 70 KB.
  assert.deepEqual(await read("AVSEQ01.DAT", Buffer.concat([riff, sectors(ps, 30)])), bare);
  assert.deepEqual(await read("wrapped.mov", packed(ps)), bare);
  const disc = sectors(ps);
  const cut = await read("cut.dat", disc.subarray(Math.floor(disc.length / 4) + 5));
  assert.ok(cut.width === 352 && cut.sound === 1 && cut.count >= 55 && cut.count < 80, JSON.stringify(cut));
});

test("a sound or a still picture given as the video is said to be one, whatever it is called, and an animated WebP this ffmpeg has no demuxer for is refused in words", { skip }, () => {
  const tone = ["-f", "lavfi", "-i", "sine=d=1"];
  for (const [i, [name, codec, more = []]] of [["s.wav", "pcm_s16le"], ["s.mp3", "libmp3lame"], ["s.flac", "flac"], ["s.aac", "aac"], ["s.m4a", "aac"], ["s.ac3", "ac3"], ["s.aiff", "pcm_s16be"], ["s.dts", "dca", ["-strict", "-2"]]].entries()) {
    if (!encoders.has(codec)) continue;
    ffmpeg([...tone, "-c:a", codec, ...more, at(name)]);
    const file = at(`sound ${i}.mp4`);
    fs.renameSync(at(name), file);
    const r = subtitles(file, "sound-out");
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, /has no video stream, only sound/, name);
  }
  for (const [i, [name, codec]] of [["p.png", "png"], ["p.jpg", "mjpeg"], ["p.bmp", "bmp"], ["p.tiff", "tiff"], ["p.webp", "libwebp"]].entries()) {
    if (!encoders.has(codec)) continue;
    ffmpeg(["-f", "lavfi", "-i", "color=c=navy:s=320x240", "-frames:v", "1", "-c:v", codec, "-f", "image2", "-update", "1", at(name)]);
    const file = at(`picture ${i}.mp4`);
    fs.renameSync(at(name), file);
    const r = subtitles(file, "picture-out");
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stderr, `easycaptionkit: ${file} is a still picture, not a video\n`, name);
  }
  // A phone's HDR photo is two JPEGs, the second one smaller, whatever its
  // name.
  const [photo, gain] = ["320x240", "80x60"].map((size) => {
    ffmpeg(["-f", "lavfi", "-i", `color=c=navy:s=${size}`, "-frames:v", "1", "-c:v", "mjpeg", "-f", "image2", "-update", "1", at("part.jpg")]);
    return fs.readFileSync(at("part.jpg"));
  });
  for (const name of ["hdr.jpg", "hdr.mp4"]) {
    fs.writeFileSync(at(name), Buffer.concat([photo, gain]));
    const r = subtitles(at(name), "photo-out");
    assert.equal(r.status, 1, r.stderr);
    assert.equal(r.stderr, `easycaptionkit: ${at(name)} is a photo that holds 2 pictures, as a phone's HDR photo or one with a preview in it does, not a video\n`);
  }
  // No other is told so, whatever its name has ffprobe print.
  if (process.platform !== "win32") {
    const cut = at("cut\nUnknown input format.mp4");
    fs.writeFileSync(cut, Buffer.concat([box("ftyp", latin("isom\0\0\0\0")), box("mdat", Buffer.alloc(4000, 0x11))]));
    const r = subtitles(cut, "cut-out");
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, /Unknown input format\.mp4: ffmpeg does not know it as a video, or it is cut short\n$/);
  }
  if (demuxers.has("webp_anim")) return;
  const moving = at("moving.webp");
  fs.writeFileSync(moving, vp8x(0x02));
  const r = subtitles(moving, "moving-out");
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stderr, `easycaptionkit: Cannot read ${moving}: this ffmpeg cannot read a file of its kind: it has no webp_anim demuxer, as ffmpeg 9 has. Turn it into an MP4 first\n`);
});

test("a video whose name reads as a numbered series of pictures, as a pattern of names or as one plane of three is captioned as the file it is, and nothing beside it is read", { skip: standIns }, () => {
  const folder = at("pattern-names");
  fs.mkdirSync(folder);
  for (const name of ["v0.png", "v1.png"]) ffmpeg(["-f", "lavfi", "-i", "color=red:s=640x360", "-frames:v", "1", "-f", "image2", "-update", "1", path.join(folder, name)]);
  for (const name of ["v.U", "v.V"]) fs.writeFileSync(path.join(folder, name), Buffer.alloc(720 * 576));
  const film = video({ width: 320, height: 240, seconds: 1 });
  const facts = (r) => {
    assert.equal(r.status, 0, r.stderr);
    const { file, from, ...rest } = JSON.parse(r.stdout).video;
    return rest;
  };
  const plain = facts(subtitles(film, "pattern-plain"));
  assert.deepEqual([plain.width, plain.height, plain.frames], [320, 240, 30]);
  if (libass) facts(caption(film, "pattern-plain-caption"));
  for (const [i, name] of ["v%d.png", "v%*.png", "v.Y"].entries()) {
    fs.copyFileSync(film, path.join(folder, name));
    assert.deepEqual(facts(subtitles(name, `pattern-${i}`, { cwd: folder })), plain, name);
    if (libass) {
      facts(caption(name, `pattern-caption-${i}`, { cwd: folder }));
      assert.deepEqual(packets(path.join(at(`pattern-caption-${i}`), "captioned.mp4")), packets(path.join(at("pattern-plain-caption"), "captioned.mp4")), name);
    }
    fs.rmSync(path.join(folder, name));
  }
});

// Lists of other files, each naming `other`, and what a refusal calls it.
const lists = (other) => [
  ["an HLS playlist", `#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:8\n#EXT-X-MEDIA-SEQUENCE:0\n#EXTINF:2,\n${other}\n#EXT-X-ENDLIST\n`],
  ["an ffconcat list", `ffconcat version 1.0\nfile ${other}\n`],
  ["a DASH manifest", `<?xml version="1.0"?>\n<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" profiles="urn:mpeg:dash:profile:isoff-on-demand:2011" type="static" mediaPresentationDuration="PT2S" minBufferTime="PT1S">\n<Period><AdaptationSet mimeType="video/mp4"><Representation id="a" bandwidth="128000" codecs="avc1.42c01e" width="320" height="240"><BaseURL>${other}</BaseURL></Representation></AdaptationSet></Period>\n</MPD>\n`],
  ["an IMF composition", '<?xml version="1.0"?>\n<CompositionPlaylist xmlns="http://www.smpte-ra.org/schemas/2067-3/2016"></CompositionPlaylist>\n'],
  ["an SDP description", "v=0\no=- 0 0 IN IP4 127.0.0.1\ns=x\nc=IN IP4 127.0.0.1\nt=0 0\nm=video 5004 RTP/AVP 96\n"],
  ["a VobSub index", "# VobSub index file, v7 (do not modify this line!)\nsize: 720x576\n"],
  // ffmpeg looks for a mark in as much text as this.
  ["a DASH manifest", `<?xml version="1.0"?>\n<!--${"x".repeat(1000 * 1024)}-->\n<MPD></MPD>\n`],
];

test("a playlist, a manifest or any other list of files, whatever it is called and behind an ID3v2 tag too, is refused by both commands before ffprobe or ffmpeg is given it, so the files it names are never opened", { skip: standIns }, () => {
  const folder = at("lists");
  fs.mkdirSync(folder);
  const other = "another-film.ts";
  ffmpeg(["-i", video({ width: 320, height: 240, seconds: 2 }), "-c", "copy", "-f", "mpegts", path.join(folder, other)]);
  const why = (what) => `it is ${what}, ${what === "an SDP description" ? "which has ffmpeg wait for a stream from the network" : "a list of other files for ffmpeg to open"}, and easycaptionkit reads video files: give it the video itself`;
  const { env, starts } = logged();
  const list = path.join(folder, "talk.mp4");
  for (const [what, text] of lists(other)) {
    for (const tags of [[], [id3()]]) {
      fs.writeFileSync(list, Buffer.concat([...tags, Buffer.from(text)]));
      for (const start of [subtitles, caption]) {
        const r = start(list, "list-out", { env });
        assert.equal(r.status, 1, `${what}: ${r.stdout}${r.stderr}`);
        assert.equal(r.stderr, `easycaptionkit: Cannot read ${list}: ${why(what)}\n`);
        assert.ok(!fs.existsSync(at("list-out")));
      }
    }
  }
  const given = starts().flat();
  assert.ok(given.length > 0);
  for (const name of ["talk.mp4", other]) assert.ok(!given.some((word) => word.includes(name)), `${name} was given to ffprobe or ffmpeg`);
});

test("a list of files put in the video's place after the first look at it is read as the kind the video was told as, by ffprobe and by the ffmpeg that writes captioned.mp4, so neither reads what it names, and the refusal says that the file changed", { skip: standIns }, async () => {
  const folder = at("swapped");
  fs.mkdirSync(folder);
  ffmpeg(["-i", video({ width: 320, height: 240, seconds: 2 }), "-c", "copy", "-f", "mpegts", path.join(folder, "another-film.ts")]);
  const list = path.join(folder, "list.txt");
  fs.writeFileSync(list, lists("another-film.ts")[1][1]);
  const film = path.join(folder, "talk.mp4");
  // The program itself after that, with the exit code it ended with: 0 where it
  // read the film the list names.
  const ended = path.join(folder, "ended");
  const swap = (name) => `cp -f ${sq(list)} ${sq(film)}; ${sq(which(name))} "$@"; code=$?; echo $code > ${sq(ended)}; exit $code`;
  const changed = `easycaptionkit: Cannot read ${film}: it changed while the run worked. Run it again once nothing writes to it\n`;
  const failed = () => {
    assert.match(fs.readFileSync(ended, "utf8"), /^[1-9]\d*\n$/);
    fs.rmSync(ended);
  };
  fs.copyFileSync(video({ width: 320, height: 240, seconds: 1 }), film);
  const probed = subtitles(film, "swapped-probe", { env: logged({ on: "-show_format", first: swap("ffprobe") }).env });
  assert.equal(probed.status, 1, probed.stdout);
  assert.equal(probed.stderr, changed);
  failed();
  // And by the ffprobe that reads its frames' times.
  const times = "packet=stream_index,pts_time,dts_time,duration_time,flags";
  fs.copyFileSync(video({ width: 320, height: 240, seconds: 1 }), film);
  const read = subtitles(film, "swapped-times", { env: logged({ on: times, first: swap("ffprobe") }).env });
  assert.equal(read.status, 1, read.stdout);
  assert.equal(read.stderr, changed);
  failed();
  // One put there before that ffprobe starts is given to none.
  fs.copyFileSync(video({ width: 320, height: 240, seconds: 1 }), film);
  const { env, starts } = logged();
  const bins = { ffprobe: env.FFPROBE_PATH };
  keepGiven(film);
  try {
    const v = await probe(film, bins);
    fs.copyFileSync(list, film);
    await assert.rejects(timesOf(v, bins), { message: changed.slice("easycaptionkit: ".length, -1) });
  } finally {
    forgetGiven();
  }
  assert.ok(starts().length > 0 && !starts().flat().includes(times), "no ffprobe is started on the list");
  if (!libass) return;
  fs.copyFileSync(video({ width: 320, height: 240, seconds: 1 }), film);
  const burned = caption(film, "swapped-burn", { env: logged({ on: "-progress", first: swap("ffmpeg") }).env });
  assert.equal(burned.status, 1, burned.stdout);
  assert.ok(burned.stderr.endsWith(changed), burned.stderr);
  failed();
  assert.ok(!fs.existsSync(at("swapped-burn")));
});

test("every start of ffprobe and ffmpeg that opens a file names its format, in a caption drawn by Chrome and by libass and in a subtitles run", { skip: standIns }, () => {
  const film = video({ width: 320, height: 240, seconds: 2 });
  const tagged = at("named by format.mp4");
  ffmpeg(["-i", film, "-c", "copy", "-f", "matroska", at("named by format.mkv")]);
  fs.writeFileSync(tagged, Buffer.concat([id3(), fs.readFileSync(at("named by format.mkv"))]));
  const { env, starts } = logged();
  const runs = [subtitles(tagged, "format-subtitles", { env })];
  if (libass) runs.push(caption(tagged, "format-libass", { env }));
  if (findChrome()) runs.push(run([film, "--words", words(), "--for", "square,tiktok", "--out", at("format-chrome")], { env }));
  for (const r of runs) assert.equal(r.status, 0, r.stderr);
  const formats = new Set();
  for (const start of starts()) {
    // An input's own options stand between the input before it and its -i.
    let from = 1;
    for (const [i, word] of start.entries()) {
      if (word !== "-i") continue;
      const own = start.slice(from, i);
      from = i + 2;
      assert.ok(own.includes("-f"), `no format is named before ${start[i + 1]}: ${start.join(" ")}`);
      formats.add(own[own.indexOf("-f") + 1]);
      if (start[i + 1] === tagged) assert.deepEqual(own.slice(-4), ["-skip_initial_bytes", String(id3().length), "-f", "matroska"]);
    }
    // Every ffprobe that reads a file reads it as an input given with -i.
    if (start[0] === "ffprobe" && start.some((word) => word.startsWith("-show"))) assert.ok(start.includes("-i"), start.join(" "));
  }
  for (const format of ["matroska", ...(libass || findChrome() ? ["mov"] : []), ...(findChrome() ? ["apng"] : []), ...(libass ? ["lavfi"] : [])]) assert.ok(formats.has(format), [...formats].join(" "));
});

// An ID3v2 tag gives its size in bytes of seven bits. Some writers give it as
// a plain number: what ffmpeg then takes for the tag ends in it, or is no tag
// at all, and what it reads next is the rest of the tag, its cover mostly.
test("an MP3 or an AAC behind an ID3v2 tag whose size is written as a plain number is told as one, with its sound read from the tag's end on, and nothing else is", () => {
  const mp3 = frames([0xff, 0xfb, 0x90, 0x00], 417);
  const aac = frames([0xff, 0xf1, 0x50, 0x80, 0x10, 0x1f, 0xfc], 128);
  const tag = (length, size = u32(length)) => Buffer.concat([latin("ID3\x04\0\0"), size, latin("APIC"), junk(length - 4)]);
  const told = (name, ...parts) => {
    const file = at(`plain-tag-${name}`);
    fs.writeFileSync(file, Buffer.concat(parts));
    try {
      return tell(file);
    } catch (err) {
      assert.equal(err.message, none(file).message);
      return null;
    }
  };
  // The size of the first has a byte past 127, which no size of seven bits
  // has, and that of the second none, so it reads as one of 42,224 too. Both
  // covers hold more than the 64 KiB in which such frames are looked for.
  const [odd, even] = [0x249f4, 0x24970];
  for (const length of [odd, even, 200, 300, 1000]) {
    assert.deepEqual(told(`${length}.mp3`, tag(length), mp3), { format: "mp3", skip: 10 + length }, String(length));
    assert.deepEqual(told(`${length}.aac`, tag(length), aac), { format: "aac", skip: 10 + length }, String(length));
  }
  // Some taggers counted the tag's own ten bytes in that number, and an empty
  // tag of another's can follow: ffmpeg reads both, and either was told as none.
  for (const [i, before] of [tag(120_000, u32(120_010)), Buffer.concat([tag(120_000), latin("ID3\x03\0\0\0\0\0\0")])].entries()) {
    assert.deepEqual(told(`own-${i}.mp3`, before, mp3), { format: "mp3", skip: before.length }, String(i));
    assert.deepEqual(told(`own-${i}.aac`, before, aac), { format: "aac", skip: before.length }, String(i));
  }
  // Sound that starts anywhere but at the tag's end, a tag as long as the file
  // or longer, and another kind behind such a tag are none.
  for (const length of [odd, even]) {
    assert.equal(told("late.mp3", tag(length), junk(20), mp3), null);
    assert.equal(told("whole.mp3", tag(length)), null);
    assert.equal(told("longer.mp3", tag(length, u32(length + 9000)), mp3), null);
    assert.equal(told("other.mkv", tag(length), ebml("matroska"), junk(400)), null);
  }
});

test("ffmpeg's words are read without its colors, whatever the environment asks for", { skip }, async () => {
  const { run: start } = require("../skills/easycaptionkit/scripts/lib/ffmpeg");
  const names = ["AV_LOG_FORCE_COLOR", "AV_LOG_FORCE_256COLOR", "TERM"];
  const was = names.map((name) => process.env[name]);
  try {
    for (const [i, value] of ["1", "1", "xterm-256color"].entries()) process.env[names[i]] = value;
    const r = await start(which("ffprobe"), ["-v", "error", "-f", "nosuchkind", "-i", "x"]);
    assert.match(r.stderr, /^Unknown input format: /);
  } finally {
    names.forEach((name, i) => {
      if (was[i] === undefined) delete process.env[name];
      else process.env[name] = was[i];
    });
  }
});
