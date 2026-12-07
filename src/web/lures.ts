import { utf8ByteLength } from '../crypto/bytes.js';
import { contentUsageHeader } from '../lures/aipref.js';
import { appendLlmsTxt, configuredOpenapiPath } from '../lures/llms.js';
import { appendRobots } from '../lures/robots.js';
import type { AgentGuardConfig } from '../types.js';
import type { WebGuard } from './index.js';

const maxBody = 1024 * 1024;
async function boundedText(response: Response): Promise<string | undefined> {
    const reader = response.clone().body?.getReader();
    if (!reader) return '';
    const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
    let text = '', size = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) return text + decoder.decode();
            if (value.length > maxBody - size) return;
            size += value.length;
            text += decoder.decode(value, { stream: true });
        }
    } finally {
        // Cancellation of a tee may wait for the host to consume the original.
        void reader.cancel().catch(() => {});
        reader.releaseLock();
    }
}

export async function applyResponseLures(guard: Pick<WebGuard, 'htmlCommentFor' | 'robotsLines'>, config: AgentGuardConfig | undefined,
    maxUrlLength: number, request: Request, response: Response, appendReference: (body: string, path: string) => string = appendLlmsTxt): Promise<Response> {
    const lures = config?.lures;
    if (lures?.robots !== 'append' && !lures?.llmsTxt && !lures?.htmlComment && !lures?.contentUsage) return response;
    const usage = lures.contentUsage && !response.headers.has('content-usage') ? contentUsageHeader(lures.contentUsage) : undefined;
    let body: string | undefined;
    if (request.method !== 'HEAD' && response.status === 200 && !response.headers.has('content-encoding') &&
        (lures.robots === 'append' || lures.llmsTxt || lures.htmlComment)) {
        const { pathname, search } = new URL(request.url);
        if (pathname.length + search.length <= maxUrlLength) {
            const robots = pathname === '/robots.txt' && lures.robots === 'append';
            const llms = pathname === '/llms.txt' && lures.llmsTxt;
            const comment = response.headers.get('content-type')?.includes('text/html') && guard.htmlCommentFor(pathname);
            if (robots || llms || comment) {
                body = await boundedText(response);
                if (body !== undefined) {
                    if (robots) body = appendRobots(body, guard.robotsLines());
                    if (llms) body = appendReference(body, configuredOpenapiPath(config));
                    if (comment) body += comment;
                }
            }
        }
    }
    if (body === undefined && !usage) return response;
    const headers = new Headers(response.headers);
    if (usage) headers.set('Content-Usage', usage);
    if (body !== undefined) {
        headers.delete('etag');
        headers.delete('content-md5');
        headers.set('content-length', String(utf8ByteLength(body)));
    }
    return new Response(body ?? response.body, { status: response.status, statusText: response.statusText, headers });
}

export async function passedResponse(guard: WebGuard, request: Request, response: Response): Promise<Response> {
    try {
        if (typeof guard.applyLures === 'function') return await guard.applyLures(request, response);
    } catch { /* Preserve the host response on a failed transform. */ }
    return response;
}
