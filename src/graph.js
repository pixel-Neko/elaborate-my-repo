/** How many files are affected, directly or not, by a change to each file. `used[i]` lists the files that import i. */
export function reach(used) {
  const seen = new Int32Array(used.length).fill(-1), queue = new Int32Array(used.length);
  return used.map((_, start) => {
    let head = 0, tail = 0;
    queue[tail++] = start; seen[start] = start;
    while (head < tail) for (const n of used[queue[head++]]) if (seen[n] !== start) { seen[n] = start; queue[tail++] = n; }
    return tail - 1;
  });
}

/** Groups of files that all depend on one another (Tarjan, without recursion so deep graphs are safe). */
export function loops(next) {
  const n = next.length, index = new Int32Array(n).fill(-1), low = new Int32Array(n), on = new Uint8Array(n), stack = [], found = [];
  let count = 0;
  for (let root = 0; root < n; root++) {
    if (index[root] !== -1) continue;
    const work = [[root, 0]];
    while (work.length) {
      const top = work[work.length - 1], [v] = top;
      if (top[1] === 0) { index[v] = low[v] = count++; stack.push(v); on[v] = 1; }
      if (top[1] < next[v].length) {
        const w = next[v][top[1]++];
        if (index[w] === -1) work.push([w, 0]); else if (on[w]) low[v] = Math.min(low[v], index[w]);
        continue;
      }
      work.pop();
      if (work.length) { const p = work[work.length - 1][0]; low[p] = Math.min(low[p], low[v]); }
      if (low[v] === index[v]) { const group = []; let w; do { w = stack.pop(); on[w] = 0; group.push(w); } while (w !== v); if (group.length > 1) found.push(group.sort((a, b) => a - b)); }
    }
  }
  return found;
}
