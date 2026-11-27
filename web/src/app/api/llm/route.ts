import type { NextRequest } from 'next/server';
import { COOKIE_NAME } from '@/lib/auth';
import { handleLlmProxy } from '@/lib/llm/proxy-handler';

export const runtime = 'nodejs';
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  return handleLlmProxy(req, {
    nodeEnv: process.env.NODE_ENV || 'development',
    appPassword: process.env.APP_PASSWORD || '',
    authSecret: process.env.AUTH_SECRET || process.env.APP_PASSWORD || '',
    remoteUrl: process.env.LLM_REMOTE_URL || '',
    remoteModel: process.env.LLM_REMOTE_MODEL || '',
    sessionToken: req.cookies.get(COOKIE_NAME)?.value,
  });
}
