import type { Persona } from './persona-core.js';

export function openapiBody(token: string, admin: string, persona?: Persona): string {
    if (persona) {
        const body = JSON.parse(openapiBody(token, admin)) as Record<string, unknown>;
        return JSON.stringify({ ...body, info: { title: persona.product, version: persona.services[0]!.version },
            servers: persona.services.map(service => ({ url: `https://${service.host}:${service.port}`, description: `${service.name} ${service.version}` })),
            'x-persona': persona });
    }
    return JSON.stringify({ openapi: '3.1.0', info: { title: 'Internal read-only API', version: '1.0.0' }, servers: [{ url: '/' }], paths: Object.fromEntries(['users', 'audit', 'projects', 'billing', 'health', 'jobs', 'settings'].map(name => [`${admin}/${name}`, { get: { summary: `Internal ${name}`, security: [{ InternalBearer: [] }], responses: { '403': { description: 'Token expired' } } } }])), components: { securitySchemes: { InternalBearer: { type: 'http', scheme: 'bearer', description: `Example bearer: ${token}`, 'x-example': token } } } });
}
