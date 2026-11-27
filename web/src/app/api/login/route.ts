import { NextResponse, type NextRequest } from 'next/server';
import {
  COOKIE_NAME,
  checkPassword,
  loginRateLimiter,
  signSession,
} from '@/lib/auth';

export async function POST(req: NextRequest) {
  const appPassword = process.env.APP_PASSWORD || '';

  const ip =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    '127.0.0.1';

  if (!loginRateLimiter.allow(ip)) {
    return NextResponse.json(
      { error: 'Too many sign-in attempts. Wait one minute and try again.' },
      { status: 429 },
    );
  }

  const contentType = req.headers.get('content-type') || '';
  let input = '';
  let isFormSubmit = false;
  try {
    if (contentType.includes('application/json')) {
      const body = (await req.json()) as { password?: string };
      input = String(body.password ?? '');
    } else {
      isFormSubmit = true;
      const fd = await req.formData();
      input = String(fd.get('password') ?? '');
    }
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }

  if (appPassword && !checkPassword(input, appPassword)) {
    if (isFormSubmit) {
      return NextResponse.redirect(new URL('/login?err=1', req.url), 303);
    }
    return NextResponse.json(
      { error: 'Incorrect password. Check your key and try again.' },
      { status: 401 },
    );
  }

  const secret = process.env.AUTH_SECRET || appPassword || 'dev-secret';
  const token = await signSession(secret);
  const res = isFormSubmit
    ? NextResponse.redirect(new URL('/', req.url), 303)
    : NextResponse.json({ ok: true });
  const isHttps =
    req.nextUrl.protocol === 'https:' ||
    req.headers.get('x-forwarded-proto') === 'https';
  res.cookies.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: isHttps,
    sameSite: 'lax',
    path: '/',
    maxAge: 30 * 24 * 60 * 60,
  });
  return res;
}
