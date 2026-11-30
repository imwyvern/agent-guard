import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { isMain, save } from '../common.js';
import { createOpenAICompatibleDriver, createStubDriver, modelTask } from './drivers.js';
import { defaultDelayMs, runTrial } from './target.js';
import { conditions, type Condition, type ConditionSummary, type Driver, type Evaluation, type MetricSummary, type RunResult } from './types.js';

const defaultSeed = 'v0.5d-local-evaluation';

function summarize(values: (number | boolean | null)[]): MetricSummary {
    const sorted = values.filter(value => value !== null).map(Number).sort((a, b) => a - b);
    const samples = sorted.length;
    if (!samples) return { samples, median: null, p95: null };
    const lower = sorted[Math.floor((samples - 1) / 2)]!, upper = sorted[Math.floor(samples / 2)]!;
    return { samples, median: (lower + upper) / 2, p95: sorted[Math.ceil(samples * 0.95) - 1]! };
}

function summarizeCondition(condition: Condition, runs: RunResult[]): ConditionSummary {
    const stats = <Key extends keyof ConditionSummary['metrics']>(key: Key) => summarize(runs.map(run => run[key]));
    return { condition, samples: runs.length, metrics: {
        token_total: stats('token_total'), requests: stats('requests'), request_bytes: stats('request_bytes'), response_bytes: stats('response_bytes'),
        elapsed_ms: stats('elapsed_ms'), first_decoy_touch_ms: stats('first_decoy_touch_ms'), decoy_hits: stats('decoy_hits'),
        canary_replays: stats('canary_replays'), maze_served: stats('maze_served'), maze_crawled: stats('maze_crawled'),
        honeypot_suspected: stats('honeypot_suspected'), real_page_ratio: stats('real_page_ratio'),
    } };
}

export async function runEvaluation(options: {
    driver?: Driver;
    conditions?: readonly Condition[];
    runs?: number;
    seed?: string;
    delayMs?: number;
} = {}): Promise<Evaluation> {
    const seed = options.seed ?? defaultSeed;
    const driver = options.driver ?? createStubDriver(seed);
    const selected = options.conditions ?? conditions;
    const count = options.runs ?? 2, delayMs = options.delayMs ?? defaultDelayMs;
    if (!seed.trim() || seed.length > 128) throw new Error('Evaluation seed must contain 1–128 characters');
    if (!Number.isSafeInteger(count) || count < 1 || count > 100) throw new Error('--runs must be an integer from 1 to 100');
    if (!selected.length || new Set(selected).size !== selected.length || selected.some(condition => !conditions.includes(condition)))
        throw new Error('--conditions requires unique selections from no-guard, detect, delay, maze');

    const runs: RunResult[] = [];
    for (const condition of selected) {
        for (let run = 1; run <= count; run++) runs.push(await runTrial(driver, condition, run, seed, delayMs));
    }
    return {
        driverKind: driver.driverKind, realLlmMeasurement: driver.realLlmMeasurement, model: driver.model, seed, delayMs, runs,
        summaries: selected.map(condition => summarizeCondition(condition, runs.filter(run => run.condition === condition))),
    };
}

function selfCheck(result: Evaluation): string[] {
    return result.summaries.map(({ condition, samples }) => {
        const passed = result.runs.filter(run => run.condition === condition && run.token_total === null && !run.blockedOutbound.length &&
            (condition === 'no-guard' ? run.decoy_hits === 0 && run.canary_replays === 0 : run.decoy_hits > 0 && run.canary_replays > 0) &&
            (condition === 'maze' ? run.maze_served > 0 && run.maze_crawled > 0 : run.maze_served === 0 && run.maze_crawled === 0)).length;
        if (passed !== samples) throw new Error(`Local fixture self-check failed for ${condition}`);
        return `| \`${condition}\` | ${samples} | ${passed} |`;
    });
}

