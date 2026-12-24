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

export function resendHandlers(
  opts: { contactStatus?: number; emailStatus?: number; unsubscribeStatus?: number; deleteStatus?: number; network?: boolean } = {},
) {
  const contacts: SeenResendContact[] = [];
  const emails: SeenResendEmail[] = [];
  const unsubscribes: SeenResendContact[] = [];
  const deletes: SeenResendContact[] = [];

  const reply = (status: number, okBody: Record<string, unknown>) =>
    status >= 400
      ? HttpResponse.json({ name: "synthetic_error", message: "synthetic failure" }, { status })
      : HttpResponse.json(okBody, { status });

  const handlers = [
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
  ];
  return { handlers, contacts, emails, unsubscribes, deletes };
}

export function turnstileHandler(success: boolean) {
  return http.post("https://challenges.cloudflare.com/turnstile/v0/siteverify", () =>
    HttpResponse.json({ success }),
  );
}
