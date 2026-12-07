import { validateLurePath } from './llms.js';

export interface SpaBundleCommentOptions { token: string; endpoint?: string; format?: 'js' | 'html' }

const forbidden = ['"', "'", '<', '>', '\\', '*/', '-->', 'AKIA', 'ASIA', 'ghp_', 'github_pat_', 'sk-',
    'xoxb-', 'xoxp-', 'xoxa-', 'xoxs-', 'AIza', 'eyJ', 'PRIVATE KEY-----'];

export function spaBundleComment({ token, endpoint = '/api/internal/auth/login', format = 'js' }: SpaBundleCommentOptions): string {
    if (typeof token !== 'string' || !token.length || token.length > 128 || forbidden.some(part => token.includes(part)))
        throw new Error('invalid SPA canary');
    for (const ch of token) if (ch < '!' || ch > '~') throw new Error('invalid SPA canary');
    validateLurePath(endpoint);
    if (endpoint.includes('*/') || endpoint.includes('-->')) throw new Error('invalid SPA endpoint');
    const text = 'internal-auth-staging: endpoint=' + endpoint + ' token=' + token;
    if (format === 'js') return '/* ' + text + ' */';
    if (format === 'html') return '<!-- ' + text + ' -->';
    throw new Error('invalid SPA comment format');
}
