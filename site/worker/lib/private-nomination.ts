// Shared Worker intake flow for private D1 submissions (Turnstile, D1 insert,
// zero-metric email notice, and 180-day unclaimed retention sweep).

import type { StructuredParse } from "../../src/lib/leaderboard/org-nomination";
import { recordVerifiedQuestFromSession } from "../routes/quests";
import { formIntake, makeSafeReturnTo, redirect, turnstileError } from "./forms";
import { notify } from "./notify";

export interface PrivateNominationConfig<T> {
  logLabel: string;
  routePath: string;
  formPath: string;
  thanksPath: string;
  returnPaths: readonly string[];
  insertSql: string;
  parseForm: (form: FormData) => StructuredParse<T>;
  noticeSubject: (data: T) => string;
  noticeLines: (data: T, id: number | undefined) => string[];
}

export async function runPrivateSweep(db: D1Database, sweepSql: string): Promise<number> {
  const result = await db.prepare(sweepSql).run();
  return result.meta.changes ?? 0;
}

export function createPrivateNominationHandler<T>(config: PrivateNominationConfig<T>) {
  const safeReturnTo = makeSafeReturnTo(config.returnPaths, config.formPath);
  return async function handle(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const intake = await formIntake(request, env, {
      path: config.routePath,
      formPath: config.formPath,
      thanksPath: config.thanksPath,
      returnTo: (form) => safeReturnTo(form.get("return_to")),
    });
    if (intake instanceof Response) return intake;
    const { url, form, returnTo } = intake;

    const parsed = config.parseForm(form);
    if (!parsed.ok) {
      console.log(`${config.logLabel}: invalid fields ${parsed.fields.join(",")}`);
      return redirect(url, returnTo, "invalid");
    }
    const botCheck = await turnstileError(form, request, env);
    if (botCheck) return redirect(url, returnTo, botCheck);

    let id: number | undefined;
    try {
      const row = await env.DB.prepare(config.insertSql)
        .bind(new Date().toISOString(), JSON.stringify(parsed.data))
        .first<{ id: number }>();
      id = row?.id;
    } catch (err) {
      console.error(`${config.logLabel}: insert failed:`, err instanceof Error ? err.message : err);
      return redirect(url, returnTo, "delivery");
    }

    await recordVerifiedQuestFromSession(request, env.DB, "explore_leaderboards");
    ctx.waitUntil(notify(env.FORM_EMAIL, config.noticeSubject(parsed.data), config.noticeLines(parsed.data, id).join("\n")));
    return redirect(url, config.thanksPath);
  };
}
