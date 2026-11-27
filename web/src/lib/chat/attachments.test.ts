import { describe, it, expect } from 'vitest';
import { zlibSync } from 'fflate';
import { formatFileSize, parseLocalFile } from './attachments';

describe('local file attachments', () => {
  it('extracts plain text and markdown files locally', async () => {
    const file = new File(['# Memo\nHold cash during bubbles.'], 'memo.md', {
      type: 'text/markdown',
    });
    const att = await parseLocalFile(file);
    expect(att.name).toBe('memo.md');
    expect(att.text).toContain('Hold cash during bubbles.');
    expect(att.size).toBeGreaterThan(0);
  });

  it('extracts text from a PDF with a FlateDecode stream locally using fflate', async () => {
    const pdfStreamText = 'BT /F1 12 Tf 72 720 Td (Fortune favors the prepared mind.) Tj ET';
    const compressed = zlibSync(new TextEncoder().encode(pdfStreamText));
    const head = new TextEncoder().encode(
      `%PDF-1.4\n1 0 obj << /Filter /FlateDecode /Length ${compressed.length} >>\nstream\n`,
    );
    const tail = new TextEncoder().encode('\nendstream\nendobj\n%%EOF');
    const bytes = new Uint8Array(head.length + compressed.length + tail.length);
    bytes.set(head, 0);
    bytes.set(compressed, head.length);
    bytes.set(tail, head.length + compressed.length);

    const file = new File([bytes], 'notes.pdf', { type: 'application/pdf' });
    const att = await parseLocalFile(file);
    expect(att.name).toBe('notes.pdf');
    expect(att.text).toContain('Fortune favors the prepared mind.');
  });

  it('formats human-readable byte sizes', () => {
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(2048)).toBe('2.0 KB');
    expect(formatFileSize(1.5 * 1024 * 1024)).toBe('1.5 MB');
  });
});
