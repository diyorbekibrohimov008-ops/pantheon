import MiniSearch from 'minisearch';
import type { Library } from '../library/loader';

export interface Passage {
  text: string;
  work: string;
  section: string;
  score: number;
  orig?: string;
  lang?: string;
}

const searchIndexCache = new WeakMap<Library, MiniSearch<{ id: number; t: string }>>();

function getKeywordIndex(lib: Library): MiniSearch<{ id: number; t: string }> {
  let idx = searchIndexCache.get(lib);
  if (!idx) {
    idx = new MiniSearch<{ id: number; t: string }>({
      fields: ['t'],
      storeFields: [],
      searchOptions: {
        prefix: true,
        fuzzy: 0.15,
      },
    });
    idx.addAll(lib.chunks.map((c, i) => ({ id: i, t: c.t })));
    searchIndexCache.set(lib, idx);
  }
  return idx;
}

const QUERY_STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'in', 'on', 'at', 'to', 'for', 'of',
  'with', 'by', 'from', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'do', 'does', 'did', 'have', 'has', 'had', 'can', 'could', 'should', 'would',
  'will', 'shall', 'may', 'might', 'must', 'how', 'what', 'why', 'when', 'where',
  'who', 'whom', 'which', 'that', 'this', 'these', 'those', 'i', 'me', 'my', 'we',
  'our', 'you', 'your', 'he', 'him', 'his', 'she', 'her', 'it', 'its', 'they',
  'them', 'their', 'about', 'into', 'over', 'under', 'after', 'before', 'between',
]);

function isTocChunk(text: string): boolean {
  const romanListHits = text.match(/\b(?:II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII|XIV|XV)\.\s+[A-Z]/g);
  if (romanListHits && romanListHits.length >= 3) return true;
  const chapterListHits = text.match(/\bCHAPTER\s+[IVXLCDM\d]+\b/gi);
  if (chapterListHits && chapterListHits.length >= 3) return true;
  return false;
}

function extractContentQuery(raw: string): string {
  const words = raw
    .toLowerCase()
    .split(/[^a-z0-9'-]+/)
    .filter((w) => w.length >= 2 && !QUERY_STOPWORDS.has(w));
  return words.length > 0 ? words.join(' ') : raw.trim();
}

export function retrieve(
  lib: Library,
  qvec: Float32Array,
  query: string,
  k: number,
): Passage[] {
  const n = lib.chunks.length;
  if (n === 0 || k <= 0) return [];
  const dim = lib.meta.dim || 384;

  // 1. Vector similarity (int8 dot product) — skipped when query vector is zero (zero-AI mode)
  const hasVec = qvec.some((v) => v !== 0);
  const topVec: { idx: number; score: number }[] = [];
  if (hasVec) {
    const vecScores: { idx: number; score: number }[] = new Array(n);
    const vecs = lib.vectors;
    for (let i = 0; i < n; i++) {
      const base = i * dim;
      let dot = 0;
      for (let d = 0; d < dim; d++) {
        dot += vecs[base + d] * qvec[d];
      }
      vecScores[i] = { idx: i, score: dot / 127 };
    }
    vecScores.sort((a, b) => b.score - a.score);
    topVec.push(...vecScores.slice(0, 40));
  }

  // 2. Keyword search (MiniSearch with stopword filtering so real topic terms dominate)
  const kwIndex = getKeywordIndex(lib);
  const cleanedQuery = extractContentQuery(query);
  const topKw = cleanedQuery ? kwIndex.search(cleanedQuery).slice(0, 40) : [];

  // 3. Reciprocal Rank Fusion: 1 / (60 + rank), skipping Table-of-Contents listing chunks
  const RRF_K = 60;
  const fused = new Map<number, number>();
  for (let rank = 0; rank < topVec.length; rank++) {
    const idx = topVec[rank].idx;
    if (isTocChunk(lib.chunks[idx].t)) continue;
    fused.set(idx, (fused.get(idx) ?? 0) + 1 / (RRF_K + rank + 1));
  }
  for (let rank = 0; rank < topKw.length; rank++) {
    const idx = Number(topKw[rank].id);
    if (isTocChunk(lib.chunks[idx].t)) continue;
    fused.set(idx, (fused.get(idx) ?? 0) + 1 / (RRF_K + rank + 1));
  }

  // Backfill evenly across the library if pure keyword search found fewer than k matches
  if (fused.size < k) {
    const step = Math.max(1, Math.floor(n / Math.max(k, 1)));
    for (let i = 0; i < n && fused.size < k; i += step) {
      if (!fused.has(i) && !isTocChunk(lib.chunks[i].t)) fused.set(i, 0.0001);
    }
    for (let i = 0; i < n && fused.size < k; i++) {
      if (!fused.has(i) && !isTocChunk(lib.chunks[i].t)) fused.set(i, 0.00005);
    }
  }

  const ranked = Array.from(fused.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, k);

  return ranked.map(([idx, score]) => {
    const ch = lib.chunks[idx];
    const workMeta = lib.meta.works[ch.w];
    const workTitle = workMeta?.title ?? lib.meta.id;
    return {
      text: ch.t,
      work: workTitle,
      section: ch.s,
      score,
      ...(ch.orig ? { orig: ch.orig } : {}),
      ...(workMeta?.lang && workMeta.lang !== 'en' ? { lang: workMeta.lang } : {}),
    };
  });
}
