/**
 * Optional minimal Cloudflare Worker bridge for D1 native bindings.
 * Deploy only if you choose Worker-bound access over direct D1 REST API calls.
 * Requires WORKER_AUTH_TOKEN set via `wrangler secret put WORKER_AUTH_TOKEN`.
 */
export interface Env {
  DB: {
    prepare(sql: string): {
      bind(...params: unknown[]): {
        all(): Promise<{ results: unknown[] }>;
        run(): Promise<{ meta?: { changes?: number; last_row_id?: number } }>;
      };
    };
    batch(stmts: unknown[]): Promise<unknown[]>;
  };
  WORKER_AUTH_TOKEN: string;
}

const d1BridgeWorker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method !== 'POST') {
      return new Response('Method Not Allowed', { status: 405 });
    }

    const auth = request.headers.get('authorization');
    if (!env.WORKER_AUTH_TOKEN || auth !== `Bearer ${env.WORKER_AUTH_TOKEN}`) {
      return new Response('Unauthorized', { status: 401 });
    }

    const url = new URL(request.url);
    const body = (await request.json()) as {
      sql?: string;
      params?: unknown[];
      statements?: Array<{ sql: string; params?: unknown[] }>;
    };

    if (url.pathname === '/query' && body.sql) {
      const res = await env.DB.prepare(body.sql).bind(...(body.params ?? [])).all();
      return Response.json({ results: res.results ?? [] });
    }

    if (url.pathname === '/execute' && body.sql) {
      const res = await env.DB.prepare(body.sql).bind(...(body.params ?? [])).run();
      return Response.json({
        changes: res.meta?.changes ?? 0,
        lastRowId: res.meta?.last_row_id ?? 0,
      });
    }

    if (url.pathname === '/batch' && Array.isArray(body.statements)) {
      const prepared = body.statements.map((s) =>
        env.DB.prepare(s.sql).bind(...(s.params ?? [])),
      );
      await env.DB.batch(prepared);
      return Response.json({ ok: true });
    }

    return new Response('Not Found', { status: 404 });
  },
};

export default d1BridgeWorker;
