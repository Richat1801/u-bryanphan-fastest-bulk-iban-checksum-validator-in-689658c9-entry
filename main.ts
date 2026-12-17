// Fastest Bulk IBAN Checksum Validator (make.fun bounty).
//
// One pass over the input Buffer, byte by byte. A 256-entry table maps
// each byte to its IBAN segment value (digit 0-9, letter 10-35, either
// case), or to a sentinel: -2 space (skip), -3 LF (end of line),
// -1 anything else (punctuation, bytes >= 128, ...). No per-line
// strings are allocated; answers are written into one preallocated
// output buffer.
//
// The checksum is the ISO 13616 mod-97 of the rearranged IBAN (first
// four characters moved to the end). Instead of carrying a remainder
// (a serial multiply-add chain with a division every few characters),
// each segment contributes value * 10^-(offset+width) mod 97, where
// offset is its digit position in the rearranged number: body
// characters first, then the first four characters. The weighted sum
// stays under ~34 * 35 * 96, so no reduction is needed inside the
// loop at all; one mod 97 at the end of the line decides validity
// (the sum must equal 10^-D mod 97, D = total digit count).
//
// A line that is already doomed (fewer than two leading letters, a
// non-digit in the check digits, a bad character, or a 35th character)
// is abandoned at once: Buffer.indexOf (native memchr) jumps straight
// to its LF instead of walking the rest in JavaScript.

import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';

// Byte -> segment value / sentinel.
const VAL = new Int8Array(256).fill(-1);
for (let d = 0; d < 10; d++) VAL[48 + d] = d; // '0'-'9'
for (let c = 0; c < 26; c++) {
  VAL[65 + c] = 10 + c; // 'A'-'Z'
  VAL[97 + c] = 10 + c; // 'a'-'z'
}
VAL[32] = -2; // space: stripped wherever it appears
VAL[10] = -3; // LF: end of line

// invPow[t] = 10^-t mod 97 (10^-1 mod 97 = 68, since 680 = 7*97 + 1).
// W[j] = invPow[j + 1]: a digit at digit-offset k weighs W[k], a
// letter (two digits) at offset k weighs W[k + 1]. Offsets stay
// below 2*30 + 6 = 66 for any line that can still be valid.
const invPow = new Int32Array(80);
invPow[0] = 1;
for (let t = 1; t < 80; t++) invPow[t] = (invPow[t - 1] * 68) % 97;
const W = new Int32Array(80);
for (let j = 0; j < 80; j++) W[j] = invPow[j + 1];

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const names = readdirSync(inDir);
let inName = names[0];
for (let i = 0; i < names.length; i++) {
  if (names[i].endsWith('.in')) { inName = names[i]; break; }
}
let buf = readFileSync(inDir + '/' + inName);
// The brief guarantees a trailing LF; enforce it so the scan loops can
// rely on an LF sentinel instead of a bounds check per byte.
if (buf.length > 0 && buf[buf.length - 1] !== 10) {
  buf = Buffer.concat([buf, Buffer.from([10])]);
}
const n = buf.length;

// Output is at most 11 bytes per line and lines average far longer
// than that in the input, so 1.5x the input is ample; the buffer
// still grows on demand (checked once per line) for pathological
// inputs of mostly empty lines.
let out = Buffer.allocUnsafe(n + (n >> 1) + 64);
let o = 0;
let i = 0;

