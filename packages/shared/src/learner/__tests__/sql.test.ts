import { describe, expect, it } from 'vitest';
import { createSqlExecutor, type SqlPoolLike } from '../sql.js';

function stub() {
  const calls: string[] = [];
  const state = { made: 0, ended: 0, urls: [] as string[] };
  const makePool = (url: string): SqlPoolLike => {
    state.made += 1;
    state.urls.push(url);
    return {
      query: async (text) => {
        calls.push(text);
        if (text.includes('BOOM')) throw new Error('syntax error');
      },
      end: async () => {
        state.ended += 1;
      },
    };
  };
  return { calls, state, makePool };
}

describe('createSqlExecutor', () => {
  it('does not create a pool until the first query', async () => {
    const s = stub();
    const sql = createSqlExecutor('postgres://x/y', s.makePool);
    expect(s.state.made).toBe(0);
    await sql.query('SELECT 1');
    await sql.query('SELECT 2');
    expect(s.state.made).toBe(1);
    expect(s.state.urls).toEqual(['postgres://x/y']);
  });

  it('passes the text through untouched, several statements in one call', async () => {
    const s = stub();
    const sql = createSqlExecutor('postgres://x/y', s.makePool);
    const text =
      "CREATE SCHEMA IF NOT EXISTS vault; DELETE FROM vault.keys; INSERT INTO vault.keys VALUES ('a');";
    await sql.query(text);
    expect(s.calls).toEqual([text]);
  });

  it('rejects with the database error', async () => {
    const s = stub();
    const sql = createSqlExecutor('postgres://x/y', s.makePool);
    await expect(sql.query('BOOM')).rejects.toThrow('syntax error');
  });

  it('close() on a never-used executor creates and ends nothing', async () => {
    const s = stub();
    const sql = createSqlExecutor('postgres://x/y', s.makePool);
    await sql.close();
    expect(s.state).toMatchObject({ made: 0, ended: 0 });
    await expect(sql.query('SELECT 1')).rejects.toThrow('closed');
  });

  it('close() ends a used pool once', async () => {
    const s = stub();
    const sql = createSqlExecutor('postgres://x/y', s.makePool);
    await sql.query('SELECT 1');
    await sql.close();
    await sql.close();
    expect(s.state.ended).toBe(1);
  });
});
