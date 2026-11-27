import { unzlibSync } from 'fflate';

export interface Attachment {
  id: string;
  name: string;
  size: number;
  text: string;
  truncated?: boolean;
  note?: string;
}

const MAX_CHARS_PER_FILE = 18_000;

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function unescapePdfString(s: string): string {
  return s
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\')
    .replace(/\\([0-7]{1,3})/g, (_m, oct: string) => String.fromCharCode(parseInt(oct, 8)));
}

function extractTextFromPdfStream(streamText: string): string {
  const parts: string[] = [];
  // Match both `(text) Tj` and `[(a) -10 (b)] TJ` operators inside BT..ET text blocks
  const btBlocks = streamText.match(/BT[\s\S]*?ET/g) ?? [streamText];
  for (const block of btBlocks) {
    const tjRe = /\(((?:\\.|[^\\()])*)\)\s*Tj|\[((?:[^\]])*)\]\s*TJ/g;
    let m: RegExpExecArray | null;
    while ((m = tjRe.exec(block)) !== null) {
      if (m[1] !== undefined) {
        parts.push(unescapePdfString(m[1]));
      } else if (m[2] !== undefined) {
        const innerRe = /\(((?:\\.|[^\\()])*)\)/g;
        let im: RegExpExecArray | null;
        let line = '';
        while ((im = innerRe.exec(m[2])) !== null) {
          line += unescapePdfString(im[1]);
        }
        if (line) parts.push(line);
      }
    }
  }
  return parts
    .join(' ')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\u00A0-\u024F\u2010-\u2027]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractPdfLocally(bytes: Uint8Array): string {
  const latin = new TextDecoder('latin1').decode(bytes);
  const chunks: string[] = [];

  let cursor = 0;
  while (cursor < latin.length) {
    const streamIdx = latin.indexOf('stream', cursor);
    if (streamIdx === -1) break;
    const dictWindow = latin.slice(Math.max(0, streamIdx - 320), streamIdx);
    let dataStart = streamIdx + 6;
    if (latin[dataStart] === '\r' && latin[dataStart + 1] === '\n') dataStart += 2;
    else if (latin[dataStart] === '\n' || latin[dataStart] === '\r') dataStart += 1;

    const endIdx = latin.indexOf('endstream', dataStart);
    if (endIdx === -1) break;

    const rawSlice = bytes.subarray(dataStart, endIdx);
    let decoded = '';
    if (/\/FlateDecode\b/.test(dictWindow)) {
      try {
        const inflated = unzlibSync(rawSlice);
        decoded = new TextDecoder('latin1').decode(inflated);
      } catch {
        // Skip non-standard or encrypted stream
      }
    } else {
      decoded = latin.slice(dataStart, endIdx);
    }

    if (decoded && /Tj|TJ/.test(decoded)) {
      const txt = extractTextFromPdfStream(decoded);
      if (txt.length >= 4) chunks.push(txt);
    }
    cursor = endIdx + 9;
  }

  return chunks.join('\n\n').trim();
}

export async function parseLocalFile(file: File): Promise<Attachment> {
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const isPdf =
    file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

  let extracted = '';
  let note: string | undefined;

  if (isPdf) {
    const buf = new Uint8Array(await file.arrayBuffer());
    extracted = extractPdfLocally(buf);
    if (!extracted) {
      note = 'Scanned or encrypted PDF — no plain text layer found; convert to .txt/.md if needed.';
    }
  } else {
    extracted = (await file.text()).replace(/\r\n/g, '\n').trim();
  }

  let truncated = false;
  if (extracted.length > MAX_CHARS_PER_FILE) {
    extracted = extracted.slice(0, MAX_CHARS_PER_FILE).trimEnd();
    truncated = true;
  }

  return {
    id,
    name: file.name,
    size: file.size,
    text: extracted,
    truncated: truncated || undefined,
    note,
  };
}
