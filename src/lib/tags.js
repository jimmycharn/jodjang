const TAG_REGEX = /#([\u0E00-\u0E7Fa-zA-Z0-9_-]{1,30})/g;

/**
 * Extracts unique #tags (without leading #) from a transaction note string.
 */
export function extractTags(note = '') {
  if (!note || typeof note !== 'string') return [];
  const found = [];
  const seen = new Set();
  let match;
  TAG_REGEX.lastIndex = 0;
  while ((match = TAG_REGEX.exec(note)) !== null) {
    const tag = match[1].trim();
    const key = tag.toLowerCase();
    if (tag && !seen.has(key)) {
      seen.add(key);
      found.push(tag);
    }
  }
  return found;
}

/**
 * Collects all unique tags across a list of transactions, sorted by usage frequency descending.
 */
export function collectAllTags(transactions = []) {
  const counts = new Map();
  const display = new Map();
  for (const t of transactions) {
    for (const tag of extractTags(t.note)) {
      const key = tag.toLowerCase();
      counts.set(key, (counts.get(key) || 0) + 1);
      if (!display.has(key)) display.set(key, tag);
    }
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([key, count]) => ({ tag: display.get(key), count }));
}

export function hasTag(note = '', targetTag = '') {
  if (!targetTag) return true;
  const target = targetTag.toLowerCase().replace(/^#/, '');
  return extractTags(note).some(t => t.toLowerCase() === target);
}
