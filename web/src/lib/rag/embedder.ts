export const BGE_QUERY_PREFIX =
  'Represent this sentence for searching relevant passages: ';

const MODEL_ID = 'Xenova/bge-small-en-v1.5';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let extractorPromise: Promise<any> | null = null;

async function getExtractor() {
  if (!extractorPromise) {
    extractorPromise = (async () => {
      const { pipeline, env } = await import('@huggingface/transformers');
      env.allowLocalModels = false;
      env.useBrowserCache = true;
      if (env.backends?.onnx?.wasm) {
        env.backends.onnx.wasm.numThreads = 1;
        env.backends.onnx.wasm.proxy = false;
      }
      return pipeline('feature-extraction', MODEL_ID, {
        device: 'wasm',
        dtype: 'q8',
      });
    })().catch((err) => {
      extractorPromise = null;
      throw err;
    });
  }
  return extractorPromise;
}

export async function warmupEmbedder(): Promise<void> {
  if (typeof window === 'undefined') return;
  await getExtractor();
}

export async function embedQuery(text: string): Promise<Float32Array> {
  if (typeof window === 'undefined') {
    throw new Error('Embedder runs in the browser environment only');
  }
  const extractor = await getExtractor();
  const prefixed = `${BGE_QUERY_PREFIX}${text.trim()}`;
  const output = await extractor(prefixed, {
    pooling: 'cls',
    normalize: true,
  });
  return new Float32Array(output.data as Float32Array);
}
