export interface DiffLine {
  kind: 'same' | 'add' | 'remove';
  oldLine?: number;
  newLine?: number;
  text: string;
}

export function computeLineDiff(original: string, updated: string): DiffLine[] {
  const a = original.split('\n');
  const b = updated.split('\n');
  const m = a.length;
  const n = b.length;

  // Guard very large files from O(m*n) memory spikes
  if (m * n > 250_000) {
    const fallback: DiffLine[] = [];
    const maxLen = Math.max(m, n);
    for (let i = 0; i < maxLen; i++) {
      if (i < m && i < n && a[i] === b[i]) {
        fallback.push({ kind: 'same', oldLine: i + 1, newLine: i + 1, text: a[i] });
      } else {
        if (i < m) fallback.push({ kind: 'remove', oldLine: i + 1, text: a[i] });
        if (i < n) fallback.push({ kind: 'add', newLine: i + 1, text: b[i] });
      }
    }
    return fallback;
  }

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      lines.push({ kind: 'same', oldLine: i + 1, newLine: j + 1, text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({ kind: 'remove', oldLine: i + 1, text: a[i] });
      i++;
    } else {
      lines.push({ kind: 'add', newLine: j + 1, text: b[j] });
      j++;
    }
  }
  while (i < m) {
    lines.push({ kind: 'remove', oldLine: i + 1, text: a[i] });
    i++;
  }
  while (j < n) {
    lines.push({ kind: 'add', newLine: j + 1, text: b[j] });
    j++;
  }
  return lines;
}

export function formatUnifiedDiff(path: string, original: string, updated: string): string {
  const lines = computeLineDiff(original, updated);
  const body = lines.map((line) => {
    if (line.kind === 'add') return `+ ${line.text}`;
    if (line.kind === 'remove') return `- ${line.text}`;
    return `  ${line.text}`;
  });
  return [`--- a/${path}`, `+++ b/${path}`, ...body].join('\n');
}
