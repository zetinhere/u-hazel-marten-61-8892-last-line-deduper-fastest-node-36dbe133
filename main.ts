import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

// Keep one copy of every different line: the copy at its last occurrence,
// in the order of those last occurrences. The file is walked as bytes
// from the end backwards, so the first time a line is met on that walk
// is its last occurrence. Kept lines are moved together in place towards
// the end of the same buffer, which leaves them in the right order.
//
// A line ends at an LF and nowhere else; nothing is trimmed, folded or
// normalized. Lines of up to eight bytes are remembered by their bytes
// packed into two integers in a flat open-addressing table (no line
// holds a NUL, so zero padding cannot confuse two lengths). Longer
// lines are remembered by a hash of all their words plus their length,
// and a hash match is always settled by comparing every byte against
// the kept copy, so crafted hash collisions stay distinct lines.

const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const file = readdirSync(inputDir).pop() as string;
const buf = readFileSync(inputDir + '/' + file);
const n = buf.length;
const outPath = outputDir + '/' + file.slice(0, -2) + 'out';

if (n === 0) {
  writeFileSync(outPath, buf);
} else {
  // Estimate line counts from three sample windows, to size the tables
  // near the load where probing stays short without wasting cache.
  let estLines = n / 4;
  let shortShare = 0.8;
  let len3Share = 0;
  if (n > 65536) {
    let lines = 0;
    let short = 0;
    let len3 = 0;
    const win = 8192;
    for (const base of [0, (n >> 1) - (win >> 1), n - win]) {
      let len = -1;
      for (let j = base; j < base + win; j++) {
        if (buf[j] === 10) {
          if (len >= 0) {
            lines++;
            if (len <= 8) short++;
            if (len === 3) len3++;
          }
          len = 0;
        } else if (len >= 0) {
          len++;
        }
      }
    }
    if (lines > 0) {
      estLines = (lines * n) / (win * 3);
      shortShare = short / lines;
      len3Share = len3 / lines;
    }
  }

  if (estLines < 4 && buf.indexOf(10) === n - 1) {
    // A single line is its own answer.
    writeFileSync(outPath, buf);
  } else {
    const capFor = (est: number, min: number, max: number): number => {
      let cap = min;
      while (cap < max && cap < est * 0.65) cap <<= 1;
      return cap;
    };
    let capS = capFor(estLines * shortShare, 1024, 1 << 21);
    let capL = capFor(estLines * (1 - shortShare), 1024, 1 << 20);
    let maskS = capS - 1;
    let shiftS = 32 - Math.log2(capS);
    let maskL = capL - 1;
    let shiftL = 32 - Math.log2(capL);
    let tabS = new Int32Array(capS * 2); // keyA, keyB; keyA 0 = empty
    let tabL = new Int32Array(capL * 3); // hash, kept-copy position, len
    let countS = 0;
    let countL = 0;
    // Three-byte lines are common enough in some files to deserve a
    // direct-address table; in others its 16 MiB would only be zeroed
    // for nothing, so the sample decides.
    const seen3 = len3Share > 0.15 && estLines > 50000
      ? new Uint8Array(1 << 24)
      : null;

    const growS = (): void => {
      const old = tabS;
      capS <<= 1;
      maskS = capS - 1;
      shiftS--;
      tabS = new Int32Array(capS * 2);
      for (let o = 0; o < old.length; o += 2) {
        const keyA = old[o];
        if (keyA === 0) continue;
        const keyB = old[o + 1];
        let slot = Math.imul(keyA ^ keyB, 0x85ebca6b) >>> shiftS;
        while (tabS[slot * 2] !== 0) slot = (slot + 1) & maskS;
        tabS[slot * 2] = keyA;
        tabS[slot * 2 + 1] = keyB;
      }
    };
    const growL = (): void => {
      const old = tabL;
      capL <<= 1;
      maskL = capL - 1;
      shiftL--;
      tabL = new Int32Array(capL * 3);
      for (let o = 0; o < old.length; o += 3) {
        if (old[o + 2] === 0) continue;
        let slot = old[o] >>> shiftL;
        while (tabL[slot * 3 + 2] !== 0) slot = (slot + 1) & maskL;
        tabL[slot * 3] = old[o];
        tabL[slot * 3 + 1] = old[o + 1];
        tabL[slot * 3 + 2] = old[o + 2];
      }
    };

    let wp = n; // kept lines fill buf[wp..n], in final order
    let end = n - 1; // index of the LF ending the current line
    for (;;) {
      let i = end - 1;
      while (i >= 0 && buf[i] !== 10) i--;
      const start = i + 1;
      const len = end - start;
      let isNew = false;
      let longSlot = -1;
      let keyA = 0;
      let keyB = 0;
      if (len <= 8) {
        switch (len) {
          case 8: keyB |= buf[start + 7] << 24;
          case 7: keyB |= buf[start + 6] << 16;
          case 6: keyB |= buf[start + 5] << 8;
          case 5: keyB |= buf[start + 4];
          case 4: keyA |= buf[start + 3] << 24;
          case 3: keyA |= buf[start + 2] << 16;
          case 2: keyA |= buf[start + 1] << 8;
          case 1: keyA |= buf[start];
            break;
          default: keyA = 10; // an empty line, which no real byte encodes
        }
        if (seen3 !== null && len === 3) {
          const k = keyA & 0xffffff;
          isNew = seen3[k] === 0;
          seen3[k] = 1;
        } else {
          let slot = Math.imul(keyA ^ keyB, 0x85ebca6b) >>> shiftS;
          for (;;) {
            const o = slot * 2;
            const t = tabS[o];
            if (t === 0) {
              tabS[o] = keyA;
              tabS[o + 1] = keyB;
              isNew = true;
              if (++countS > capS * 0.72) growS();
              break;
            }
            if (t === keyA && tabS[o + 1] === keyB) break;
            slot = (slot + 1) & maskS;
          }
        }
      } else {
        let h = len | 0;
        let j = start;
        const end4 = end - 3;
        for (; j < end4; j += 4) {
          h = Math.imul(h ^ buf.readInt32LE(j), 0x85ebca6b);
        }
        for (; j < end; j++) h = Math.imul(h ^ buf[j], 0x01000193);
        h ^= h >>> 13;
        let slot = h >>> shiftL;
        for (;;) {
          const o = slot * 3;
          if (tabL[o + 2] === 0) {
            tabL[o] = h;
            tabL[o + 2] = len;
            longSlot = o;
            isNew = true;
            break;
          }
          if (tabL[o] === h && tabL[o + 2] === len) {
            const s2 = tabL[o + 1];
            let eq: boolean;
            if (len > 32) {
              eq = buf.compare(buf, s2, s2 + len, start, end) === 0;
            } else {
              eq = true;
              for (let k = 0; k < len; k++) {
                if (buf[start + k] !== buf[s2 + k]) { eq = false; break; }
              }
            }
            if (eq) break;
          }
          slot = (slot + 1) & maskL;
        }
      }
      if (isNew) {
        wp -= len + 1;
        if (len <= 8) {
          buf[wp + len] = 10;
          switch (len) {
            case 8: buf[wp + 7] = keyB >> 24;
            case 7: buf[wp + 6] = keyB >> 16;
            case 6: buf[wp + 5] = keyB >> 8;
            case 5: buf[wp + 4] = keyB;
            case 4: buf[wp + 3] = keyA >> 24;
            case 3: buf[wp + 2] = keyA >> 16;
            case 2: buf[wp + 1] = keyA >> 8;
            case 1: buf[wp] = keyA;
          }
        } else if (len > 16) {
          buf.copy(buf, wp, start, end + 1);
        } else {
          for (let j = len; j >= 0; j--) buf[wp + j] = buf[start + j];
        }
        if (longSlot >= 0) {
          tabL[longSlot + 1] = wp;
          if (++countL > capL * 0.72) growL();
        }
      }
      if (i < 0) break;
      end = i;
    }
    writeFileSync(outPath, buf.subarray(wp));
  }
}
