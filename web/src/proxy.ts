import { NextResponse, type NextRequest } from 'next/server';
import { COOKIE_NAME, evaluateGate, isLoopbackRequest } from '@/lib/auth';

export async function proxy(req: NextRequest) {
  const token = req.cookies.get(COOKIE_NAME)?.value;
  const isLoopback = isLoopbackRequest(
    req.headers.get('host'),
    req.headers.get('x-forwarded-for'),
    req.headers.get('cf-connecting-ip'),
    req.headers.get('x-forwarded-host'),
  );
  const decision = await evaluateGate({
    pathname: req.nextUrl.pathname,
    sessionToken: token,
    authorizationHeader: req.headers.get('authorization'),
    appPassword: process.env.APP_PASSWORD,
    mobileToken: process.env.PANTHEON_MOBILE_TOKEN,
    authSecret: process.env.AUTH_SECRET || process.env.APP_PASSWORD,
    isLoopback,
    nodeEnv: process.env.NODE_ENV || 'development',
  });

  if (decision.action === 'allow') {
    return NextResponse.next();
  }
  if (decision.action === 'misconfigured') {
    return new NextResponse('APP_PASSWORD not configured', { status: 503 });
  }
  if (decision.action === 'unauthorized') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const loginUrl = new URL('/login', req.url);
  loginUrl.searchParams.set('next', req.nextUrl.pathname);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg).*)'],
};
