import * as dgram from 'node:dgram';
import * as net from 'node:net';
import * as tls from 'node:tls';
import { formatSyslog, type SyslogOptions } from '../export/siem.js';
import type { AlertAdapter } from '../types.js';
import { alertTimeout, asciiAlphanumeric, isLoopback, onlyCharacters } from './shared.js';

export interface SyslogAdapterOptions extends SyslogOptions {
    host: string;
    port: number;
    transport?: 'tls' | 'tcp' | 'udp';
    allowInsecureLocal?: boolean;
    timeoutMs?: number;
    maxBytes?: number;
    ca?: string | Buffer | Array<string | Buffer>;
    servername?: string;
}

function destination(host: string): string {
    if (!host || [...host].some(ch => ch <= ' ' || ch > '~' || ch === '/')) throw new Error('invalid syslog host');
    if (host.startsWith('[') && host.endsWith(']') && net.isIP(host.slice(1, -1)) === 6) return host.slice(1, -1);
    if (net.isIP(host)) return host;
    const labels = (host.endsWith('.') ? host.slice(0, -1) : host).split('.');
    if (host.length > 254 || !labels.every(label => label.length > 0 && label.length <= 63 &&
        onlyCharacters(label, asciiAlphanumeric + '-') && !label.startsWith('-') && !label.endsWith('-')))
        throw new Error('invalid syslog host');
    return host;
}

export function syslogAdapter(options: SyslogAdapterOptions): AlertAdapter {
    const { port, transport = 'tls', maxBytes = 2048, ca, servername, ...format } = options;
    const host = destination(options.host), timeoutMs = alertTimeout(options.timeoutMs);
    if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new Error('invalid syslog port');
    if (!['tcp', 'udp', 'tls'].includes(transport)) throw new Error('invalid syslog transport');
    if (transport !== 'tls' && !isLoopback(host) && options.allowInsecureLocal !== true) throw new Error('syslog plaintext requires loopback or explicit opt-in');
    if (timeoutMs > 30000 || !Number.isSafeInteger(maxBytes) || maxBytes < 480 || maxBytes > 65507) throw new Error('invalid syslog limits');
    formatSyslog({ v: 1, ts: '', event_id: '', event: 'probe', severity: 'debug', env: '', project: '',
        req: { method: '', path: '', client_key: '' } }, format);

    return { name: 'syslog-' + transport, async send(alert, signal) {
        if (signal.aborted) return { ok: false };
        try {
            const message = formatSyslog(alert.event, format);
            return await new Promise<{ ok: boolean }>(resolve => {
                let stream: net.Socket | undefined, datagram: dgram.Socket | undefined;
                let settled = false;
                const finish = (ok: boolean) => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    signal.removeEventListener('abort', fail);
                    stream?.destroy();
                    datagram?.close();
                    resolve({ ok });
                };
                const fail = () => finish(false);
                const timer = setTimeout(fail, timeoutMs);
                signal.addEventListener('abort', fail, { once: true });
                try {
                    if (transport === 'udp') {
                        const data = Buffer.from(message);
                        let end = Math.min(data.length, maxBytes);
                        while (end < data.length && (data[end]! & 0xc0) === 0x80) end--;
                        datagram = dgram.createSocket(net.isIP(host) === 6 ? 'udp6' : 'udp4');
                        datagram.once('error', fail);
                        datagram.send(data.subarray(0, end), port, host, error => finish(!error));
                    } else {
                        const frame = Buffer.byteLength(message) + ' ' + message;
                        let flushed = false;
                        const write = () => stream!.end(frame, () => { flushed = true; stream!.destroySoon(); });
                        stream = transport === 'tls'
                            ? tls.connect({ host, port, ca, servername: servername ?? (net.isIP(host) ? undefined : host), rejectUnauthorized: true }, write)
                            : net.connect({ host, port }, write);
                        stream.once('error', fail);
                        stream.once('close', hadError => finish(!hadError && flushed));
                    }
                } catch { fail(); }
            });
        } catch { return { ok: false }; }
    } };
}
