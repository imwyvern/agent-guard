import { passedResponse } from '../web/lures.js';
import type { WebGuard } from '../web/index.js';

export interface HonoWebContext {
    req: { raw: Request };
    res?: Response;
    executionCtx?: { waitUntil(promise: Promise<unknown>): void };
    env?: unknown;
}
export function honoWeb(guard: WebGuard) {
    return async (c: HonoWebContext, next: () => Promise<void>): Promise<void> => {
        let ctx: HonoWebContext['executionCtx'];
        try { ctx = c.executionCtx; } catch { /* Some hosts expose a getter that throws outside Workers. */ }
        try {
            const intercepted = await guard.handle(c.req.raw, ctx);
            if (intercepted !== null) { c.res = intercepted; return; }
        } catch { /* Inspection failures pass through to the host. */ }
        await next();
        if (c.res) setLureResponse(c, await passedResponse(guard, c.req.raw, c.res));
    };
}

// Hono's response setter copies old headers over the replacement. Reapply entity metadata after assignment.
export function setLureResponse(context: HonoWebContext, response: Response): void {
    if (context.res === response) return;
    context.res = response;
    for (const name of ['content-length', 'etag', 'content-md5']) {
        const value = response.headers.get(name);
        if (value === null) context.res.headers.delete(name);
        else context.res.headers.set(name, value);
    }
}
