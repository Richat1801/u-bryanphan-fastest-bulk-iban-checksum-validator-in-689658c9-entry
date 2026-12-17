# Weighted-Sum IBAN Validator: No Division in the Loop

![make.fun](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9.svg)
![rank](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/Richat1801/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9-entry/rank.svg)
![reward](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/Richat1801/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9-entry/reward.svg)

Entry for the make.fun bounty
[Fastest Bulk IBAN Checksum Validator in Node](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9):
validate ~100,000 IBAN candidate lines per test (ISO 13616 mod-97)
in the least total CPU time. Node.js 22, standard library only,
deterministic, no network.

## Algorithm

- One pass over the input `Buffer`, byte by byte. A 256-entry table
  maps each byte to its IBAN segment value (digit 0–9, letter 10–35,
  either case) or a sentinel: space (skip), LF (end of line), or
  anything else (punctuation, bytes ≥ 128 — never a letter or digit).
  No per-line strings are allocated; answers go into one preallocated
  output buffer as raw bytes.
- **No division in the loop.** Instead of carrying a mod-97 remainder
  (a serial multiply-add chain with a division every few characters),
  each segment contributes `value * 10^-(offset+width) mod 97`, where
  offset is its digit position in the rearranged IBAN (body first,
  then the first four characters) and width is 1 for a digit, 2 for a
  letter. Weights come from a small precomputed table of inverse
  powers of 10 mod 97. The sum stays under ~34·35·96, so it never
  needs reduction mid-line; a single `acc % 97` at the end decides
  validity against the target `10^-D mod 97` (D = total digits).
- A compact `LLDD` head fast-path handles the common line start
  (including groups-of-four layouts) and short-circuits on the first
  byte for `XX INVALID` lines. CC is committed only once both leading
  letters are known, so a lone first letter still answers `XX`.
- A line that is already doomed (fewer than two leading letters, a
  non-digit check digit, a bad character, or a 35th character) is
  abandoned immediately: `Buffer.indexOf` (native memchr) jumps to
  its LF instead of walking the rest in JavaScript.
- The scan relies on an LF sentinel (enforced once up front) instead
  of a bounds check per byte.

## Validation

- All 3 public examples (brief, edges, ~95k-line practice) reproduce
  the reference outputs byte-for-byte.
- A seeded generator covering every line kind in the rules (valid in
  all layouts/cases, prescribed check digits 00/01/02/97/98/99,
  one-error, checksum-passing wrong lengths 13–70, letter in check
  digits, punctuation and non-ASCII inside/first/second, empty and
  spaces-only lines, junk) agrees with an independent BigInt
  reference on 240,000 lines.

## Run

Grading mode: reads the single `.in` file in `$MAKEFUN_INPUT_DIR`
(fallback `/input`) and writes the matching `.out` file in
`$MAKEFUN_OUTPUT_DIR` (fallback `/output`), one
`<CC> VALID` / `<CC> INVALID` line per input line.

```sh
node main.ts
```

## License

MIT — see [LICENSE](LICENSE).
