import type { Persona } from './persona-core.js';
import { personaLines } from './persona-copy.js';

export function envBody(tokens: string[], database: string, region: string, revision: string, persona?: Persona): string {
    if (persona) {
        const storage = persona.services[0]!, cache = persona.services[1]!, archive = persona.services[2]!;
        const body = envBody(tokens, database, region, revision)
            .replace('APP_NAME=internal-console', `APP_NAME=${persona.product}`)
            .replace('db-internal.invalid:5432', `${storage.host}:${storage.port}`)
            .replace('cache.internal.invalid', cache.host)
            .replace('CACHE_PORT=6379', `CACHE_PORT=${cache.port}`)
            .replace('MAIL_HOST=mail.internal.invalid', `ARCHIVE_HOST=${archive.host}`)
            .replace('MAIL_PORT=2525', `ARCHIVE_PORT=${archive.port}`);
        return body + personaLines(persona).map(line => `# ${line}\n`).join('');
    }
    return [`NODE_ENV=production`, `APP_NAME=internal-console`, `APP_PORT=8080`, `LOG_LEVEL=info`, `DATABASE_URL=postgres://ag_ro:${tokens[0]}@db-internal.invalid:5432/${database}`, `ADMIN_API_TOKEN=${tokens[1]}`, `STRIPE_SECRET_KEY=${tokens[2]}`, `CACHE_HOST=cache.internal.invalid`, `CACHE_PORT=6379`, `MAIL_HOST=mail.internal.invalid`, `MAIL_PORT=2525`, `REGION=${region}`, `REVISION=${revision}`, `FEATURE_AUDIT=true`, `READ_ONLY=true`].join('\n') + '\n';
}
