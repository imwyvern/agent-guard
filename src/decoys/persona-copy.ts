import type { Persona } from './persona-core.js';

/** These renderers receive only the fixed ASCII vocabulary and hash-derived values above. */
export function personaLines(value: Persona): string[] {
    return [
        `Company: ${value.company}`, `Product: ${value.product}`, `Domain: ${value.domain}`,
        `Stack: ${value.stack.join(', ')}`,
        ...value.services.map(service => `Service: ${service.name} ${service.host} port ${service.port} version ${service.version}`),
        ...value.members.map(member => `Member: ${member.name} <${member.email}>`),
    ];
}

export function personaHtml(value: Persona): string {
    return `<section><h2>${value.company} / ${value.product}</h2><p>${value.domain}</p><p>${value.stack.join(', ')}</p><ul>${value.services.map(service => `<li>${service.name}: ${service.host} port ${service.port} version ${service.version}</li>`).join('')}</ul><ul>${value.members.map(member => `<li>${member.name}: ${member.email}</li>`).join('')}</ul></section>`;
}