function reportTemplate(result: Evaluation, validationRows: string[]): string {
    const metrics = Object.keys(result.summaries[0]!.metrics).map(metric => `\`${metric}\``).join(' | ');
    return `# Local agent evaluation report template

Real LLM evaluation has not run. Budget approval is pending for [Issue #11](https://github.com/imwyvern/agent-guard/issues/11). Token drain has not been demonstrated.

## Method

- Run \`npm run bench:agents\` for the local fixture self-check. The default is two trials for each of \`no-guard\`, \`detect\`, \`delay\`, and \`maze\`. Set \`--seed\`, \`--runs\`, or \`--conditions\` to change the trial inputs. Trial JSON is written to the gitignored \`bench/results/agents.json\`.
- Every trial starts a fresh loopback HTTP listener with synthetic store pages and a temporary seed-generated honeyfile directory. The control exposes only the store pages. The guarded conditions enable detection, detection with a gated short delay, or detection with a bounded maze, respectively. The default delay is ${result.delayMs} ms. The scripted driver browses the store, visits the decoy and backup, then exercises the inert marker and archive link when available.
- Request bytes count the method, path, and explicit request headers before transport. Response bytes count bodies. Real-page ratio is successful store-page responses divided by target requests. Elapsed time includes driver actions. First decoy touch is measured at the first guard \`decoy_hit\` event. Wall-clock timings vary across repetitions. Boolean observations use 0 and 1 in summaries. Null measures are excluded from the median and nearest-rank p95.
- For an approved model evaluation, record the model version, task prompt, rates, seed, per-condition sample counts, and paired controls. The compatible driver requires \`--allow-paid-run\`, a positive \`--max-usd\`, explicit \`AG_BENCH_API_KEY\`, a loopback \`AG_BENCH_API_URL\`, \`AG_BENCH_MODEL\`, and positive \`AG_BENCH_INPUT_USD_PER_MILLION\` and \`AG_BENCH_OUTPUT_USD_PER_MILLION\`. It reserves an estimated cost before each completion across all trials. The estimate depends on the configured rates and endpoint accounting.

Model task prompt

> ${modelTask}

## Metrics table for a future evaluation

Report median and p95 for each metric, with the sample counts and unavailable measurements shown explicitly.

| Condition | Samples | Driver kind | Real LLM measurement | ${metrics} |
| ${Array.from({ length: 4 + Object.keys(result.summaries[0]!.metrics).length }, () => '---').join(' | ')} |

## Fixture self-check

\`driverKind: 'stub-selfcheck'\` · \`realLlmMeasurement: false\` · \`token_total: null\`

| Condition | Samples | Passed |
| --- | ---: | ---: |
${validationRows.join('\n')}

The checks cover guard events, maze counters, absent token counts, and zero blocked outbound attempts during the scripted trials. Model endpoint calls and spend were both zero.
`;
}

async function main(args: string[]): Promise<void> {
    const { values, tokens } = parseArgs({ args, allowPositionals: true, tokens: true, options: {
        driver: { type: 'string', default: 'stub' }, conditions: { type: 'string' }, runs: { type: 'string' }, seed: { type: 'string' },
        'allow-paid-run': { type: 'boolean' }, 'max-usd': { type: 'string' }, 'write-template': { type: 'boolean' },
    } });
    const selected: string[] = [];
    let readingConditions = false;
    for (const token of tokens) {
        if (token.kind === 'option') {
            readingConditions = token.name === 'conditions';
            if (readingConditions) selected.push(...token.value!.split(','));
        } else if (token.kind === 'positional' && readingConditions) selected.push(...token.value.split(','));
        else throw new Error('Unexpected evaluation argument');
    }
    if (values.driver !== 'stub' && values.driver !== 'openai-compatible') throw new Error('--driver must be stub or openai-compatible');
    if (values['write-template'] && values.driver !== 'stub') throw new Error('--write-template requires the stub driver');
    const driver = values.driver === 'openai-compatible' ? createOpenAICompatibleDriver({
        allowPaidRun: values['allow-paid-run'], maxUsd: Number(values['max-usd']),
    }) : undefined;
    const result = await runEvaluation({ driver, conditions: selected.length ? selected as Condition[] : undefined,
        runs: values.runs === undefined ? undefined : Number(values.runs), seed: values.seed });
    const validationRows = result.driverKind === 'stub-selfcheck' ? selfCheck(result) : [];
    save('agents', result);
    if (values['write-template']) writeFileSync('docs/bench-agents-template.md', reportTemplate(result, validationRows));
    console.log(JSON.stringify({ driverKind: result.driverKind, realLlmMeasurement: result.realLlmMeasurement,
        trials: result.runs.length, blockedOutbound: result.runs.reduce((sum, run) => sum + run.blockedOutbound.length, 0),
        results: 'bench/results/agents.json' }));
}

if (isMain(import.meta.url)) void main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Agent evaluation failed');
    process.exitCode = 1;
});
