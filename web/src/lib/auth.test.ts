import { describe, it, expect } from 'vitest';
import {
  signSession,
  verifySession,
  checkPassword,
  RateLimiter,
  evaluateGate,
  isLoopbackRequest,
} from './auth';

describe('auth', () => {
  const secret = 'test-secret-key-32-chars-minimum!';

  it('verifySession returns true for a fresh token', async () => {
    const token = await signSession(secret);
    expect(await verifySession(token, secret)).toBe(true);
  });

  it('verifySession returns false for a tampered token', async () => {
    const token = await signSession(secret);
    const tampered = token.slice(0, -4) + 'AAAA';
    expect(await verifySession(tampered, secret)).toBe(false);
  });

  it('verifySession returns false for an expired token', async () => {
    const token = await signSession(secret, -60);
    expect(await verifySession(token, secret)).toBe(false);
  });

  it('checkPassword rejects wrong password and rate limiter blocks after 5 failures', () => {
    expect(checkPassword('wrong', 'correct-pass')).toBe(false);
    expect(checkPassword('correct-pass', 'correct-pass')).toBe(true);

    let now = 1000;
    const limiter = new RateLimiter(5, 60_000, () => now);
    for (let i = 0; i < 5; i++) {
      expect(limiter.allow('1.2.3.4')).toBe(true);
    }
    expect(limiter.allow('1.2.3.4')).toBe(false);
    now += 61_000;
    expect(limiter.allow('1.2.3.4')).toBe(true);
  });

  it('evaluateGate allows access in prod when APP_PASSWORD is unset (opt-in gate)', async () => {
    const res = await evaluateGate({
      pathname: '/',
      sessionToken: undefined,
      appPassword: '',
      authSecret: '',
      nodeEnv: 'production',
    });
    expect(res.action).toBe('allow');
  });

  it('evaluateGate returns unauthorized for /library/* without session in prod', async () => {
    const res = await evaluateGate({
      pathname: '/library/machiavelli/meta.json',
      sessionToken: undefined,
      appPassword: 'secret',
      authSecret: secret,
      nodeEnv: 'production',
    });
    expect(res.action).toBe('unauthorized');
  });

  it('evaluateGate redirects page routes to /login without session in prod', async () => {
    const res = await evaluateGate({
      pathname: '/',
      sessionToken: undefined,
      appPassword: 'secret',
      authSecret: secret,
      nodeEnv: 'production',
    });
    expect(res.action).toBe('redirect-login');
  });

  it('keeps loopback password-free while requiring Bearer token on non-loopback requests when PANTHEON_MOBILE_TOKEN is set', async () => {
    expect(isLoopbackRequest('localhost:3456')).toBe(true);
    expect(isLoopbackRequest('localhost:3456', '::1')).toBe(true);
    expect(isLoopbackRequest('localhost:3456', '127.0.0.1')).toBe(true);
    expect(isLoopbackRequest('localhost:3456', '::ffff:127.0.0.1')).toBe(true);
    expect(isLoopbackRequest('127.0.0.1:3456', '127.0.0.1')).toBe(true);
    expect(isLoopbackRequest('[::1]:3456', '::1')).toBe(true);
    expect(isLoopbackRequest('100.88.12.4:3456')).toBe(false);
    expect(isLoopbackRequest('10.31.143.232:3456', '127.0.0.1')).toBe(false);
    expect(isLoopbackRequest('localhost:3456', '100.88.12.4')).toBe(false);
    expect(isLoopbackRequest('localhost:3456', '::ffff:10.31.143.55')).toBe(false);
    expect(isLoopbackRequest('localhost:3456', '203.0.113.5, 127.0.0.1')).toBe(false);
    expect(isLoopbackRequest('localhost:3456', '127.0.0.1', '203.0.113.5')).toBe(false);
    expect(isLoopbackRequest('localhost:3456', '127.0.0.1', null, 'pantheon.example.com')).toBe(false);

    const localAllow = await evaluateGate({
      pathname: '/api/archive',
      mobileToken: 'my-secret-mobile-token',
      isLoopback: true,
      nodeEnv: 'production',
    });
    expect(localAllow.action).toBe('allow');

    const remoteDenied = await evaluateGate({
      pathname: '/api/archive',
      mobileToken: 'my-secret-mobile-token',
      isLoopback: false,
      nodeEnv: 'production',
    });
    expect(remoteDenied.action).toBe('unauthorized');

    const remoteWrong = await evaluateGate({
      pathname: '/api/archive',
      authorizationHeader: 'Bearer wrong-token',
      mobileToken: 'my-secret-mobile-token',
      isLoopback: false,
      nodeEnv: 'production',
    });
    expect(remoteWrong.action).toBe('unauthorized');

    const remoteAllow = await evaluateGate({
      pathname: '/api/archive',
      authorizationHeader: 'Bearer my-secret-mobile-token',
      mobileToken: 'my-secret-mobile-token',
      isLoopback: false,
      nodeEnv: 'production',
    });
    expect(remoteAllow.action).toBe('allow');
  });
});
