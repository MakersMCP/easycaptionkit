"use strict";

// The captions' colors as the video stores them. Chrome and libass draw a color as
// sRGB has it, and a video in HDR, as phones film by themselves, or in the wider
// colors of Display P3 or BT.2020 shows the same three numbers as another, stronger
// color: a brand's orange, #ff5a1f, was a deep red on an iPhone's HDR video. So
// what is laid over such a video goes through a table of colors first, ffmpeg's
// lut3d, or is given to libass in the video's own numbers.
//
// On HDR the captions' white is the one ITU-R BT.2408 gives for graphics, 203 cd/m2,
// 75% of the signal for HLG and 58% for PQ, where theirs would be the brightest white
// the screen can show. HLG's signal is the one that a screen of 1000 cd/m2, the one
// BT.2408 reckons with, shows as that light (BT.2100, a gamma of 1.2).
//
// The kinds are hdr.js's, by the names kindOf() gives them.

const { lightOf } = require("./hdr");

const GRAPHICS = 203;
const SCREEN = 1000;
const GAMMA = 1.2;

// BT.709's red, green and blue light in BT.2020's and in Display P3's. Both hold
// every color BT.709 has, so no value falls under 0 or over 1.
const FROM_709 = {
  bt2020: [
    [0.627404, 0.329283, 0.043313],
    [0.069097, 0.91954, 0.011362],
    [0.016391, 0.088013, 0.895595],
  ],
  p3: [
    [0.822462, 0.177538, 0],
    [0.033194, 0.966806, 0],
    [0.017083, 0.072397, 0.91052],
  ],
};

// The value stored for a light, 1 being the captions' white: for HLG that of the scene
// behind it, which the color's own luminance decides.
const VALUE = {
  srgb: (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055),
  hlg: (x, luma) => {
    const screen = GRAPHICS / SCREEN;
    const scene = luma > 0 ? x * screen * (luma * screen) ** (1 / GAMMA - 1) : 0;
    return scene <= 1 / 12 ? Math.sqrt(3 * scene) : 0.17883277 * Math.log(12 * scene - 0.28466892) + 0.55991073;
  },
  pq: (x) => {
    const y = ((x * GRAPHICS) / 10000) ** 0.1593017578125;
    return ((0.8359375 + 18.8515625 * y) / (1 + 18.6875 * y)) ** 78.84375;
  },
};

// A color of sRGB's, three values from 0 to 1, as a video of this kind stores it.
function asStored(kind, rgb) {
  const [r, g, b] = rgb.map(lightOf("p3"));
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const value = VALUE[/^(?:hlg|pq)/.exec(kind) || "srgb"];
  return FROM_709[/p3$/.test(kind) ? "p3" : "bt2020"].map((m) => value(m[0] * r + m[1] * g + m[2] * b, luma));
}

// The same of a color as text, #rrggbb.
const hexStored = (kind, hex) => `#${asStored(kind, [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)).map((v) => Math.round(255 * v).toString(16).padStart(2, "0")).join("")}`;

// The table lut3d reads (.cube): what each of POINTS values of red, green and blue
// comes to with each other, red the fastest. Between its points a color comes out
// within half a step of 255 of what the formula gives, near black apart.
const POINTS = 33;
function storedTable(kind) {
  const at = Array.from({ length: POINTS }, (_, i) => i / (POINTS - 1));
  const rows = [`LUT_3D_SIZE ${POINTS}`];
  for (const b of at) for (const g of at) for (const r of at) rows.push(asStored(kind, [r, g, b]).map((v) => v.toFixed(6)).join(" "));
  return `${rows.join("\n")}\n`;
}

// The filter that turns drawn captions into a video's of this kind. The table is a
// file of the folder ffmpeg runs in, `storedName(kind)` there, which the caller
// writes: ffmpeg opens it by that bare name.
const storedName = (kind) => `captions-${kind}.cube`;
const toStored = (kind) => `lut3d=file=${storedName(kind)}:interp=tetrahedral`;

module.exports = { asStored, hexStored, storedTable, storedName, toStored };
