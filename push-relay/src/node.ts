import { createServer, type IncomingMessage } from 'node:http';
import { ExpoTransport, tick } from './dispatch.ts';
import { createNodeMealieFetch } from './node-fetch.ts';
import { createRelay } from './relay.ts';
import { openSqlite } from './sqlite-db.ts';
import { PushStore } from './store.ts';

const maxBody = 96_000;

/** Converts a Node request; undefined when the body is too large (read to the end so a 413 can be sent). */
async function toRequest(incoming: IncomingMessage) {
  const chunks: Buffer[] = [];
  let size = 0;
  if (incoming.method !== 'GET' && incoming.method !== 'HEAD') {
    for await (const chunk of incoming) {
      const bytes = Buffer.from(chunk);
      size += bytes.length;
      if (size <= maxBody) chunks.push(bytes);
    }
  }
  if (size > maxBody) return;
  const headers = new Headers();
  const raw = incoming.rawHeaders;
  for (let index = 0; index + 1 < raw.length; index += 2) {
    // The client address comes from the socket (or a trusted proxy's header), never from the caller.
    if (!['x-relay-client-ip', 'cf-connecting-ip'].includes(raw[index].toLowerCase())) headers.append(raw[index], raw[index + 1]);
  }
  const forwarded = process.env.PUSH_TRUST_PROXY === '1' ? incoming.headers['x-forwarded-for']?.toString().split(',')[0]?.trim() : undefined;
  const address = forwarded || incoming.socket.remoteAddress;
  if (address) headers.set('x-relay-client-ip', address);
  return new Request('http://relay.local' + (incoming.url ?? '/'), {
    method: incoming.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined,
  });
}

async function main() {
  const port = Number(process.env.PUSH_PORT ?? 8090);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PUSH_PORT');
  const store = new PushStore(await openSqlite(process.env.PUSH_DATABASE ?? '/data/push.sqlite',
    process.env.PUSH_MIGRATIONS));
  const transport = new ExpoTransport(process.env.EXPO_ACCESS_TOKEN);
  let running = false;
  const dispatch = async () => {
    if (running) return;
    running = true;
    try { await tick(store, transport); }
    catch { console.warn('Push queue processing failed'); }
    finally { running = false; }
  };
  const relay = createRelay({ store, publicUrl: process.env.PUSH_PUBLIC_URL, mealie: createNodeMealieFetch(), dispatch, background: task => { void task; } });
  const server = createServer({ requestTimeout: 10_000, headersTimeout: 5000 }, (incoming, outgoing) => {
    void toRequest(incoming).then(request => request ? relay(request) : new Response(null, { status: 413 })).then(async response => {
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    }).catch(() => {
      if (!outgoing.headersSent) outgoing.writeHead(500);
      outgoing.end();
    });
  });
  server.listen(port, process.env.PUSH_BIND ?? '0.0.0.0', () => {
    console.info('Mealie Mobile push relay listening on port ' + port);
    setInterval(() => { void dispatch(); }, 3000).unref();
  });
}

void main().catch(() => {
  console.error('Cannot start the push relay. Check PUSH_DATABASE access and PUSH_PORT.');
  process.exitCode = 1;
});
