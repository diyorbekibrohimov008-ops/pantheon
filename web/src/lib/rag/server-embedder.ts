const MODEL_ID = 'Xenova/bge-small-en-v1.5';

type ExtractorFn = (
  text: string,
  opts: { pooling: 'mean'; normalize: boolean },
) => Promise<{ data: Float32Array }>;

let extractorPromise: Promise<ExtractorFn> | null = null;

async function getServerExtractor(): Promise<ExtractorFn> {
  if (!extractorPromise) {
    extractorPromise = (async () => {
      const transformers = await import('@huggingface/transformers');
      const extractor = await transformers.pipeline('feature-extraction', MODEL_ID, {
        dtype: 'q8',
        device: 'cpu',
      });
      return extractor as unknown as ExtractorFn;
    })();
  }
  return extractorPromise;
}

/**
 * Runs 384-dim semantic query embedding on CPU in Node (zero GPU VRAM used),
 * bounded by a 1.5s warm-up cap so mobile replies start immediately even on cold start.
 */
export async function embedQueryServer(
  text: string,
  timeoutMs = 1500,
): Promise<Float32Array> {
  try {
    const fn = await Promise.race([
      getServerExtractor(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
    ]);
    if (!fn) return new Float32Array(384);
    const out = await fn(text, { pooling: 'mean', normalize: true });
    return new Float32Array(out.data);
  } catch {
    extractorPromise = null;
    return new Float32Array(384);
  }
}
