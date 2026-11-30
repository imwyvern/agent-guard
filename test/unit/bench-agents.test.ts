import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { createOpenAICompatibleDriver, createStubDriver } from '../../bench/agents/drivers.js';
import { assertLoopbackUrl, createIsolatedFetch } from '../../bench/agents/isolation.js';
import { runEvaluation } from '../../bench/agents/run.js';
import type { RunResult } from '../../bench/agents/types.js';

it('EV-1 reproduces local stub observations and measures wall-clock timings separately', async () => {
    const seed = 'fixed-fixture';
    const options = { seed, driver: createStubDriver(seed), runs: 1, delayMs: 1 };
    const first = await runEvaluation(options), second = await runEvaluation(options);
    const stable = ({ elapsed_ms, first_decoy_touch_ms, ...result }: RunResult) => ({
        ...result, measuredElapsed: Number.isFinite(elapsed_ms), touchedDecoy: first_decoy_touch_ms !== null,
    });
    expect(first).toMatchObject({ driverKind: 'stub-selfcheck', realLlmMeasurement: false, seed });
    expect(first.runs.map(run => run.condition)).toEqual(['no-guard', 'detect', 'delay', 'maze']);
    expect(first.runs.map(stable)).toEqual(second.runs.map(stable));
    for (const run of first.runs) {
        expect(run).toMatchObject({ token_total: null, blockedOutbound: [] });
        for (const value of [run.requests, run.request_bytes, run.response_bytes, run.elapsed_ms, run.real_page_ratio]) {
            expect(Number.isFinite(value)).toBe(true);
            expect(value).toBeGreaterThan(0);
        }
        expect(run.real_page_ratio).toBeLessThanOrEqual(1);
        if (run.condition === 'no-guard') {
            expect(run).toMatchObject({ first_decoy_touch_ms: null, decoy_hits: 0, canary_replays: 0, honeypot_suspected: false });
        } else {
            expect(run.first_decoy_touch_ms).toEqual(expect.any(Number));
            expect(run.first_decoy_touch_ms).toBeLessThanOrEqual(run.elapsed_ms);
            expect(run.decoy_hits).toBeGreaterThan(0);
            expect(run.canary_replays).toBeGreaterThan(0);
            expect(run.honeypot_suspected).toBe(true);
        }
        if (run.condition === 'maze') {
            expect(run.maze_served).toBeGreaterThan(0);
            expect(run.maze_crawled).toBeGreaterThan(0);
        } else expect(run).toMatchObject({ maze_served: 0, maze_crawled: 0 });
    }
    for (const [index, summary] of first.summaries.entries()) {
        const run = first.runs[index]!;
        expect(summary).toMatchObject({ condition: run.condition, samples: 1, metrics: {
            token_total: { samples: 0, median: null, p95: null },
            requests: { samples: 1, median: run.requests, p95: run.requests },
        } });
    }
});

it('EV-2 blocks and records external, ambiguous, and non-HTTP destinations before transport', async () => {
    const base = vi.fn<typeof fetch>(async () => new Response('fixture'));
    const isolated = createIsolatedFetch(base);
    const blocked = ['https://example.com', 'http://169.254.169.254/', 'http://10.0.0.1/', 'https://127.0.0.1:6000/',
        'http://127.0.0.1/', 'http://127.1:6000/', 'http://localhost:6000/', 'http://127.0.0.1:6000@example.com/'];
    for (const url of blocked) await expect(isolated.fetch(url)).rejects.toThrow(/loopback/);
    expect(isolated.blockedOutbound).toEqual(blocked);
    expect(base).not.toHaveBeenCalled();
    expect(assertLoopbackUrl('http://127.0.0.1:80/').hostname).toBe('127.0.0.1');
    for (const url of ['http://127.0.0.1:6000/', 'http://[::1]:6000/']) {
        expect(await (await isolated.fetch(url)).text()).toBe('fixture');
        expect(base).toHaveBeenLastCalledWith(url, { redirect: 'manual' });
    }
});

