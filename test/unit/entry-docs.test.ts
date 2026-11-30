import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { expect, it } from 'vitest';

const readmes = ['README.md', ...['zh-CN', 'zh-TW', 'ja', 'ko', 'es'].map(locale => `docs/i18n/README.${locale}.md`)];
const blocks = (text: string) => text.match(/```[^\n]*\n[\s\S]*?```/g) ?? [];
it.each(readmes)('%s keeps identical executable examples and resolving relative file links', path => {
    const text = readFileSync(path, 'utf8');
    expect(blocks(text)).toEqual(blocks(readFileSync('README.md', 'utf8')));
    expect(text).toContain('Zero-code entry points (unreleased)');
    const prose = text.replace(/```[^\n]*\n[\s\S]*?```/g, '');
    for (const match of prose.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
        const target = match[1]!.split('#')[0]!;
        if (!target || /^[a-z]+:/i.test(target)) continue;
        expect(existsSync(resolve(dirname(path), decodeURIComponent(target)))).toBe(true);
    }
});

it.each(readmes)('%s links local deployment templates and keeps future distribution/evaluation scope explicit', path => {
    const text = readFileSync(path, 'utf8');
    const section = text.split('## Zero-code entry points (unreleased)')[1]!.split('\n## ')[0]!;
    expect(section).toContain('Docker / Compose');
    expect(section).toContain('127.0.0.1');
    expect(section).toContain('Workers');
    expect(section).toContain('Helm');
    expect(section).toContain('**planned**');
    expect(section).toContain(path === 'README.md' ? '(deploy/README.md)' : '(../../deploy/README.md)');
    expect(section).toContain(path === 'README.md' ? '(docs/distribution.md)' : '(../distribution.md)');
});

const personaPhrases: Record<string, readonly string[]> = {
    'README.md': ['implemented, unreleased', 'opt-in and default off', 'observational, not a gate',
        'planned, not shipped', 'written safety assessment and separate approval', 'not yet run; budget pending'],
    'docs/i18n/README.zh-CN.md': ['已实现 / unreleased', 'opt-in、默认关闭', '分层仅供观测，不是闸门',
        '规划中、未交付', '书面安全评估与单独批准', '尚未运行、预算待定'],
    'docs/i18n/README.zh-TW.md': ['已實作 / unreleased', 'opt-in、預設關閉', '分層僅供觀測，不是閘門',
        '規劃中、未交付', '書面安全評估與單獨核准', '尚未執行、預算待定'],
    'docs/i18n/README.ja.md': ['実装済み / unreleased', 'opt-in、デフォルト無効', '階層は観測用であり、ゲートではありません',
        '計画中、未実装', '書面の安全性評価と別途承認', '未実施、予算未定'],
    'docs/i18n/README.ko.md': ['구현됨 / unreleased', 'opt-in, 기본 비활성화', '계층은 관측용이며 게이트가 아닙니다',
        '계획 중, 미구현', '서면 안전성 평가와 별도 승인', '미실행, 예산 미정'],
    'docs/i18n/README.es.md': ['implementados, sin publicar', 'opt-in y están desactivados por defecto', 'de observación, no una barrera',
        'planificado, no implementado', 'evaluación de seguridad por escrito y aprobación separada', 'no se ha ejecutado; presupuesto pendiente'],
};

it.each(readmes)('%s documents default-off v0.6a persona/layers and pending fake success/evaluation', path => {
    const text = readFileSync(path, 'utf8');
    const section = text.split('## Persona and layered leaks (v0.6a, unreleased)')[1]!.split('\n## ')[0]!;
    for (const phrase of [...personaPhrases[path]!, 'deception.persona: true', 'deception.layers: true',
        'D1 / D3 / D4', 'seed --persona', 'inert', 'noindex,nofollow,noarchive',
        'decoy_hit', 'canary_replay', 'persona.id', 'deception.layer', 'v0.5c', "mode: 'detect'", '#9', '#11']) {
        expect(section).toContain(phrase);
    }
    expect(section).toContain(path === 'README.md' ? '(docs/deception.md)' : '(../deception.md)');
    expect(section).toContain(path === 'README.md' ? '(docs/layered-leaks.md)' : '(../layered-leaks.md)');
});
