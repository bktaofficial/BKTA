import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import type http from 'node:http';
import type { AddressInfo } from 'node:net';

process.env.BKTA_NO_AUTOSTART = 'true';
process.env.NODE_ENV = 'test';

import {
  consumeOAuthState,
  createOAuthState,
  getRedirectUri,
  getSocialSessionTokens,
  isAllowedRequestOrigin,
  parseCookies,
  removeSocialPlatformFromSession,
  renderOAuthCallbackHtml,
  saveSocialSessionToken,
} from '../server/oauthHelpers';

let httpServer: http.Server;
let baseUrl = '';

before(async () => {
  const { createBktaServer } = await import('../server.ts');
  const created = await createBktaServer();
  httpServer = created.httpServer;
  await new Promise<void>((resolve) => {
    httpServer.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = httpServer.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  if (httpServer) {
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  }
});

test('Server health and payment config routes respond cleanly', async () => {
  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthRes.status, 200);
  const healthJson = (await healthRes.json()) as { ok: boolean };
  assert.equal(healthJson.ok, true);

  const payCfgRes = await fetch(`${baseUrl}/api/payments/config`);
  assert.equal(payCfgRes.status, 200);
  const payCfgJson = (await payCfgRes.json()) as {
    standardFeePkr: number;
    disclaimers: { en: string; ur: string };
  };
  assert.equal(typeof payCfgJson.standardFeePkr, 'number');
  assert.ok(payCfgJson.disclaimers.en.includes('does not guarantee casting'));
});

test('Protected Social OAuth and Gemini AI endpoints enforce authentication (401 without Bearer token)', async () => {
  const routes: { method: string; path: string; body?: unknown }[] = [
    { method: 'GET', path: '/api/social/config' },
    { method: 'GET', path: '/api/social/oauth/instagram/url' },
    { method: 'GET', path: '/api/social/oauth/facebook/url' },
    { method: 'GET', path: '/api/social/oauth/tiktok/url' },
    { method: 'POST', path: '/api/social/sync', body: { platform: 'instagram' } },
    { method: 'POST', path: '/api/social/disconnect', body: { platform: 'instagram' } },
    { method: 'POST', path: '/api/growth/ai-advisor', body: { horizon: 'weekly' } },
    { method: 'POST', path: '/api/growth/ai-content', body: { platform: 'instagram' } },
  ];

  for (const r of routes) {
    const resp = await fetch(`${baseUrl}${r.path}`, {
      method: r.method,
      headers: r.body ? { 'Content-Type': 'application/json' } : undefined,
      body: r.body ? JSON.stringify(r.body) : undefined,
    });
    assert.equal(resp.status, 401, `${r.method} ${r.path} must return 401 when unauthenticated`);
  }
});

test('OAuth callback route handles denied authorization safely with postMessage origin scoping', async () => {
  const resp = await fetch(`${baseUrl}/auth/social/callback?error=access_denied`);
  assert.equal(resp.status, 400);
  const html = await resp.text();
  assert.ok(html.includes('OAUTH_AUTH_ERROR'));
  assert.ok(html.includes('window.location.origin'));
  assert.equal(html.includes('access_token'), false);
});

test('OAuth CSRF state/nonce verification rejects replays, mismatches, and binds session tokens cleanly', () => {
  // Mismatched nonce burns the pending state immediately
  const tamperedPair = createOAuthState('instagram');
  const badNonce = consumeOAuthState(tamperedPair.state, 'wrong_nonce');
  assert.equal(badNonce.valid, false);
  assert.equal(consumeOAuthState(tamperedPair.state, tamperedPair.nonce).valid, false);

  // Valid pair passes once and rejects replay
  const { state, nonce } = createOAuthState('instagram');
  const okCheck = consumeOAuthState(state, nonce);
  assert.equal(okCheck.valid, true);
  assert.equal(okCheck.platform, 'instagram');

  const replay = consumeOAuthState(state, nonce);
  assert.equal(replay.valid, false);

  // Cookie parser & session store lifecycle
  const parsed = parseCookies('a=1; bkta_social_sid=sid_abc%20123; Path=/');
  assert.equal(parsed['bkta_social_sid'], 'sid_abc 123');

  saveSocialSessionToken('sess_test_1', {
    platform: 'tiktok',
    accessToken: 'tok_secret_never_leaked',
    handle: '@bkta_test',
    displayName: 'BKTA TikTok',
    permissionsScope: 'user.info.basic',
    expiresAtMs: Date.now() + 60000,
    connectedAtIso: new Date().toISOString(),
  });
  const tokens = getSocialSessionTokens('sess_test_1');
  assert.equal(tokens.tiktok?.handle, '@bkta_test');

  removeSocialPlatformFromSession('sess_test_1', 'tiktok');
  assert.equal(getSocialSessionTokens('sess_test_1').tiktok, undefined);

  const callbackHtml = renderOAuthCallbackHtml(true, {
    platform: 'instagram',
    handle: '@bkta',
    displayName: 'BKTA',
  });
  assert.ok(callbackHtml.includes('window.opener.postMessage'));
  assert.ok(callbackHtml.includes('window.location.origin'));
  assert.equal(callbackHtml.includes('tok_secret_never_leaked'), false);

  const redirect = getRedirectUri('/auth/social/callback');
  assert.ok(redirect.endsWith('/auth/social/callback'));
  assert.equal(isAllowedRequestOrigin('https://evil.example.com'), false);
});

test('Android Digital Asset Links, app-version auto-sync, and Android Studio ZIP endpoints serve valid output', async () => {
  const versionRes = await fetch(`${baseUrl}/api/app-version`);
  assert.equal(versionRes.status, 200);
  const versionJson = (await versionRes.json()) as {
    version: string;
    buildId: string;
    packageName: string;
    liveSync: string;
    autoUpdate: boolean;
    publicAppUrl: string;
    publicRegisterUrl: string;
  };
  assert.equal(versionJson.packageName, 'com.aistudio.bkta.kqzmrt');
  assert.equal(versionJson.autoUpdate, true);
  assert.equal(versionJson.liveSync, 'firestore-realtime');
  assert.ok(versionJson.buildId.length > 5);
  assert.ok(versionJson.publicAppUrl.startsWith('https://'));
  assert.ok(versionJson.publicRegisterUrl.endsWith('/#register'));

  const assetLinksRes = await fetch(`${baseUrl}/.well-known/assetlinks.json`);
  assert.equal(assetLinksRes.status, 200);
  const assetLinks = (await assetLinksRes.json()) as Array<{
    target: { package_name: string };
  }>;
  assert.equal(assetLinks[0]?.target?.package_name, 'com.aistudio.bkta.kqzmrt');

  const zipRes = await fetch(`${baseUrl}/api/android/project.zip`);
  assert.equal(zipRes.status, 200);
  assert.equal(zipRes.headers.get('content-type'), 'application/zip');
  const buf = Buffer.from(await zipRes.arrayBuffer());
  assert.ok(buf.length > 2000);
  assert.equal(buf[0], 0x50); // 'P'
  assert.equal(buf[1], 0x4b); // 'K'
  const textView = buf.toString('utf8');
  assert.ok(textView.includes('BKTA-Android/app/build.gradle.kts'));
  assert.ok(textView.includes('BKTA-Android/app/src/main/java/com/aistudio/bkta/kqzmrt/MainActivity.kt'));
  assert.ok(textView.includes('checkForSoftwareUpdate'));
  assert.ok(textView.includes('BKTA_BASE_URL'));
});


