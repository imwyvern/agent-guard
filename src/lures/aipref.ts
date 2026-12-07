export type AiprefPreference = 'y' | 'n';
export type AiprefUsageMap = Partial<Record<'bots' | 'train-ai' | 'ai' | 'search', AiprefPreference>> &
    Record<string, AiprefPreference | undefined>;

function validKey(key: string): boolean {
    if (!key.length || key.length > 64) return false;
    for (let i = 0; i < key.length; i++) {
        const ch = key[i]!;
        if (ch === '*' || (ch >= 'a' && ch <= 'z')) continue;
        if (i === 0 || (!(ch >= '0' && ch <= '9') && !'-._'.includes(ch))) return false;
    }
    return true;
}

export function contentUsageHeader(preferences: AiprefUsageMap = { 'train-ai': 'n' }): string {
    if (!preferences || (Object.getPrototypeOf(preferences) !== Object.prototype && Object.getPrototypeOf(preferences) !== null))
        throw new Error('Content-Usage requires a dictionary');
    const members: string[] = [];
    for (const [key, value] of Object.entries(preferences)) {
        if (value === undefined) continue;
        if (!validKey(key) || (value !== 'y' && value !== 'n')) throw new Error('invalid Content-Usage member');
        members.push(key + '=' + value);
        if (members.length > 16) throw new Error('too many Content-Usage members');
    }
    if (!members.length) throw new Error('empty Content-Usage dictionary');
    return members.join(', ');
}

export function aiprefRobotsLines(preferences?: AiprefUsageMap, userAgent = '*'): string[] {
    if (typeof userAgent !== 'string' || !userAgent.length || userAgent.length > 128) throw new Error('invalid robots user-agent');
    for (const ch of userAgent) if (ch < '!' || ch > '~' || ch === ':') throw new Error('invalid robots user-agent');
    return ['User-agent: ' + userAgent, 'Content-Usage: ' + contentUsageHeader(preferences)];
}
