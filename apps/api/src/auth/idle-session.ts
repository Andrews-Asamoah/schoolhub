import type { IncomingMessage, ServerResponse } from "node:http";
import { IDLE_SERVER_GRACE_MS, IDLE_TIMEOUT_MS } from "@schoolhub/shared";

interface SessionStore {
  session: { deleteMany(args: { where: { token: { in: string[] }; lastActiveAt: { lt: Date } } }): Promise<unknown> };
}

/** Session tokens named by the request. A signed cookie value is `token.signature`. */
export function sessionTokens(headers: IncomingMessage["headers"]): string[] {
  const cookies = [...(headers.cookie ?? "").matchAll(/(?:^|;\s*)(?:__Secure-)?better-auth\.session_token=([^;]+)/g)].map((match) => match[1]!);
  const bearer = /^Bearer\s+(.+)$/i.exec(headers.authorization ?? "")?.[1];
  return [...cookies, ...(bearer ? [bearer] : [])].flatMap((value) => {
    try {
      const token = decodeURIComponent(value).split(".")[0];
      return token ? [token] : [];
    } catch {
      return [];
    }
  });
}

/**
 * Ends web sessions that have been idle too long, before anything else reads them.
 * Ordinary requests do not count as activity, because open screens poll on their own.
 * A NULL `lastActiveAt` never matches, so sessions the web app has not claimed are left alone.
 */
export function idleSessionMiddleware(db: SessionStore) {
  return (request: IncomingMessage, _response: ServerResponse, next: (error?: unknown) => void) => {
    const tokens = sessionTokens(request.headers);
    if (!tokens.length) return next();
    const cutoff = new Date(Date.now() - IDLE_TIMEOUT_MS - IDLE_SERVER_GRACE_MS);
    db.session.deleteMany({ where: { token: { in: tokens }, lastActiveAt: { lt: cutoff } } }).then(() => next(), next);
  };
}
