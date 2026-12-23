import { readFileSync } from 'node:fs';
import { createServer, type AddressInfo, type Socket } from 'node:net';
import { join } from 'node:path';
import { TLSSocket } from 'node:tls';

const fixture = (name: string) => readFileSync(join(import.meta.dirname, 'fixtures', name), 'utf8');

/** The server's self-signed certificate, for `localhost`. Nothing trusts it unless the test makes it trusted. */
export const smtpServerCertificate = fixture('smtp-localhost.crt');
const key = fixture('smtp-localhost.key');

/** What the server read from its client, split by whether the connection was encrypted at that moment. */
export type SmtpTraffic = { plain: string; encrypted: string };

/** A minimal SMTP server on a free port of `localhost` that accepts any login and any email, and records what it reads. */
export async function startSmtpServer({ offersStartTls }: { offersStartTls: boolean }) {
    const traffic: SmtpTraffic = { plain: '', encrypted: '' };
    const sockets = new Set<Socket>();

    function serve(socket: Socket, encrypted: boolean) {
        let buffered = '';
        let inMessage = false;
        const reply = (line: string) => socket.write(`${line}\r\n`);

        function answer(line: string) {
            if (inMessage) {
                if (line === '.') {
                    inMessage = false;
                    reply('250 Accepted');
                }
                return;
            }
            const command = line.split(' ')[0].toUpperCase();
            if (command === 'EHLO') {
                reply(offersStartTls && !encrypted ? '250-localhost\r\n250-STARTTLS\r\n250 AUTH PLAIN' : '250-localhost\r\n250 AUTH PLAIN');
            } else if (command === 'STARTTLS' && offersStartTls && !encrypted) {
                socket.off('data', read);
                reply('220 Ready to start TLS');
                serve(new TLSSocket(socket, { isServer: true, key, cert: smtpServerCertificate }), true);
            } else if (command === 'AUTH') {
                reply('235 Authenticated');
            } else if (command === 'MAIL' || command === 'RCPT') {
                reply('250 OK');
            } else if (command === 'DATA') {
                inMessage = true;
                reply('354 Go ahead');
            } else if (command === 'QUIT') {
                reply('221 Bye');
                socket.end();
            } else {
                reply('502 Command not implemented');
            }
        }

        function read(chunk: Buffer) {
            const text = chunk.toString('utf8');
            traffic[encrypted ? 'encrypted' : 'plain'] += text;
            buffered += text;
            const lines = buffered.split('\r\n');
            buffered = lines.pop() ?? '';
            lines.forEach(answer);
        }

        socket.on('data', read);
        // A client that rejects the certificate drops the connection; that is its refusal, not a server failure.
        socket.on('error', () => socket.destroy());
    }

    const server = createServer((socket) => {
        sockets.add(socket);
        socket.on('close', () => sockets.delete(socket));
        serve(socket, false);
        socket.write('220 localhost ESMTP\r\n');
    });
    await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));

    return {
        port: (server.address() as AddressInfo).port,
        traffic,
        stop: () =>
            new Promise<void>((resolve) => {
                server.close(() => resolve());
                sockets.forEach((socket) => socket.destroy());
            })
    };
}
