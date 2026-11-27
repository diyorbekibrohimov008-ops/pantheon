import type { ChatMessage, GenerateOptions, LLMBackend } from './types';

interface ExtractedSource {
  loc: string;
  text: string;
}

function parseSources(systemPrompt: string): ExtractedSource[] {
  const results: ExtractedSource[] = [];
  // Matches both `[1] (Work — Section)\n...` (prompt.ts) and `[SOURCE 1] Work — Section\n...`
  const markerRe = /^(?:\[(\d+)\]\s+\(([^\n)]+)\)|\[SOURCE\s+(\d+)\]\s+([^\n]+))$/gm;
  const matches = Array.from(systemPrompt.matchAll(markerRe));

  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const loc = (m[2] ?? m[4] ?? '').trim();
    const start = (m.index ?? 0) + m[0].length;
    const end = i + 1 < matches.length ? (matches[i + 1].index ?? systemPrompt.length) : systemPrompt.length;
    const text = systemPrompt.slice(start, end).trim();
    if (loc && text) {
      results.push({ loc, text });
    }
  }
  return results;
}

function excerptAroundQuery(text: string, query: string, maxChars = 460): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxChars) return cleaned;

  const stop = new Set([
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'what', 'when', 'where',
    'which', 'about', 'would', 'should', 'could', 'into', 'your', 'have', 'does',
    'how', 'why', 'who', 'are', 'you', 'can', 'not', 'but', 'all', 'one', 'our',
    'under', 'over', 'before', 'after', 'stay',
  ]);
  const terms = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !stop.has(w));

  const sentences = cleaned.split(/(?<=[.!?])\s+/);
  if (sentences.length <= 2) {
    return `${cleaned.slice(0, maxChars).trimEnd()}…`;
  }

  let bestIdx = 0;
  let bestScore = -1;
  for (let i = 0; i < sentences.length; i++) {
    const low = sentences[i].toLowerCase();
    let score = 0;
    for (const t of terms) {
      if (low.includes(t)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  let acc = sentences[bestIdx];
  let left = bestIdx - 1;
  let right = bestIdx + 1;
  while (acc.length < maxChars && (left >= 0 || right < sentences.length)) {
    if (right < sentences.length && acc.length + sentences[right].length + 1 <= maxChars) {
      acc = `${acc} ${sentences[right]}`;
      right++;
    } else if (left >= 0 && acc.length + sentences[left].length + 1 <= maxChars) {
      acc = `${sentences[left]} ${acc}`;
      left--;
    } else {
      break;
    }
  }

  const prefix = left >= 0 ? '…' : '';
  const suffix = right < sentences.length ? '…' : '';
  return `${prefix}${acc}${suffix}`;
}

/**
 * Zero-LLM, zero-download primary-source backend.
 * Answers strictly with verbatim passages from the persona's isolated local library.
 */
export class LibraryOnlyBackend implements LLMBackend {
  public readonly id = 'library' as const;
  public lastReasoning = '';

  async init(onProgress: (frac: number, text: string) => void): Promise<void> {
    onProgress(1, 'Direct library ready (no AI model required)');
  }

  async generate(messages: ChatMessage[], opts: GenerateOptions): Promise<string> {
    if (opts.signal?.aborted) {
      throw new Error('Generation aborted');
    }

    const sys = messages[0]?.content ?? '';
    const nameMatch = sys.match(/^You are ([^(\n]+)/);
    const speaker = nameMatch ? nameMatch[1].trim() : 'This thinker';
    const userMsg = [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
    const sources = parseSources(sys);

    let reply: string;
    if (sources.length === 0) {
      const slugHint = speaker
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      reply =
        `No local primary-source library is built for ${speaker} yet.\n\n` +
        `Drop your own .txt, .md, or .pdf works into corpus/private/${slugHint}/ and rebuild their library, or switch to Browser GPU AI / Local Ollama in Settings to converse from their profile.`;
    } else {
      const picked = sources.slice(0, 3);
      const blocks = picked.map((s) => {
        const quote = excerptAroundQuery(s.text, userMsg, 460);
        return `From ${s.loc}:\n“${quote}”`;
      });
      reply = blocks.join('\n\n');
    }

    opts.onToken(reply);
    return reply;
  }
}
