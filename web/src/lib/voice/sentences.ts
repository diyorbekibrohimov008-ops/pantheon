const ABBREVIATIONS = new Set([
  'mr',
  'mrs',
  'ms',
  'dr',
  'prof',
  'st',
  'sr',
  'jr',
  'vs',
  'etc',
  'eg',
  'ie',
  'e.g',
  'i.e',
  'u.s',
  'u.k',
  'fig',
  'no',
  'vol',
  'ch',
  'gen',
  'sen',
  'rep',
  'gov',
]);

/**
 * Splits a streaming text buffer into complete spoken sentences and the unfinished tail,
 * preserving common abbreviations (Mr., Dr., e.g., i.e., St.) and single-letter initials.
 */
export function splitSentences(buffer: string): { complete: string[]; rest: string } {
  const complete: string[] = [];
  let start = 0;

  for (let i = 0; i < buffer.length; i++) {
    const ch = buffer[i];
    if (ch !== '.' && ch !== '!' && ch !== '?') continue;

    // Must be followed by whitespace or quote+whitespace to know the sentence boundary closed
    let end = i + 1;
    while (end < buffer.length && (buffer[end] === '"' || buffer[end] === "'" || buffer[end] === '”' || buffer[end] === ')')) {
      end++;
    }
    if (end >= buffer.length || !/\s/.test(buffer[end])) {
      continue;
    }

    if (ch === '.') {
      const before = buffer.slice(start, i).trim();
      const lastToken = (before.split(/\s+/).pop() ?? '').replace(/^["'(]+/, '').toLowerCase();
      if (
        lastToken.length === 1 ||
        ABBREVIATIONS.has(lastToken) ||
        /^(?:[a-z]\.){1,3}[a-z]?$/i.test(lastToken)
      ) {
        continue;
      }
    }

    const sentence = buffer.slice(start, end).trim();
    if (sentence) {
      complete.push(sentence);
    }
    start = end;
    while (start < buffer.length && /\s/.test(buffer[start])) {
      start++;
    }
    i = start - 1;
  }

  return {
    complete,
    rest: buffer.slice(start).trimStart(),
  };
}
