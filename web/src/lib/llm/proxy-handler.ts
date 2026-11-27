import { verifySession } from '@/lib/auth';

export interface LlmProxyEnv {
  nodeEnv: string;
  appPassword: string;
  authSecret: string;
  remoteUrl: string;
  remoteModel: string;
  sessionToken?: string;
  fetchImpl?: typeof fetch;
}

export async function handleLlmProxy(
  req: Request,
  env: LlmProxyEnv,
): Promise<Response> {
  if (env.appPassword) {
    const secret = env.authSecret || env.appPassword;
    const ok = await verifySession(env.sessionToken, secret);
    if (!ok) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 });
    }
  } else if (env.nodeEnv === 'production') {
    return Response.json({ error: 'APP_PASSWORD not configured' }, { status: 503 });
  }

  if (!env.remoteUrl) {
    return Response.json(
      { error: 'LLM_REMOTE_URL is not configured on this server.' },
      { status: 503 },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  if (env.remoteModel) {
    body.model = env.remoteModel;
  }

  const target = `${env.remoteUrl.replace(/\/$/, '')}/chat/completions`;
  const fetchImpl = env.fetchImpl ?? fetch;

  try {
    const upstream = await fetchImpl(target, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: req.signal,
    });

    return new Response(upstream.body, {
      status: upstream.status,
      headers: {
        'content-type':
          upstream.headers.get('content-type') || 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
      },
    });
  } catch (err) {
    return Response.json(
      {
        error: `Remote LLM server unreachable: ${err instanceof Error ? err.message : String(err)}`,
      },
      { status: 502 },
    );
  }
}
