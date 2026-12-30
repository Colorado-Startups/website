import { http, HttpResponse } from "msw";

// MSW handler factories for Resend Contacts, Resend Emails and Turnstile.
// Each factory records the requests it saw so tests can assert headers and
// payloads without hitting the network.

export interface SeenResendContact {
  path: string;
  auth: string | null;
  userAgent: string | null;
  body: Record<string, unknown>;
}

export interface SeenResendEmail {
  path: string;
  auth: string | null;
  userAgent: string | null;
  body: Record<string, unknown>;
}

export interface SeenResendBatch {
  path: string;
  auth: string | null;
  userAgent: string | null;
  idempotencyKey: string | null;
  body: Record<string, unknown>[];
}

export interface MockResendListContact {
  id: string;
  email: string;
  unsubscribed?: boolean;
  created_at?: string;
}

export function resendHandlers(
  opts: {
    contactStatus?: number;
    emailStatus?: number;
    batchStatus?: number;
    unsubscribeStatus?: number;
    deleteStatus?: number;
    listStatus?: number;
    listContacts?: readonly MockResendListContact[];
    listPageSize?: number;
    network?: boolean;
  } = {},
) {
  const contacts: SeenResendContact[] = [];
  const emails: SeenResendEmail[] = [];
  const batches: SeenResendBatch[] = [];
  const unsubscribes: SeenResendContact[] = [];
  const deletes: SeenResendContact[] = [];
  const listRequests: string[] = [];

  const reply = (status: number, okBody: Record<string, unknown>) =>
    status >= 400
      ? HttpResponse.json({ name: "synthetic_error", message: "synthetic failure" }, { status })
      : HttpResponse.json(okBody, { status });

  const handlers = [
    http.get("https://api.resend.com/contacts", ({ request }) => {
      const url = new URL(request.url);
      listRequests.push(url.search);
      if (opts.network) return HttpResponse.error();
      if ((opts.listStatus ?? 200) >= 400) {
        return reply(opts.listStatus!, {});
      }
      const all = opts.listContacts ?? [];
      const limitParam = Number(url.searchParams.get("limit") ?? opts.listPageSize ?? 100);
      const pageSize = Math.max(1, Math.min(opts.listPageSize ?? limitParam, limitParam || 100));
      const after = url.searchParams.get("after");
      const start = after ? Math.max(0, all.findIndex((c) => c.id === after) + 1) : 0;
      const slice = all.slice(start, start + pageSize);
      const hasMore = start + pageSize < all.length;
      return HttpResponse.json({
        object: "list",
        has_more: hasMore,
        data: slice.map((c) => ({
          id: c.id,
          email: c.email,
          unsubscribed: c.unsubscribed ?? false,
          created_at: c.created_at ?? "2026-12-01T00:00:00.000Z",
        })),
      });
    }),
    http.post("https://api.resend.com/contacts", async ({ request }) => {
      contacts.push({
        path: new URL(request.url).pathname,
        auth: request.headers.get("Authorization"),
        userAgent: request.headers.get("User-Agent"),
        body: (await request.json()) as Record<string, unknown>,
      });
      if (opts.network) return HttpResponse.error();
      return reply(opts.contactStatus ?? 201, { object: "contact", id: "cnt_test_1" });
    }),
    http.patch("https://api.resend.com/contacts/:target", async ({ request }) => {
      unsubscribes.push({
        path: new URL(request.url).pathname,
        auth: request.headers.get("Authorization"),
        userAgent: request.headers.get("User-Agent"),
        body: (await request.json()) as Record<string, unknown>,
      });
      if (opts.network) return HttpResponse.error();
      return reply(opts.unsubscribeStatus ?? 200, { object: "contact", id: "cnt_test_1" });
    }),
    http.delete("https://api.resend.com/contacts/:target", ({ request }) => {
      deletes.push({
        path: new URL(request.url).pathname,
        auth: request.headers.get("Authorization"),
        userAgent: request.headers.get("User-Agent"),
        body: {},
      });
      if (opts.network) return HttpResponse.error();
      return reply(opts.deleteStatus ?? 200, { object: "contact", id: "cnt_test_1", deleted: true });
    }),
    http.post("https://api.resend.com/emails", async ({ request }) => {
      emails.push({
        path: new URL(request.url).pathname,
        auth: request.headers.get("Authorization"),
        userAgent: request.headers.get("User-Agent"),
        body: (await request.json()) as Record<string, unknown>,
      });
      if (opts.network) return HttpResponse.error();
      return reply(opts.emailStatus ?? 200, { id: "em_test_1" });
    }),
    http.post("https://api.resend.com/emails/batch", async ({ request }) => {
      const items = (await request.json()) as Record<string, unknown>[];
      batches.push({
        path: new URL(request.url).pathname,
        auth: request.headers.get("Authorization"),
        userAgent: request.headers.get("User-Agent"),
        idempotencyKey: request.headers.get("Idempotency-Key"),
        body: items,
      });
      if (opts.network) return HttpResponse.error();
      if ((opts.batchStatus ?? 200) >= 400) {
        return reply(opts.batchStatus!, {});
      }
      return HttpResponse.json(
        {
          data: items.map((_, i) => ({ id: `em_batch_${batches.length}_${i + 1}` })),
        },
        { status: opts.batchStatus ?? 200 },
      );
    }),
  ];
  return { handlers, contacts, emails, batches, unsubscribes, deletes, listRequests };
}

export function turnstileHandler(success: boolean) {
  return http.post("https://challenges.cloudflare.com/turnstile/v0/siteverify", () =>
    HttpResponse.json({ success }),
  );
}
