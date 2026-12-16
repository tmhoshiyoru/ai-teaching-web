/* Offline puzzle layouts. Coordinates are zero-based with (0, 0) at the upper left. */
(() => {
  'use strict';
  const random = n => Math.floor(Math.random() * n);
  const blank = (h, w) => Array.from({length: h}, () => Array(w).fill(''));
  const entry = (word, r, c, dr, dc) => ({word, r, c, dr, dc});

  function shuffled(words) {
    const result = words.slice();
    for (let i = result.length - 1; i > 0; --i) {
      const j = random(i + 1);
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function result(grid, entries, words) {
    const placed = new Set(entries.map(e => e.word));
    return {grid, entries, omitted: words.filter(word => !placed.has(word))};
  }

  function draw(grid, {word, r, c, dr, dc}) {
    for (const letter of word) {
      grid[r][c] = letter;
      r += dr;
      c += dc;
    }
  }

  // During construction a word may extend to the left or above the seed.
  // Use a stride larger than the full possible span to keep sparse keys distinct.
  function crossword(words) {
    if (!words.length) return result([], [], words);
    const stride = words.reduce((sum, w) => sum + w.length, 4) * 2;
    const seeds = shuffled(words);
    let best = [], bestCost = Infinity, bounds;
    const shapeCost = (h, w) => h * w + Math.max(h, w) ** 2;

    // Try every seed in both directions, then several randomized restarts.
    for (let round = 0; round < 48; ++round) {
      const seed = seeds[round % seeds.length];
      const down = Math.floor(round / seeds.length) % 2;
      const remaining = new Set(words);
      const entries = [];
      const cells = new Map();
      let top = 0, bottom = 0, left = 0, right = 0;

      function add(e) {
        const {word, r, c, dr, dc} = e;
        remaining.delete(word);
        entries.push(e);
        top = Math.min(top, r);
        left = Math.min(left, c);
        bottom = Math.max(bottom, r + dr * (word.length - 1));
        right = Math.max(right, c + dc * (word.length - 1));
        for (let i = 0; i < word.length; i++) {
          cells.set((r + dr * i) * stride + c + dc * i, word[i]);
        }
      }

      function tryWord(word, r, c, dr, dc) {
        const start = r * stride + c, step = dr * stride + dc, side = dc * stride + dr;
        if (cells.has(start - step) || cells.has(start + word.length * step)) return 0;
        let crossings = 0;
        for (let i = 0; i < word.length; i++) {
          const pos = start + i * step;
          if (cells.has(pos)) {
            // Reject conflicting letters, collinear overlaps and third words at a crossing.
            if (cells.get(pos) !== word[i] || cells.has(pos - step) || cells.has(pos + step)) return 0;
            crossings++;
          } else if (cells.has(pos - side) || cells.has(pos + side)) {
            return 0; // No side contact that would form an unintended word.
          }
        }
        return crossings;
      }

      add(entry(seed, 0, 0, down, 1 - down));
      while (remaining.size) {
        let next, cost = Infinity;
        for (const anchor of entries) {
          const dr = anchor.dc, dc = anchor.dr;
          for (let i = 0; i < anchor.word.length; i++) {
            const ch = anchor.word[i];
            for (const word of remaining) {
              for (let j = word.indexOf(ch); j !== -1; j = word.indexOf(ch, j + 1)) {
                const r = anchor.r + anchor.dr * i - dr * j;
                const c = anchor.c + anchor.dc * i - dc * j;
                const crosses = tryWord(word, r, c, dr, dc);
                if (!crosses) continue;
                const h = Math.max(bottom, r + dr * (word.length - 1)) - Math.min(r, top) + 1;
                const w = Math.max(right, c + dc * (word.length - 1)) - Math.min(c, left) + 1;
                const score = shapeCost(h, w) * (1 + Math.random() * 0.7) / (1 + 0.2 * (crosses - 1));
                if (score < cost) {
                  next = entry(word, r, c, dr, dc);
                  cost = score;
                }
              }
            }
          }
        }
        if (!next) break;
        add(next);
      }
      const h = bottom - top + 1, w = right - left + 1;
      const cost = shapeCost(h, w) * (1 + Math.random() * 0.14);
      if (entries.length > best.length || (entries.length === best.length && cost < bestCost)) {
        best = entries;
        bounds = {h, w, top, left};
        bestCost = cost;
      }
    }
    const grid = blank(bounds.h, bounds.w);
    for (const e of best) {
      e.r -= bounds.top;
      e.c -= bounds.left;
      draw(grid, e);
    }
    return result(grid, best, words);
  }

  const directions = [[0, 1], [1, 0], [1, 1]];

  function search(words) {
    if (!words.length) return result([], [], words);
    const size = Math.max(8, ...words.map(w => w.length),
      Math.ceil(Math.sqrt(words.reduce((total, w) => total + w.length, 0) * 2)));
    let best, bestExtras = Infinity;
    for (let round = 0; round <= 12; ++round) {
      // If repeated randomized attempts fail, reserve a separate row for each word.
      const fallback = round === 12;
      const n = fallback ? Math.max(size, words.length) : size;
      const grid = blank(n, n), entries = [];
      for (const word of shuffled(words).sort((a, b) => b.length - a.length)) {
        let chosen;
        for (let i = 0; i < 80 && !chosen; i++) {
          const [dr, dc] = fallback ? directions[0] : directions[random(directions.length)];
          const r = fallback ? entries.length : random(n - dr * (word.length - 1));
          const c = random(n - dc * (word.length - 1));
          let k = 0;
          for (; k < word.length; k++) {
            const letter = grid[r + dr * k][c + dc * k];
            if (letter && letter !== word[k]) break;
          }
          if (k === word.length) chosen = entry(word, r, c, dr, dc);
        }
        if (!chosen) break;
        entries.push(chosen);
        draw(grid, chosen);
      }
      if (entries.length !== words.length) continue;
      // Avoid completing a second copy with filler. Words that are substrings
      // of other targets can still coincide, so prefer layouts with fewer extras.
      let extras = 0;
      for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
          if (!grid[r][c]) {
            const start = random(26);
            for (let a = 0; a < 26; a++) {
              const ch = String.fromCharCode(65 + (start + a) % 26);
              grid[r][c] = ch;
              if (!words.some(w => w.endsWith(ch) && directions.some(([dr, dc]) =>
                endsHere(w, r, c, dr, dc)))) break;
            }
          }
          for (const w of words) {
            if (!w.endsWith(grid[r][c])) continue;
            for (const [dr, dc] of directions) if (endsHere(w, r, c, dr, dc)) extras++;
          }
        }
      }
      function endsHere(w, r, c, dr, dc) {
        for (let j = w.length - 1; j >= 0; j--) {
          if (r < 0 || c < 0 || grid[r][c] !== w[j]) return false;
          r -= dr;
          c -= dc;
        }
        return true;
      }
      extras -= words.length;
      if (extras < bestExtras) {
        best = result(grid, entries, words);
        bestExtras = extras;
      }
      if (!extras) break;
    }
    return best;
  }

  window.PuzzleEngine = {crossword, search};
})();
