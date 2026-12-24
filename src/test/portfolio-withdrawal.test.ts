import { toEngineOrder } from '@/lib/engine-order-feed';
import { describe, expect, it } from 'vitest';
import { portfolioPermissionGranted, portfolioPermissionStatus, withdrawPortfolioPermission } from '@/lib/portfolio-permission';

type Row = { portfolio_permission: boolean | null; portfolio_permission_at: string | null; portfolio_permission_withdrawn_at: string | null; portfolio_permission_withdrawn_by: string | null };
const GIVEN = '2026-12-01T10:00:00.000Z';
const ADMIN = '11111111-1111-4111-8111-111111111111';
const row = (permission: boolean | null): Row => ({ portfolio_permission: permission, portfolio_permission_at: permission === null ? null : GIVEN, portfolio_permission_withdrawn_at: null, portfolio_permission_withdrawn_by: null });

/** A stand-in for the signed-in database client: it applies an update only where the same filters would match. */
function stand(admin: boolean, order: Row | null) {
  const updates: Record<string, unknown>[] = [];
  const client = {
    rpc: async () => ({ data: admin, error: null }),
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: order, error: null }) }) }),
      update: (changes: Record<string, unknown>) => ({ eq: () => ({ is: () => ({ is: () => ({ select: async () => {
        updates.push(changes);
        if (!order || order.portfolio_permission !== true || order.portfolio_permission_withdrawn_at) return { data: [], error: null };
        Object.assign(order, changes);
        return { data: [{ portfolio_permission_withdrawn_at: order.portfolio_permission_withdrawn_at }], error: null };
      } }) }) }) }),
    }),
  };
  return { client: client as never, updates };
}

describe('withdrawing portfolio and marketing permission', () => {
  it('lets an administrator withdraw a YES, keeping the original answer and recording when and by whom', async () => {
    const order = row(true);
    const { client } = stand(true, order);
    const result = await withdrawPortfolioPermission(client, ADMIN, 'order');
    expect(result.outcome).toBe('withdrawn');
    expect(order.portfolio_permission).toBe(true);
    expect(order.portfolio_permission_at).toBe(GIVEN);
    expect(order.portfolio_permission_withdrawn_by).toBe(ADMIN);
    expect(Number.isNaN(Date.parse(order.portfolio_permission_withdrawn_at ?? ''))).toBe(false);
    expect(result.withdrawnAt).toBe(order.portfolio_permission_withdrawn_at);
    expect(portfolioPermissionStatus(order)).toBe('withdrawn');
    expect(portfolioPermissionGranted(order)).toBe(false);
  });

  it('changes nothing for someone who is not an administrator', async () => {
    const order = row(true);
    const { client, updates } = stand(false, order);
    expect((await withdrawPortfolioPermission(client, 'someone', 'order')).outcome).toBe('forbidden');
    expect(updates).toEqual([]);
    expect(portfolioPermissionGranted(order)).toBe(true);
  });

  it('never turns NO or no answer into YES, and only ever writes the withdrawal details', async () => {
    for (const answer of [false, null]) {
      const order = row(answer);
      const { client, updates } = stand(true, order);
      expect((await withdrawPortfolioPermission(client, ADMIN, 'order')).outcome).toBe('not_given');
      expect(updates).toEqual([]);
      expect(order).toEqual(row(answer));
      expect(portfolioPermissionGranted(order)).toBe(false);
    }
    const { client, updates } = stand(true, row(true));
    await withdrawPortfolioPermission(client, ADMIN, 'order');
    expect(Object.keys(updates[0] ?? {}).sort()).toEqual(['portfolio_permission_withdrawn_at', 'portfolio_permission_withdrawn_by']);
  });

  it('keeps the first withdrawal when asked again, and reports a missing order', async () => {
    const order = { ...row(true), portfolio_permission_withdrawn_at: '2026-12-05T09:00:00.000Z', portfolio_permission_withdrawn_by: ADMIN };
    const { client, updates } = stand(true, order);
    expect(await withdrawPortfolioPermission(client, ADMIN, 'order')).toEqual({ outcome: 'already_withdrawn', withdrawnAt: '2026-12-05T09:00:00.000Z' });
    expect(updates).toEqual([]);
    expect((await withdrawPortfolioPermission(stand(true, null).client, ADMIN, 'order')).outcome).toBe('not_found');
  });

  it('reads the current status from the answer and the withdrawal together', () => {
    expect(portfolioPermissionStatus(row(true))).toBe('yes');
    expect(portfolioPermissionStatus(row(false))).toBe('no');
    expect(portfolioPermissionStatus(row(null))).toBe('unanswered');
    expect(portfolioPermissionGranted(row(true))).toBe(true);
  });
});

describe('What the production engine is told about portfolio and marketing use', () => {
  const at = '2026-12-24T03:11:00Z';
  const told = (answer: unknown) => toEngineOrder({ order_id: 'o', portfolio_answer: answer });
  it('sends the answer as it stands now, and never the raw record', () => {
    const answer = (yes: boolean | null, withdrawn: string | null = null) => ({ portfolio_permission: yes, portfolio_permission_at: yes === null ? null : at, portfolio_permission_withdrawn_at: withdrawn });
    expect(told(answer(true))['marketing_permission']).toEqual({ status: 'yes', answered_at: at });
    expect(told(answer(false))['marketing_permission']).toEqual({ status: 'no', answered_at: at });
    expect(told(answer(true, at))['marketing_permission']).toEqual({ status: 'withdrawn', answered_at: at });
    expect(told(answer(null))['marketing_permission']).toEqual({ status: 'unanswered', answered_at: null });
    expect(told(null)['marketing_permission']).toBeNull();
    expect(told(answer(true))).not.toHaveProperty('portfolio_answer');
  });
});
