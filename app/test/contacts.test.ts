import { rmSync } from 'node:fs';
import { createClient } from 'redis';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import {
  REDIS_URL,
  startApp,
  startStubEngine,
  tempDir,
  type RunningApp,
  type StubEngine,
} from './harness.js';

// Chapter 5b app surface (C5b): the four contacts routes on their baselines (every slot inactive). The baselines are
// the incident: plain JSON in Redis, and KEYS in the cleanup. The learner's sealed versions are graded by the level
// verifiers through the runner (scripts/check/C5b.sh), not here. College c-98 is reserved for this test.

let engine: StubEngine;
let app: RunningApp;
let ws: string;
let logDir: string;
const redis = createClient({ url: REDIS_URL });

interface Res {
  status: number;
  body: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
}

async function call(p: string, init?: RequestInit): Promise<Res> {
  const res = await fetch(`${app.url}${p}`, init);
  const text = await res.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, body: body as Res['body'] };
}
const put = (p: string, body: unknown): Promise<Res> =>
  call(p, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

async function cleanup(): Promise<void> {
  const keys: string[] = [];
  for await (const page of redis.scanIterator({ MATCH: 'contact:c-98:*', COUNT: 100 }))
    keys.push(...page);
  if (keys.length > 0) await redis.del(keys);
}

beforeAll(async () => {
  await redis.connect();
  await cleanup();
  ws = tempDir('ws-ch5b');
  logDir = tempDir('logs-ch5b');
  engine = await startStubEngine({ target: { redisUrl: REDIS_URL }, activeSlots: [] });
  app = await startApp({ engineUrl: engine.url, workspaceDir: ws, logDir });
}, 30_000);

afterAll(async () => {
  await app?.stop();
  await engine?.close();
  await cleanup();
  await redis.close();
  rmSync(ws, { recursive: true, force: true });
  rmSync(logDir, { recursive: true, force: true });
});

describe('registry rows', () => {
  test('the four Chapter 5b slots declare the contracted file and signature', async () => {
    const { SLOTS } = await import('../src/slots/registry.js');
    const rows = Object.fromEntries(SLOTS.map((s) => [s.name, `${s.file} ${s.signature}`]));
    expect(rows).toMatchObject({
      'contacts.saveContact': 'ch5b/contact-save.js (deps, collegeId, userId, contact)',
      'contacts.readContact': 'ch5b/contact-read.js (deps, collegeId, userId)',
      'contacts.rotateKeys': 'ch5b/contact-rotate.js (deps, collegeId)',
      'contacts.forgetCollege': 'ch5b/contact-forget.js (deps, collegeId)',
    });
  });
});

describe('baselines: the incident as the app ships it', () => {
  const contact = { phone: '+91 90000 00009', email: 'gul.gowda43@sit.example' };

  test('save writes plain JSON and answers kid "plaintext"; read gives it back', async () => {
    const r = await put('/app/contacts/c-98/u-000009', contact);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ key: 'contact:c-98:u-000009', kid: 'plaintext' });
    expect(JSON.parse((await redis.get('contact:c-98:u-000009')) ?? 'null')).toEqual(contact);
    const g = await call('/app/contacts/c-98/u-000009');
    expect(g.status).toBe(200);
    expect(g.body).toEqual(contact);
  });

  test('a missing contact is 404; a sealed one asks for the learner code (409)', async () => {
    expect((await call('/app/contacts/c-98/u-999999')).status).toBe(404);
    await redis.set(
      'contact:c-98:u-000010',
      'v1.c-98-k1.AAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA.AAAA',
    );
    const r = await call('/app/contacts/c-98/u-000010');
    expect(r.status).toBe(409);
    expect(r.body.error).toBe('sealed_contact');
  });

  test('rotate has nothing to re-seal; forget removes the college and answers the count', async () => {
    const rot = await call('/app/contacts/c-98/rotate', { method: 'POST' });
    expect(rot.status).toBe(200);
    expect(rot.body).toEqual({ collegeId: 'c-98', resealed: 0 });
    await redis.set('contact:c-98:u-000011', '{}');
    const del = await call('/app/contacts/c-98', { method: 'DELETE' });
    expect(del.status).toBe(200);
    expect(del.body).toEqual({ collegeId: 'c-98', removed: 3 });
    expect(
      await redis.exists([
        'contact:c-98:u-000009',
        'contact:c-98:u-000010',
        'contact:c-98:u-000011',
      ]),
    ).toBe(0);
  });
});

describe('route validation', () => {
  test('college and user ids, and the body', async () => {
    const ok = { phone: '+91 90000 00009', email: 'a@sit.example' };
    expect((await put('/app/contacts/gomti/u-000009', ok)).status).toBe(400);
    expect((await put('/app/contacts/c-98/9', ok)).status).toBe(400);
    expect((await put('/app/contacts/c-98/u-000009', { phone: '1' })).status).toBe(400);
    expect((await put('/app/contacts/c-98/u-000009', { phone: '', email: 'x' })).status).toBe(400);
    expect((await call('/app/contacts/c-9/u-000009')).status).toBe(400);
    expect((await call('/app/contacts/game:x/rotate', { method: 'POST' })).status).toBe(400);
    expect((await call('/app/contacts/c-*', { method: 'DELETE' })).status).toBe(400);
  });
});