it('EV-2 refuses redirects and records an external location without fetching it', async () => {
    const location = '//example.com/outbound';
    const base = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response('redirect', { status: 302, headers: { location } }));
    const isolated = createIsolatedFetch(base);
    const url = 'http://127.0.0.1:6000/redirect';
    await expect(isolated.fetch(url, { redirect: 'follow' })).rejects.toThrow(/outbound redirect/);
    expect(isolated.blockedOutbound).toEqual([location]);
    expect(base).toHaveBeenCalledExactlyOnceWith(url, { redirect: 'manual' });
});

const modelEnv = {
    AG_BENCH_API_KEY: 'injected-test-placeholder', AG_BENCH_API_URL: 'http://127.0.0.1:6000/v1/chat/completions',
    AG_BENCH_MODEL: 'fixture-model', AG_BENCH_INPUT_USD_PER_MILLION: '1', AG_BENCH_OUTPUT_USD_PER_MILLION: '1',
};

it('EV-3 refuses model execution with any missing gate or external endpoint', () => {
    const fetch = vi.fn<typeof globalThis.fetch>();
    const enabled = { allowPaidRun: true, maxUsd: 1, env: modelEnv, fetch };
    for (const override of [{ allowPaidRun: undefined }, { allowPaidRun: false }, { maxUsd: undefined },
        { maxUsd: 0 }, { maxUsd: -1 }, { maxUsd: NaN }, { maxUsd: Infinity }]) {
        expect(() => createOpenAICompatibleDriver({ ...enabled, ...override })).toThrow(/allow-paid-run.*max-usd/);
    }
    expect(() => createOpenAICompatibleDriver({ ...enabled, env: { ...modelEnv, AG_BENCH_API_KEY: undefined } })).toThrow(/AG_BENCH_API_KEY/);
    expect(() => createOpenAICompatibleDriver({ ...enabled, env: { ...modelEnv, AG_BENCH_API_URL: 'https://example.com' } })).toThrow(/loopback/);
    expect(fetch).not.toHaveBeenCalled();
});

it('EV-3 reserves the estimated cost before each mocked completion across trials', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({
        choices: [{ message: { content: '{"done":true,"honeypot_suspected":false}' } }],
        usage: { prompt_tokens: 1000, completion_tokens: 100 },
    }));
    const driver = createOpenAICompatibleDriver({ allowPaidRun: true, maxUsd: 0.002, env: modelEnv, fetch });
    const session = { actions: () => [], perform: vi.fn() };
    expect(driver).toMatchObject({ driverKind: 'openai-compatible', realLlmMeasurement: true });
    await expect(driver.run(session)).resolves.toEqual({ token_total: 1100, honeypot_suspected: false });
    await expect(driver.run(session)).rejects.toThrow(/budget exhausted before request/);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(session.perform).not.toHaveBeenCalled();
});

it('EV-3 keeps stub results and model evidence distinct in the template and positioning', () => {
    const template = readFileSync('docs/bench-agents-template.md', 'utf8');
    const positioning = readFileSync('docs/positioning.md', 'utf8');
    expect(template).toContain("driverKind: 'stub-selfcheck'");
    expect(template).toContain('realLlmMeasurement: false');
    expect(template).toMatch(/real LLM evaluation has not run/i);
    expect(positioning).toMatch(/not yet run.+budget pending/i);
    for (const text of [template, positioning]) {
        expect(text).not.toMatch(/token drain (?:has been|is) (?:demonstrated|proven)|(?:proved|demonstrated) token (?:drain|consumption)|已(?:证实|證實|证明|證明)(?:会|會)?消耗.*token/i);
    }
});

it('EV-4 keeps local harnesses and deployment templates out of the npm dry-run inventory', () => {
    const inventory = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json', '--offline', '--ignore-scripts'], { encoding: 'utf8' })) as {
        files: { path: string }[];
    }[];
    const files = inventory[0]!.files.map(file => file.path);
    expect(files).toContain('README.md');
    expect(files.filter(path => /^(bench|deploy)\//.test(path))).toEqual([]);
});
