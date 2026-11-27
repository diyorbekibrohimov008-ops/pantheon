import { SignJWT, jwtVerify } from 'jose';

export const COOKIE_NAME = 'pantheon_session';
const DEFAULT_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days

function encodeSecret(secret: string): Uint8Array {
  return new TextEncoder().encode(secret || 'pantheon-dev-fallback-secret-key-32b');
}

export async function signSession(
  secret: string,
  ttlSeconds: number = DEFAULT_TTL_SECONDS,
): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  return new SignJWT({ sub: 'owner', role: 'admin' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt(nowSec)
    .setExpirationTime(nowSec + ttlSeconds)
    .sign(encodeSecret(secret));
}

export async function verifySession(
  token: string | undefined,
  secret: string,
): Promise<boolean> {
  if (!token || !secret) return false;
  try {
    await jwtVerify(token, encodeSecret(secret), { algorithms: ['HS256'] });
    return true;
  } catch {
    return false;
  }
}

export function checkPassword(input: string, expected: string): boolean {
  if (!expected) return false;
  const enc = new TextEncoder();
  const a = enc.encode(input);
  const b = enc.encode(expected);
  const len = Math.max(a.length, b.length, 64);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i++) {
    const byteA = i < a.length ? a[i] : 0;
    const byteB = i < b.length ? b[i] : 0;
    diff |= byteA ^ byteB;
  }
  return diff === 0;
}

export class RateLimiter {
  private hits = new Map<string, number[]>();

  constructor(
    private readonly maxAttempts: number = 5,
    private readonly windowMs: number = 60_000,
    private readonly clock: () => number = () => Date.now(),
  ) {}

  allow(ip: string): boolean {
    const now = this.clock();
    const cutoff = now - this.windowMs;
    const list = (this.hits.get(ip) ?? []).filter((ts) => ts > cutoff);
    if (list.length >= this.maxAttempts) {
      this.hits.set(ip, list);
      return false;
    }
    list.push(now);
    this.hits.set(ip, list);
    return true;
  }
}

export const loginRateLimiter = new RateLimiter(5, 60_000);

export interface GateOptions {
  pathname: string;
  sessionToken?: string;
  authorizationHeader?: string | null;
  appPassword?: string;
  mobileToken?: string;
  authSecret?: string;
  isLoopback?: boolean;
  nodeEnv: string;
}

function isLoopbackHost(hostHeader: string | null | undefined): boolean {
  if (!hostHeader) return true;
  const raw = hostHeader.trim().toLowerCase();
  const hostname = raw.startsWith('[')
    ? raw.slice(1, raw.indexOf(']') > 0 ? raw.indexOf(']') : raw.length)
    : raw.split(':')[0];
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
}

function isLoopbackIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase().replace(/^\[|\]$/g, '');
  return (
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '::ffff:127.0.0.1'
  );
}

export function isLoopbackRequest(
  hostHeader: string | null | undefined,
  forwardedFor?: string | null,
  cfConnectingIp?: string | null,
  forwardedHost?: string | null,
): boolean {
  if (cfConnectingIp && cfConnectingIp.trim().length > 0) return false;
  if (forwardedHost && !isLoopbackHost(forwardedHost)) return false;
  if (forwardedFor && forwardedFor.trim().length > 0) {
    // Next.js injects socket.remoteAddress into x-forwarded-for on direct requests.
    // Only a single loopback IP (no proxy chain) qualifies as a local loopback request.
    if (forwardedFor.includes(',')) return false;
    if (!isLoopbackIp(forwardedFor)) return false;
  }
  return isLoopbackHost(hostHeader);
}

export function extractBearerToken(header: string | null | undefined): string {
  if (!header) return '';
  const match = header.trim().match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

export interface GateDecision {
  action: 'allow' | 'redirect-login' | 'unauthorized' | 'misconfigured';
}

const PUBLIC_PATHS = new Set([
  '/login',
  '/api/login',
  '/favicon.ico',
  '/icon.svg',
  '/manifest.webmanifest',
  '/sw.js',
]);

export async function evaluateGate(opts: GateOptions): Promise<GateDecision> {
  const {
    pathname,
    sessionToken,
    authorizationHeader,
    appPassword,
    mobileToken,
    authSecret,
    isLoopback = true,
  } = opts;

  if (
    PUBLIC_PATHS.has(pathname) ||
    pathname.startsWith('/_next/')
  ) {
    return { action: 'allow' };
  }

  const hasPassword = Boolean(appPassword && appPassword.trim().length > 0);
  const hasMobileToken = Boolean(mobileToken && mobileToken.trim().length > 0);
  const bearer = extractBearerToken(authorizationHeader);

  if (bearer) {
    if (hasMobileToken && checkPassword(bearer, mobileToken!.trim())) {
      return { action: 'allow' };
    }
    if (hasPassword && checkPassword(bearer, appPassword!.trim())) {
      return { action: 'allow' };
    }
  }

  if (!hasPassword) {
    if (hasMobileToken && !isLoopback) {
      return { action: 'unauthorized' };
    }
    return { action: 'allow' };
  }

  const secret = (authSecret && authSecret.trim()) || appPassword!;
  const valid = await verifySession(sessionToken, secret);
  if (valid) {
    return { action: 'allow' };
  }

  if (pathname.startsWith('/api/') || pathname.startsWith('/library/')) {
    return { action: 'unauthorized' };
  }
  return { action: 'redirect-login' };
}