while (i < n) {
  // ---- head: first four non-space characters ----
  // pos = non-space characters seen; f0..f3 = their segment values.
  let pos = 0;
  let f0 = 0, f1 = 0, f2 = 0, f3 = 0;
  let cc0 = 88, cc1 = 88; // 'X', 'X' until two leading letters prove out
  let doomed = false; // answer already known to be INVALID
  let eol = false;

  // Fast path: compact LLDD head (also the head of a groups-of-four
  // line). Short-circuits on the first byte for XX lines.
  if (i + 3 < n) {
    const v0 = VAL[buf[i]];
    if (v0 >= 10) {
      const v1 = VAL[buf[i + 1]];
      if (v1 >= 10) {
        const v2 = VAL[buf[i + 2]];
        if (v2 >= 0 && v2 < 10) {
          const v3 = VAL[buf[i + 3]];
          if (v3 >= 0 && v3 < 10) {
            f0 = v0; f1 = v1; f2 = v2; f3 = v3;
            cc0 = v0 + 55; cc1 = v1 + 55;
            pos = 4;
            i += 4;
          }
        }
      }
    }
  }

  while (pos < 4) {
    const v = VAL[buf[i++]];
    if (v === -2) continue; // space
    if (v === -3) { eol = true; break; } // LF
    if (pos < 2) {
      if (v < 10) { doomed = true; break; } // not a letter: XX INVALID
      // Commit CC only once both leading letters are known; a lone
      // first letter still answers XX INVALID.
      if (pos === 0) f0 = v;
      else { f1 = v; cc0 = f0 + 55; cc1 = v + 55; }
    } else {
      if (v < 0 || v >= 10) { doomed = true; break; } // check digit not a digit
      if (pos === 2) f2 = v; else f3 = v;
    }
    pos++;
  }

  let valid = false;
  if (!doomed && !eol) {
    // ---- body: positions 4.. as a weighted sum (see header) ----
    // k = digit offset of the next segment in the rearranged number.
    let acc = 0;
    let k = 0;
    for (;;) {
      const v = VAL[buf[i++]];
      if (v >= 0) {
        pos++;
        if (pos > 34) { doomed = true; break; } // too long
        const w = v >= 10 ? 1 : 0; // letter takes two digits
        acc += v * W[k + w];
        k += w + 1;
      } else if (v === -2) {
        continue; // space
      } else if (v === -3) {
        eol = true;
        break;
      } else {
        doomed = true; // punctuation / non-ASCII inside
        break;
      }
    }
    if (!doomed && pos >= 15) {
      // First four characters go last in the rearrangement: f0 and f1
      // are letters (two digits each), f2 and f3 single digits, so
      // the total digit count is D = k + 6 and validity is
      // acc === 10^-D (mod 97).
      acc += f0 * invPow[k + 2] + f1 * invPow[k + 4]
           + f2 * invPow[k + 5] + f3 * invPow[k + 6];
      valid = acc % 97 === invPow[k + 6];
    }
  }

  if (!eol && i < n) {
    // Doomed (or over-long) line: jump natively to its LF and past it.
    // i may already sit just past the LF if the body loop consumed it;
    // that path sets eol, so here the LF is still ahead (or absent).
    const nl = buf.indexOf(10, i);
    i = nl === -1 ? n : nl + 1;
  }

  // ---- answer line ----
  if (o + 11 > out.length) {
    const bigger = Buffer.allocUnsafe(out.length * 2 + 64);
    out.copy(bigger, 0, 0, o);
    out = bigger;
  }
  out[o++] = cc0;
  out[o++] = cc1;
  out[o++] = 32; // ' '
  if (valid) {
    out[o++] = 86; out[o++] = 65; out[o++] = 76; out[o++] = 73; out[o++] = 68; // VALID
  } else {
    out[o++] = 73; out[o++] = 78; out[o++] = 86; out[o++] = 65;
    out[o++] = 76; out[o++] = 73; out[o++] = 68; // INVALID
  }
  out[o++] = 10;
}

const outName = inName.endsWith('.in') ? inName.slice(0, -3) + '.out' : inName + '.out';
try {
  writeFileSync(outDir + '/' + outName, out.subarray(0, o));
} catch (err) {
  if (err && err.code === 'ENOENT') {
    mkdirSync(outDir, { recursive: true });
    writeFileSync(outDir + '/' + outName, out.subarray(0, o));
  } else {
    throw err;
  }
}
