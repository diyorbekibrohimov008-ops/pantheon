import { describe, it, expect } from 'vitest';
import { handleLlmProxy } from '@/lib/llm/proxy-handler';
import { signSession } from '@/lib/auth';

describe('/api/llm proxy route', () => {
  const secret = 'test-secret-key-32-chars-minimum!';

  it('returns 401 without valid session in production', async () => {
    const req = new Request('http://localhost:3000/api/llm/chat/completions', {
      method: 'POST',
      body: JSON.stringify({ messages: [] }),
    });
    const res = await handleLlmProxy(req, {
      nodeEnv: 'production',
      appPassword: 'pass',
      authSecret: secret,
      remoteUrl: 'http://oracle:11434/v1',
      remoteModel: 'qwen3:14b',
      sessionToken: undefined,
    });
    expect(res.status).toBe(401);
  });

  it('returns 503 when LLM_REMOTE_URL is unset', async () => {
    const token = await signSession(secret);
    const req = new Request('http://localhost:3000/api/llm/chat/completions', {
      method: 'POST',
      body: JSON.stringify({ messages: [] }),
    });
    const res = await handleLlmProxy(req, {
      nodeEnv: 'production',
      appPassword: 'pass',
      authSecret: secret,
      remoteUrl: '',
      remoteModel: '',
      sessionToken: token,
    });
    expect(res.status).toBe(503);
  });
});
