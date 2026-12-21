import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cleanupCutoff, parseCleanupBatch } from '@/lib/download-link-cleanup';

// A disposable local PostgreSQL instance: never connects to Lovable Cloud, MASV or email.
let directory: string;
let db: ReturnType<typeof postgres>;
let started = false;
const local = (program: string, args: string[]) => {
  const executable = realpathSync(execFileSync('which', [program], { encoding: 'utf8' }).trim());
  return process.getuid?.() === 0
    ? execFileSync('runuser', ['-u', 'nobody', '--', executable, ...args], { stdio: 'pipe' })
    : execFileSync(executable, args, { stdio: 'pipe' });
};
const ORDER = '00000000-0000-4000-8000-000000000001';
const id = (n: number) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`;

beforeAll(async () => {
  directory = mkdtempSync(join(tmpdir(), 'orvell-link-cleanup-'));
  chmodSync(directory, 0o777);
  local('initdb', ['-D', join(directory, 'db'), '-A', 'trust', '-U', 'local_test', '--no-locale']);
  local('pg_ctl', ['-D', join(directory, 'db'), '-l', join(directory, 'postgres.log'), '-o', `-k ${directory} -h '' -p 55441`, '-w', 'start']);
  started = true;
  db = postgres({ host: directory, port: 55441, username: 'local_test', database: 'postgres', max: 1, ssl: false, onnotice: () => {} });
  await db.unsafe(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE orders (id uuid PRIMARY KEY, order_reference text);
    CREATE TABLE order_deliveries (id uuid PRIMARY KEY, order_id uuid NOT NULL REFERENCES orders(id), delivery_version text, status text, dispatched_at timestamptz);
    CREATE TABLE delivery_download_links (delivery_id uuid PRIMARY KEY REFERENCES order_deliveries(id), link_id text, url_ciphertext text, url_fingerprint text, erased_at timestamptz);
    CREATE TABLE order_internal_notes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL, author_id uuid, note text NOT NULL);
  `);
  await db.unsafe(readFileSync('drizzle/migrations/0020_erase_expired_download_links.sql', 'utf8'));
}, 20000);

afterAll(async () => {
  if (db) await db.end();
  if (started) local('pg_ctl', ['-D', join(directory, 'db'), '-m', 'immediate', '-w', 'stop']);
  if (directory) rmSync(directory, { recursive: true, force: true });
});

async function delivery(n: number, status: string, ageDays: number | null, ciphertext: string | null = `sealed-${n}`) {
  await db`INSERT INTO order_deliveries VALUES (${id(n)}, ${ORDER}, ${String(n)}, ${status}, ${ageDays === null ? null : db`now() - ${`${ageDays} days`}::interval`})`;
  await db`INSERT INTO delivery_download_links (delivery_id, link_id, url_ciphertext, url_fingerprint) VALUES (${id(n)}, ${`link-${n}`}, ${ciphertext}, ${`fp-${n}`})`;
}
const run = async (limit = 200) => (await db`SELECT erase_expired_download_links(now() - interval '90 days', ${limit}) AS r`)[0]!['r'] as { erased: number; remaining: number };
const sealed = async () => (await db<{ link_id: string }[]>`SELECT link_id FROM delivery_download_links WHERE url_ciphertext IS NOT NULL ORDER BY link_id`).map((row) => row.link_id);

beforeEach(async () => {
  await db.unsafe(`TRUNCATE order_internal_notes, delivery_download_links, order_deliveries, orders; INSERT INTO orders VALUES ('${ORDER}', 'ORV-TEST')`);
});

describe('90-day download link cleanup', () => {
  it('puts the cutoff exactly 90 days before now', () => {
    expect(cleanupCutoff(new Date('2027-04-01T00:00:00Z')).toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });

  it('treats an unexpected answer as a failure', () => {
    expect(parseCleanupBatch({ erased: 2, remaining: 0 })).toEqual({ erased: 2, remaining: 0 });
    expect(() => parseCleanupBatch(null)).toThrow();
    expect(() => parseCleanupBatch({ erased: '2', remaining: 0 })).toThrow();
  });

  it('erases only links whose own delivery was sent more than 90 days ago', async () => {
    await delivery(1, 'dispatched', 91);
    await delivery(2, 'downloaded', 120);
    await delivery(3, 'dispatched', 89);
    await delivery(4, 'approved', null);
    await delivery(5, 'superseded', 10);
    expect(await run()).toEqual({ erased: 2, remaining: 0 });
    expect(await sealed()).toEqual(['link-3', 'link-4', 'link-5']);
    const erased = await db`SELECT link_id, url_fingerprint, erased_at FROM delivery_download_links WHERE delivery_id = ${id(1)}`;
    expect(erased[0]).toMatchObject({ link_id: 'link-1', url_fingerprint: 'fp-1' });
    expect(erased[0]?.['erased_at']).not.toBeNull();
  });

  it('keeps every order and delivery record and their status, and notes each erasure once without the link', async () => {
    await delivery(1, 'dispatched', 100);
    await run();
    expect(await run()).toEqual({ erased: 0, remaining: 0 });
    expect((await db`SELECT count(*)::int AS n FROM orders`)[0]?.['n']).toBe(1);
    expect((await db`SELECT status FROM order_deliveries`)[0]?.['status']).toBe('dispatched');
    expect((await db`SELECT count(*)::int AS n FROM delivery_download_links`)[0]?.['n']).toBe(1);
    const notes = await db<{ note: string }[]>`SELECT note FROM order_internal_notes`;
    expect(notes).toHaveLength(1);
    expect(notes[0]?.note).toContain('Delivery 1');
    expect(notes[0]?.note).not.toContain('sealed-1');
  });

  it('leaves the time of an earlier erasure alone', async () => {
    await delivery(1, 'downloaded', 200, null);
    await db`UPDATE delivery_download_links SET erased_at = '2026-01-01T00:00:00Z'`;
    expect(await run()).toEqual({ erased: 0, remaining: 0 });
    expect(((await db`SELECT erased_at FROM delivery_download_links`)[0]?.['erased_at'] as Date).toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });

  it('works through a backlog in batches, oldest first', async () => {
    await delivery(1, 'dispatched', 95);
    await delivery(2, 'dispatched', 300);
    await delivery(3, 'dispatched', 150);
    expect(await run(2)).toEqual({ erased: 2, remaining: 1 });
    expect(await sealed()).toEqual(['link-1']);
    expect(await run(2)).toEqual({ erased: 1, remaining: 0 });
  });

  it('refuses to erase anything younger than 90 days, whatever it is asked', async () => {
    await delivery(1, 'dispatched', 30);
    await expect(db`SELECT erase_expired_download_links(now() - interval '7 days', 200)`).rejects.toThrow(/at least 90 days/);
    await expect(db`SELECT erase_expired_download_links(NULL, 200)`).rejects.toThrow(/at least 90 days/);
    expect(await sealed()).toEqual(['link-1']);
  });
});
