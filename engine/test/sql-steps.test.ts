import { describe, expect, test } from 'vitest';
import type { LoadedLevel, SetupStep, SqlExecutor, TemplateContext } from '@quest/shared';
import { runSetup } from '../src/setup.js';
import { runFixtureSteps } from '../src/verify/behavior.js';
import type { RedisManager } from '../src/redis.js';

const ctx: TemplateContext = {
  player: { id: 'p-1', name: 'Asha' },
  level: { id: 'lvl' },
  chapter: { id: 'ch' },
};

function levelWith(setup: SetupStep[]): LoadedLevel {
  return { level: { setup } } as unknown as LoadedLevel;
}

/** One shared log so the order of Redis and SQL steps is visible. */
function fakes(failSql?: string) {
  const log: string[] = [];
  const redis = {
    send: async (argv: string[]) => {
      log.push(`redis ${argv.join(' ')}`);
      return 'OK';
    },
  } as unknown as RedisManager;
  const sql: SqlExecutor = {
    query: async (text) => {
      log.push(`sql ${text}`);
      if (failSql && text.includes(failSql)) throw new Error('relation does not exist');
    },
    close: async () => undefined,
  };
  return { log, redis, sql };
}

const steps: SetupStep[] = [
  { cmd: ['SET', 'a', '1'] },
  { sql: "DELETE FROM vault.keys WHERE owner = '{{player.id}}'; SELECT 1;" },
  { cmd: ['SET', 'b', '2'] },
];

describe('runSetup with an SQL executor', () => {
  test('runs Redis and SQL steps in list order and renders templates', async () => {
    const f = fakes();
    const r = await runSetup(levelWith(steps), ctx, f.redis, f.sql);
    expect(f.log).toEqual([
      'redis SET a 1',
      "sql DELETE FROM vault.keys WHERE owner = 'p-1'; SELECT 1;",
      'redis SET b 2',
    ]);
    expect(r).toEqual({ ran: 3, skipped: [] });
  });

  test('script steps are still skipped and listed; sql steps count as ran', async () => {
    const f = fakes();
    const r = await runSetup(
      levelWith([{ sql: 'SELECT 1' }, { script: 'x.js' } as unknown as SetupStep]),
      ctx,
      f.redis,
      f.sql,
    );
    expect(r).toEqual({ ran: 1, skipped: [{ index: 1, kind: 'script' }] });
  });

  test('a failing sql step stops the setup and throws', async () => {
    const f = fakes('DELETE');
    await expect(runSetup(levelWith(steps), ctx, f.redis, f.sql)).rejects.toThrow(
      /setup step 2 \(sql\) failed: relation does not exist/,
    );
    expect(f.log.some((l) => l === 'redis SET b 2')).toBe(false);
  });

  test('without an executor the sql step is skipped, as before', async () => {
    const f = fakes();
    const r = await runSetup(levelWith(steps), ctx, f.redis);
    expect(r).toEqual({ ran: 2, skipped: [{ index: 1, kind: 'sql' }] });
    expect(f.log).toEqual(['redis SET a 1', 'redis SET b 2']);
  });
});

describe('runFixtureSteps with an SQL executor', () => {
  test('runs steps in order', async () => {
    const f = fakes();
    const err = await runFixtureSteps(
      [{ cmd: ['DEL', 'k'] }, { sql: 'DELETE FROM t' }, { cmd: ['SET', 'k', '1'] }],
      (argv) => f.redis.send(argv),
      f.sql,
    );
    expect(err).toBeNull();
    expect(f.log).toEqual(['redis DEL k', 'sql DELETE FROM t', 'redis SET k 1']);
  });

  test('a failing sql step reports its number and stops', async () => {
    const f = fakes('BAD');
    const err = await runFixtureSteps(
      [{ cmd: ['DEL', 'k'] }, { sql: 'BAD' }, { cmd: ['SET', 'k', '1'] }],
      (argv) => f.redis.send(argv),
      f.sql,
    );
    expect(err).toBe('fixtures step 2 failed: relation does not exist');
    expect(f.log).toEqual(['redis DEL k', 'sql BAD']);
  });

  test('without an executor an sql step is refused, never skipped', async () => {
    const f = fakes();
    const err = await runFixtureSteps([{ sql: 'DELETE FROM t' }], (argv) => f.redis.send(argv));
    expect(err).toBe('fixtures step 1 is a sql step, which the engine cannot run yet');
  });

  test('a script step keeps the refusal even with an executor', async () => {
    const f = fakes();
    const err = await runFixtureSteps(
      [{ script: 'x.js' } as unknown as SetupStep],
      (argv) => f.redis.send(argv),
      f.sql,
    );
    expect(err).toBe('fixtures step 1 is a script step, which the engine cannot run yet');
  });
});
