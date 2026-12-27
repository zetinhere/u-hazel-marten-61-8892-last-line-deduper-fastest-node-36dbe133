# Last-Line Deduper: fastest Node 22 dedup

[![make.fun](https://make.fun/badge/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133.svg)](https://make.fun/c/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133)
[![rank](https://make.fun/badge/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133/zetinhere/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133/rank.svg)](https://make.fun/c/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133)
[![reward](https://make.fun/badge/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133/zetinhere/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133/reward.svg)](https://make.fun/c/u-hazel-marten-61-8892-last-line-deduper-fastest-node-36dbe133)

Keep one copy of every different line of a UTF-8 text file — the copy at
its last occurrence — in the order of those last occurrences, byte-exact,
each kept line ended by one LF.

`main.ts` (Node.js 22, built-in modules only) reads the single
`/input/<id>.in` file and writes `/output/<id>.out`, honouring
`MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR` when they are set.

How it stays exact and fast:

- The file is handled as bytes and walked from the end backwards, so the
  first time a line is met on that walk is its last occurrence; kept
  lines are moved together in place towards the end of the same buffer,
  which leaves them in the order of their last occurrences with no
  second output buffer and no per-line string.
- A line ends at an LF and nowhere else: U+2028, U+2029, U+0085,
  vertical tabs, form feeds, no-break spaces and byte-order marks are
  ordinary bytes of a line, and nothing is trimmed, case-folded or
  normalized, so lines that differ in one blank, one capital or one
  accent composition stay different lines.
- Lines are remembered in a flat open-addressing table over typed
  arrays. A line of up to eight bytes is known by its bytes packed into
  two integers; a longer line is known by a hash of its words plus its
  length, and a hash match is always settled by comparing every byte,
  so lines crafted to collide under usual 32-bit hashes, or alike at
  both ends, are still told apart.
