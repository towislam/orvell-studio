import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cleanupCutoff, parseCleanupBatch, runCleanupBatches } from '@/lib/download-link-cleanup';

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
// Each test delivery sits on its own order unless a test puts two on one.
const orderId = (n: number) => `00000000-0000-4000-8000-0000000009${String(n).padStart(2, '0')}`;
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
    CREATE TABLE order_deliveries (id uuid PRIMARY KEY, order_id uuid NOT NULL REFERENCES orders(id), delivery_version text, status text, dispatched_at timestamptz, staged_at timestamptz NOT NULL DEFAULT now(), download_link_received_at timestamptz, download_email_sent_at timestamptz);
    CREATE TABLE delivery_download_links (delivery_id uuid PRIMARY KEY REFERENCES order_deliveries(id), link_id text, url_ciphertext text, url_fingerprint text, erased_at timestamptz);
    CREATE TABLE order_internal_notes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL, author_id uuid, note text NOT NULL);
    CREATE TABLE order_retention_events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES orders(id), kind text NOT NULL, ref text NOT NULL, status text, occurred_at timestamptz NOT NULL, event_id text NOT NULL UNIQUE DEFAULT gen_random_uuid()::text, created_at timestamptz NOT NULL DEFAULT now());
  `);
  await db.unsafe(readFileSync('drizzle/migrations/0020_erase_expired_download_links.sql', 'utf8'));
  await db.unsafe(readFileSync('drizzle/migrations/0021_download_link_cleanup_daily_limit_and_protection.sql', 'utf8'));
}, 20000);

afterAll(async () => {
  if (db) await db.end();
  if (started) local('pg_ctl', ['-D', join(directory, 'db'), '-m', 'immediate', '-w', 'stop']);
  if (directory) rmSync(directory, { recursive: true, force: true });
});

async function delivery(n: number, status: string, ageDays: number | null, ciphertext: string | null = `sealed-${n}`, options: { order?: number; emailSent?: boolean } = {}) {
  const order = orderId(options.order ?? n);
  const sent = ageDays === null ? null : db`now() - ${`${ageDays} days`}::interval`;
  await db`INSERT INTO orders VALUES (${order}, ${`ORV-TEST-${options.order ?? n}`}) ON CONFLICT DO NOTHING`;
  await db`INSERT INTO order_deliveries (id, order_id, delivery_version, status, dispatched_at, staged_at, download_link_received_at, download_email_sent_at)
    VALUES (${id(n)}, ${order}, ${String(n)}, ${status}, ${sent}, now() - ${`${400 - n} days`}::interval, ${sent}, ${options.emailSent === false ? null : sent})`;
  await db`INSERT INTO delivery_download_links (delivery_id, link_id, url_ciphertext, url_fingerprint) VALUES (${id(n)}, ${`link-${n}`}, ${ciphertext}, ${`fp-${n}`})`;
}
type Answer = { erased: number; remaining: number; protected: number; run_day: string; run_total: number; limit_reached: boolean };
const answer = async (limit = 200) => (await db`SELECT erase_expired_download_links(now() - interval '90 days', ${limit}) AS r`)[0]!['r'] as Answer;
const run = async (limit = 200) => { const { erased, remaining } = await answer(limit); return { erased, remaining }; };
const sealed = async () => (await db<{ link_id: string }[]>`SELECT link_id FROM delivery_download_links WHERE url_ciphertext IS NOT NULL ORDER BY link_id`).map((row) => row.link_id);
const sealedCount = async () => (await db`SELECT count(*)::int AS n FROM delivery_download_links WHERE url_ciphertext IS NOT NULL`)[0]!['n'] as number;
/** Records a retention fact on a test order; minutesAgo orders the facts in time. */
const fact = (order: number, kind: string, ref: string, status: string | null, minutesAgo: number) =>
  db`INSERT INTO order_retention_events (order_id, kind, ref, status, occurred_at) VALUES (${orderId(order)}, ${kind}, ${ref}, ${status}, now() - ${`${minutesAgo} minutes`}::interval)`;
/** Many expired, emailed, unprotected links at once. */
const backlog = (total: number) => db.unsafe(`
  WITH o AS (INSERT INTO orders SELECT gen_random_uuid(), 'ORV-BULK-' || g FROM generate_series(1, ${total}) g RETURNING id),
  d AS (INSERT INTO order_deliveries (id, order_id, delivery_version, status, dispatched_at, download_link_received_at, download_email_sent_at)
        SELECT gen_random_uuid(), id, '1', 'dispatched', now() - interval '120 days', now(), now() FROM o RETURNING id)
  INSERT INTO delivery_download_links (delivery_id, link_id, url_ciphertext, url_fingerprint) SELECT id, 'bulk-' || id, 'sealed', 'fp' FROM d`);
const batch = async () => parseCleanupBatch(await answer());

beforeEach(async () => {
  await db.unsafe('TRUNCATE download_link_cleanup_runs, order_retention_events, order_internal_notes, delivery_download_links, order_deliveries, orders');
});

describe('90-day download link cleanup', () => {
  it('puts the cutoff exactly 90 days before now', () => {
    expect(cleanupCutoff(new Date('2027-04-01T00:00:00Z')).toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });

  it('treats an unexpected answer as a failure', () => {
    const good = { erased: 2, remaining: 0, protected: 1, run_day: '2027-04-01', run_total: 2, limit_reached: false };
    expect(parseCleanupBatch(good)).toEqual({ erased: 2, remaining: 0, protected: 1, runDay: '2027-04-01', runTotal: 2, limitReached: false });
    expect(() => parseCleanupBatch({ ...good, run_total: 1001 })).toThrow();
    expect(() => parseCleanupBatch({ erased: 2, remaining: 0 })).toThrow();
    expect(() => parseCleanupBatch(null)).toThrow();
    expect(() => parseCleanupBatch({ ...good, erased: '2' })).toThrow();
  });

  it('erases only links whose own delivery was sent more than 90 days ago', async () => {
    await delivery(1, 'dispatched', 91);
    await delivery(2, 'downloaded', 120);
    await delivery(3, 'dispatched', 89);
    await delivery(4, 'approved', null);
    await delivery(5, 'superseded', 10);
    expect(await answer()).toMatchObject({ erased: 2, remaining: 0, protected: 0, run_total: 2, limit_reached: false });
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

  describe('strict daily limit', () => {
    it('erases at most 1,000 links in one day, then nothing more until the next day', async () => {
      await backlog(1205);
      const day = await runCleanupBatches(batch);
      expect(day).toMatchObject({ erased: 1000, remaining: 205, runTotal: 1000, limitReached: true });
      expect(await answer()).toMatchObject({ erased: 0, remaining: 205, run_total: 1000, limit_reached: true });
      expect(await answer(5000)).toMatchObject({ erased: 0, run_total: 1000 });
      expect(await sealedCount()).toBe(205);
      expect((await db`SELECT count(*)::int AS n FROM order_internal_notes`)[0]?.['n']).toBe(1000);
      // The next scheduled day starts a new count.
      await db`UPDATE download_link_cleanup_runs SET run_day = run_day - 1`;
      expect(await runCleanupBatches(batch)).toMatchObject({ erased: 205, remaining: 0, runTotal: 205, limitReached: false });
      expect((await db`SELECT run_day, erased FROM download_link_cleanup_runs ORDER BY run_day`).map((row) => row['erased'])).toEqual([1000, 205]);
    }, 30000);

    it('keeps one count through repeated retries, so the limit is never reset', async () => {
      await backlog(2600);
      let calls = 0;
      const failsOnThird = async () => {
        calls += 1;
        if (calls % 3 === 0) throw new Error('connection lost');
        return batch();
      };
      // The step is attempted three times; each attempt starts its batches from the beginning.
      await expect(runCleanupBatches(failsOnThird)).rejects.toThrow('connection lost');
      await expect(runCleanupBatches(failsOnThird)).rejects.toThrow('connection lost');
      const last = await runCleanupBatches(failsOnThird).catch(() => null);
      await runCleanupBatches(batch);
      await runCleanupBatches(batch);
      expect(last === null || last.runTotal <= 1000).toBe(true);
      expect(await sealedCount()).toBe(1600);
      expect((await db`SELECT erased FROM download_link_cleanup_runs`)[0]?.['erased']).toBe(1000);
    }, 30000);

    it('recovers from a batch that fails halfway: nothing is half-erased or half-counted', async () => {
      await delivery(1, 'dispatched', 300);
      await delivery(2, 'dispatched', 200);
      await delivery(3, 'dispatched', 100);
      await db.unsafe(`
        CREATE FUNCTION fail_second_note() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
          IF NEW.order_id = '${orderId(2)}' THEN RAISE EXCEPTION 'note could not be saved'; END IF; RETURN NEW; END $$;
        CREATE TRIGGER fail_second_note BEFORE INSERT ON order_internal_notes FOR EACH ROW EXECUTE FUNCTION fail_second_note();`);
      try {
        await expect(answer()).rejects.toThrow(/note could not be saved/);
        expect(await sealed()).toEqual(['link-1', 'link-2', 'link-3']);
        expect((await db`SELECT count(*)::int AS n FROM order_internal_notes`)[0]?.['n']).toBe(0);
        expect((await db`SELECT COALESCE(sum(erased), 0)::int AS n FROM download_link_cleanup_runs`)[0]?.['n']).toBe(0);
      } finally {
        await db.unsafe('DROP TRIGGER fail_second_note ON order_internal_notes; DROP FUNCTION fail_second_note()');
      }
      expect(await answer()).toMatchObject({ erased: 3, remaining: 0, run_total: 3 });
      expect((await db`SELECT count(*)::int AS n FROM order_internal_notes`)[0]?.['n']).toBe(3);
    });

    it('cannot be recorded above 1,000 even by a direct change', async () => {
      await answer();
      await expect(db`UPDATE download_link_cleanup_runs SET erased = 1001`).rejects.toThrow(/check/);
    });
  });

  describe('protected orders', () => {
    it('erases an ordinary expired link', async () => {
      await delivery(1, 'downloaded', 91);
      expect(await answer()).toMatchObject({ erased: 1, remaining: 0, protected: 0 });
      expect(await sealed()).toEqual([]);
    });

    it('keeps the link while a dispute is open, and erases it once the dispute is closed', async () => {
      await delivery(1, 'dispatched', 120);
      await delivery(2, 'dispatched', 120);
      await fact(1, 'dispute', 'dp_1', 'needs_response', 60);
      await fact(2, 'dispute', 'dp_2', null, 60);
      expect(await answer()).toMatchObject({ erased: 0, remaining: 0, protected: 2 });
      await fact(1, 'dispute', 'dp_1', 'under_review', 30);
      expect(await answer()).toMatchObject({ erased: 0, protected: 2 });
      await fact(1, 'dispute', 'dp_1', 'won', 5);
      expect(await answer()).toMatchObject({ erased: 1, protected: 1 });
      expect(await sealed()).toEqual(['link-2']);
      await fact(2, 'dispute', 'dp_2', 'lost', 1);
      expect(await answer()).toMatchObject({ erased: 1, protected: 0 });
    });

    it('keeps the link while any one of several disputes is still open', async () => {
      await delivery(1, 'dispatched', 120);
      await fact(1, 'dispute', 'dp_a', 'won', 60);
      await fact(1, 'dispute', 'dp_b', 'under_review', 50);
      expect(await answer()).toMatchObject({ erased: 0, protected: 1 });
    });

    it('keeps the link during a retention hold, erases it after release, and keeps it again if the hold is placed again', async () => {
      await delivery(1, 'dispatched', 120);
      await delivery(2, 'dispatched', 120);
      await fact(1, 'hold_placed', 'hold_placed', null, 60);
      await fact(2, 'hold_placed', 'hold_placed', null, 60);
      await fact(2, 'hold_released', 'hold_released', null, 40);
      await fact(2, 'hold_placed', 'hold_placed', null, 20);
      expect(await answer()).toMatchObject({ erased: 0, protected: 2 });
      await fact(1, 'hold_released', 'hold_released', null, 1);
      expect(await answer()).toMatchObject({ erased: 1, protected: 1 });
      expect(await sealed()).toEqual(['link-2']);
    });

    it('keeps the link while a refund is unfinished', async () => {
      await delivery(1, 'dispatched', 120);
      await fact(1, 'refund', 're_1', 'pending', 60);
      expect(await answer()).toMatchObject({ erased: 0, protected: 1 });
      await fact(1, 'refund', 're_1', 'succeeded', 1);
      expect(await answer()).toMatchObject({ erased: 1, protected: 0 });
    });

    it('keeps the link while a later correction or rejection on the same order is unresolved', async () => {
      await delivery(1, 'dispatched', 120, 'sealed-1', { order: 1 });
      await delivery(2, 'rejected', null, null, { order: 1 });
      expect(await answer()).toMatchObject({ erased: 0, protected: 1 });
      await db`UPDATE order_deliveries SET status = 'staged' WHERE id = ${id(2)}`;
      expect(await answer()).toMatchObject({ erased: 0, protected: 1 });
      await db`UPDATE order_deliveries SET status = 'dispatched', dispatched_at = now() WHERE id = ${id(2)}`;
      expect(await answer()).toMatchObject({ erased: 1, protected: 0 });
    });

    it('keeps the link while its delivery email has never gone out', async () => {
      await delivery(1, 'dispatched', 120, 'sealed-1', { emailSent: false });
      expect(await answer()).toMatchObject({ erased: 0, protected: 1 });
      await db`UPDATE order_deliveries SET download_email_sent_at = now() WHERE id = ${id(1)}`;
      expect(await answer()).toMatchObject({ erased: 1, protected: 0 });
    });

    it('never erases a protected link early: protection does not shorten the 90 days', async () => {
      await delivery(1, 'dispatched', 30);
      await fact(1, 'dispute', 'dp_1', 'won', 5);
      expect(await answer()).toMatchObject({ erased: 0, remaining: 0, protected: 0 });
      expect(await sealed()).toEqual(['link-1']);
    });
  });
});
