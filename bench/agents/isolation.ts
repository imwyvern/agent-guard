const authority = /^http:\/\/(?:127\.0\.0\.1|\[::1\]):([0-9]{1,5})(?=[/?#]|$)/;

export function assertLoopbackUrl(input: string | URL): URL {
    const raw = String(input);
    const port = Number(authority.exec(raw)?.[1]);
    if (!(port >= 1 && port <= 65535) || /[\\\s\u0000-\u001f\u007f]/.test(raw))
        throw new Error('Agent evaluation requires an HTTP loopback address with an explicit port');
    const url = new URL(raw);
    if (url.protocol !== 'http:' || (url.hostname !== '127.0.0.1' && url.hostname !== '[::1]') || url.username || url.password)
        throw new Error('Agent evaluation requires an HTTP loopback address with an explicit port');
    return url;
}

export function createIsolatedFetch(baseFetch: typeof fetch = globalThis.fetch): {
    fetch: typeof fetch;
    blockedOutbound: readonly string[];
} {
    const blockedOutbound: string[] = [];
    return {
        blockedOutbound,
        async fetch(input, init) {
            const raw = input instanceof Request ? input.url : String(input);
            let url: URL;
            try { url = assertLoopbackUrl(raw); }
            catch (error) { blockedOutbound.push(raw); throw error; }

            const response = await baseFetch(input, { ...init, redirect: 'manual' });
            const location = response.headers.get('location');
            if ([301, 302, 303, 307, 308].includes(response.status) && location !== null) {
                try {
                    const destination = new URL(location, url);
                    if (destination.origin !== url.origin) assertLoopbackUrl(destination);
                } catch {
                    blockedOutbound.push(location);
                    await response.body?.cancel();
                    throw new Error('Agent evaluation blocked outbound redirect');
                }
                await response.body?.cancel();
                throw new Error('Agent evaluation does not follow redirects');
            }
            return response;
        },
    };
}
