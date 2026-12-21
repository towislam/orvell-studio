// Calls a database routine or table that the generated Supabase types do not list yet.
//
// The routines and tables added for the Phase 1 integration (owner test orders, retention events, terms
// acceptance, download page) are created by Lovable from docs/lovable-phase1-schema.md, which also
// regenerates src/integrations/supabase/types.ts. Until then these calls are typed loosely here, in one place.
// Once the types include them, the calls can use supabaseAdmin directly and this file can go.

type RpcResult = { data: unknown; error: { code?: string; message?: string } | null };
type Rpc = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<RpcResult> };
type Query = PromiseLike<RpcResult> & {
  select: (columns: string) => Query;
  eq: (column: string, value: unknown) => Query;
  is: (column: string, value: null) => Query;
  update: (values: Record<string, unknown>) => Query;
  maybeSingle: () => PromiseLike<RpcResult>;
};
type From = { from: (table: string) => Query };

export function untypedRpc(client: unknown, fn: string, args: Record<string, unknown>): PromiseLike<RpcResult> {
  return (client as Rpc).rpc(fn, args);
}

export function untypedFrom(client: unknown, table: string): Query {
  return (client as From).from(table);
}
