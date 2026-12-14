import { readFileSync, readdirSync } from 'node:fs';
import { parseYAML, stringifyYAML } from 'confbox/yaml';

export const chart = 'deploy/helm/agent-guard';
export const readChart = (file: string) => readFileSync(chart + '/' + file, 'utf8');
type Dict = Record<string, unknown>;
const mapping = (v: unknown): v is Dict => !!v && typeof v === 'object' && !Array.isArray(v);
function merge(base: Dict, overrides: Dict): Dict {
    const values = { ...base };
    for (const [key, v] of Object.entries(overrides)) {
        const old = base[key];
        values[key] = mapping(old) && mapping(v) ? merge(old, v) : v;
    }
    return values;
}

// Only the Go template actions used in this chart. Parse the source, including
// inactive branches, before evaluating it. Never interpret user values as code.
type Block = Array<string | { action: string; body: Block; otherwise: Block }>;
function parse(source: string): Block {
    const parts = source.replace(/\s*{{- /g, '{{ ').replace(/ -}}\s*/g, ' }}').split(/({{[\s\S]*?}})/);
    const root: Block = [];
    const stack: { parent: Block; alternate: Block }[] = [];
    let block = root;
    for (const part of parts) {
        if (!part.startsWith('{{')) { block.push(part); continue; }
        const action = part.slice(2, -2).trim();
        if (action === 'end') block = stack.pop()!.parent;
        else if (action === 'else') block = stack.at(-1)!.alternate;
        else {
            const body: Block = [], otherwise: Block = [];
            block.push({ action, body, otherwise });
            if (/^(define|if|range) /.test(action)) {
                stack.push({ parent: block, alternate: otherwise });
                block = body;
            }
        }
    }
    if (stack.length) throw new Error('unclosed Helm action');
    return root;
}

const truth = (x: unknown) => Array.isArray(x) ? x.length > 0 : mapping(x) ? Object.keys(x).length > 0 : !!x;
const regex = (s: string) => s.startsWith('(?i)') ? new RegExp(s.slice(4), 'i') : new RegExp(s);
const helpers = parse(readChart('templates/_helpers.tpl'));
const templates = readdirSync(chart + '/templates').sort().filter(name => !name.startsWith('_'))
    .map(name => [name, parse(readChart('templates/' + name))] as const);

export function renderHelm(overrides: Dict) {
    const meta = parseYAML<Record<string, string>>(readChart('Chart.yaml'));
    const root = {
        Values: merge(parseYAML<Dict>(readChart('values.yaml')), overrides),
        Release: { Name: 'demo', Service: 'Helm' },
        Chart: { Name: meta.name, AppVersion: meta.appVersion, Version: meta.version },
    };
    const definitions = new Map<string, Block>();
    // Dynamic arguments are limited to this closed set of template functions.
    const functions: Record<string, (...args: any[]) => unknown> = {
        include: (name, dot) => render(definitions.get(name)!, dot, { $: dot }),
        fail: message => { throw new Error(message); },
        eq: (a, b) => a === b, ne: (a, b) => a !== b, gt: (a, b) => a > b, lt: (a, b) => a < b,
        and: (...xs) => xs.every(truth), or: (...xs) => xs.some(truth), not: x => !truth(x),
        toString: String, int: x => Math.trunc(Number(x)) || 0, trim: x => x.trim(),
        trimPrefix: (p, s) => s.startsWith(p) ? s.slice(p.length) : s,
        trimSuffix: (p, s) => s.endsWith(p) ? s.slice(0, -p.length) : s,
        trunc: (n, s) => s.slice(0, n),
        printf: (format, ...args) => format.replace(/%s/g, () => args.shift()),
        quote: x => JSON.stringify(String(x)),
        list: (...args) => args, concat: (a, b) => a.concat(b),
        nindent: (n, s) => '\n' + s.replace(/^/gm, ' '.repeat(n)),
        toYaml: x => stringifyYAML(x).trimEnd(),
        kindIs: (kind, x) => kind === 'bool' && typeof x === 'boolean',
        // Go serializes JSON map keys in sorted order.
        toJson: x => JSON.stringify(x, (_, value) => mapping(value)
            ? Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]])) : value),
        fromJson: s => {
            try { const obj: unknown = JSON.parse(s); if (mapping(obj)) return obj; } catch { /* Helm returns an Error key */ }
            return { Error: 'invalid JSON object' };
        },
        get: (obj, key) => obj[key] ?? '', hasKey: (obj, key) => Object.hasOwn(obj, key),
        regexMatch: (pattern, s) => regex(pattern).test(s),
        regexFind: (pattern, s) => s.match(regex(pattern))?.[0] ?? '',
        regexReplaceAll: (pattern, s, replacement) => s.replace(new RegExp(pattern, 'g'), replacement),
    };

    function evaluate(source: string, dot: unknown, vars: Dict): unknown {
        const tokens = source.match(/"(?:\\.|[^"\\])*"|`[^`]*`|[()]|[^\s()]+/g) ?? [];
        function term(): unknown {
            const token = tokens.shift()!;
            if (token === '(') {
                const value = call();
                if (tokens.shift() !== ')') throw new Error('missing ) in ' + source);
                return value;
            }
            if (token.startsWith('`')) return token.slice(1, -1);
            if (token.startsWith('.') || token.startsWith('$')) {
                const [base, ...keys] = token.split('.');
                let value = base ? vars[base] : dot;
                if (base && !Object.hasOwn(vars, base)) throw new Error('unknown variable ' + base);
                for (const key of keys) if (key) value = (value as Dict)[key];
                return value;
            }
            return JSON.parse(token);
        }
        function call(): unknown {
            const name = tokens[0]!;
            if (!Object.hasOwn(functions, name)) return term();
            tokens.shift();
            const args: unknown[] = [];
            while (tokens.length && tokens[0] !== ')') args.push(term());
            return functions[name]!(...args);
        }
        const result = call();
        if (tokens.length) throw new Error('unsupported action ' + source);
        return result;
    }

    function render(block: Block, dot: unknown, vars: Dict): string {
        let output = '';
        for (const node of block) {
            if (typeof node === 'string') { output += node; continue; }
            const { action, body, otherwise } = node;
            const run = (expr: string) => evaluate(expr, dot, vars);
            if (action.startsWith('define ')) definitions.set(JSON.parse(action.slice(7)), body);
            else if (action.startsWith('if ')) output += render(truth(run(action.slice(3))) ? body : otherwise, dot, { ...vars });
            else if (action.startsWith('range ')) {
                for (const item of run(action.slice(6)) as unknown[]) output += render(body, item, { ...vars });
            } else if (action.includes(' := ')) {
                const [name, expr] = action.split(' := ');
                vars[name!] = run(expr!);
            } else output += String(run(action));
        }
        return output;
    }

    render(helpers, root, { $: root });
    const manifests: Record<string, string> = {};
    let notes = '';
    for (const [file, block] of templates) {
        const text = render(block, root, { $: root }).trim();
        if (file === 'NOTES.txt') notes = text;
        else if (text) manifests[file] = text;
    }
    return { manifests, notes };
}
