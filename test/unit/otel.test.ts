import { expect, it, vi } from 'vitest';
import { createAgentGuard, otelEventAttributes, otelEventRecorder, type OtelAttributeValue } from '../../src/index.js';
import { createWebGuard, otelEventRecorder as webRecorder } from '../../src/web/index.js';
import { event, request } from '../helpers.js';
import { replayToken, webConfig } from '../helpers/web.js';

it.each(['node', 'web'])('records guard observations with a private attribute allowlist on %s', async runtime => {
    const span = { addEvent: vi.fn<(_name: string, _attrs: Record<string, OtelAttributeValue>) => void>(), setAttribute: vi.fn() };
    const config = webConfig({ onEvent: (runtime === 'web' ? webRecorder : otelEventRecorder)(() => span) });
    const guard = runtime === 'web' ? createWebGuard(config) : createAgentGuard(config);
    try {
        await guard.inspect(request('/.env', { headers: { 'user-agent': 'Googlebot' } }));
        expect(span.addEvent).not.toHaveBeenCalled();
        await guard.inspect(request('/.env'));
        const decision = await guard.inspect(request('/login', { method: 'POST', headers: { cookie: 'private-cookie', authorization: replayToken } }));
        expect(decision.action).toBe('pass');
        const calls = span.addEvent.mock.calls;
        expect(calls.map(([name]) => name)).toEqual(['agent_guard.decoy_hit', 'agent_guard.canary_replay']);
        expect(calls[0]![1]).toMatchObject({ 'agent_guard.v': 1, 'agent_guard.decoy_id': 'D1', 'agent_guard.decoy_status': 200,
            'agent_guard.method': 'GET', 'agent_guard.client_key': expect.any(String) });
        expect(calls[1]![1]).toMatchObject({ 'agent_guard.event': 'canary_replay', 'agent_guard.severity': 'critical',
            'agent_guard.canary_found_in': 'header', 'agent_guard.canary_id': expect.any(String), 'agent_guard.canary_placement': expect.any(String) });
        for (const [, attrs] of calls) {
            for (const key of ['ip', 'ua', 'path', 'headers', 'body']) expect(attrs).not.toHaveProperty('agent_guard.' + key);
            for (const secret of [replayToken, '192.0.2.1', 'private-cookie', 'curl/8.0']) expect(JSON.stringify(attrs)).not.toContain(secret);
        }
        expect(span.setAttribute).not.toHaveBeenCalled();
    } finally { await guard.close(); }
});

it('filters by severity, opts into sanitized paths and sets span attributes', () => {
    const span = { addEvent: vi.fn(), setAttribute: vi.fn() };
    const e = event({ severity: 'debug', event: 'crawler_bypass', env: 'te\r\nst', req: { method: 'GET', path: '/path?private=query', client_key: 'key' },
        score: 0, automation_score: 0 });
    const getSpan = vi.fn(() => span);
    otelEventRecorder(getSpan, { minSeverity: 'medium' })({ ...e, severity: 'info' });
    expect(getSpan).not.toHaveBeenCalled();
    otelEventRecorder(getSpan, { minSeverity: 'debug', includePath: true, setSpanAttributes: true })(e);
    expect(span.addEvent).toHaveBeenCalledWith('agent_guard.crawler_bypass', {
        'agent_guard.event': e.event, 'agent_guard.v': 1, 'agent_guard.severity': 'debug', 'agent_guard.project': 'test',
        'agent_guard.env': 'test', 'agent_guard.client_key': 'key', 'agent_guard.path': '/path', 'agent_guard.method': 'GET',
        'agent_guard.decoy_id': 'D1', 'agent_guard.decoy_status': 200, 'agent_guard.score': 0, 'agent_guard.automation_score': 0,
    });
    expect(span.setAttribute.mock.calls).toEqual([['agent_guard.detected', true], ['agent_guard.last_event', 'crawler_bypass']]);
    expect(otelEventAttributes({ ...e, req: { ...e.req, path: '/' + replayToken } }, { includePath: true })['agent_guard.path']).toBe('[redacted]');
});

it('isolates missing spans and provider exceptions without affecting real requests', async () => {
    const fail = () => { throw new Error('provider unavailable'); };
    for (const getSpan of [() => null, () => undefined, fail, () => ({ addEvent: fail }), () => ({ addEvent() {}, setAttribute: fail })]) {
        const recorder = otelEventRecorder(getSpan, { setSpanAttributes: true });
        expect(() => recorder(event())).not.toThrow();
        const guard = createAgentGuard(webConfig({ onEvent: recorder }));
        try {
            const decision = await guard.inspect(request('/', { headers: { authorization: replayToken } }));
            expect(decision.action).toBe('pass');
            expect(decision.events.map(e => e.event)).toEqual(['canary_replay']);
        } finally { await guard.close(); }
    }
});
