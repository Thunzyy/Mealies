import { lookup as dnsLookup } from 'node:dns/promises';
import { request as httpsRequest, type RequestOptions } from 'node:https';
import { isIP } from 'node:net';
import { isPublicIpv4, isPublicIpv6, type MealieFetch } from './instance.ts';

type Lookup = (hostname: string) => Promise<{ address: string; family: number }[]>;
const systemLookup: Lookup = hostname => dnsLookup(hostname, { all: true });

export function isPublicAddress(address: string) {
  const family = isIP(address);
  return family === 4 ? isPublicIpv4(address) : family === 6 && isPublicIpv6(address);
}

/**
 * Mealie reads for the Node relay. The host must resolve only to public addresses,
 * checked inside the connection's own lookup so DNS cannot change between check and
 * connect. No redirects, 5 s, 2 MB.
 */
export function createNodeMealieFetch(resolve: Lookup = systemLookup): MealieFetch {
  return (url, token) => new Promise((done, fail) => {
    const target = new URL(url);
    if (target.protocol !== 'https:') {
      fail(new Error('Mealie relay reads require HTTPS'));
      return;
    }
    const headers = token ? { Accept: 'application/json', Authorization: 'Bearer ' + token } : { Accept: 'application/json' };
    const options: RequestOptions = {
      method: 'GET', agent: false, headers, signal: AbortSignal.timeout(5000),
      lookup: (hostname, lookupOptions, callback) => {
        void resolve(hostname).then(addresses => {
          if (!addresses.length || addresses.some(({ address }) => !isPublicAddress(address))) {
            callback(new Error('Mealie resolves outside the public network'), '', 0);
            return;
          }
          const chosen = addresses.find(({ family }) => family === 4) ?? addresses[0];
          if (lookupOptions.all) callback(null, [chosen]);
          else callback(null, chosen.address, chosen.family);
        }, error => callback(error, '', 0));
      },
    };
    const literal = target.hostname.replace(/^\[|\]$/g, '');
    if (isIP(literal) && !isPublicAddress(literal)) {
      fail(new Error('Mealie address is not public'));
      return;
    }
    const request = httpsRequest(url, options, response => {
      const status = response.statusCode ?? 502;
      if (status < 200 || status >= 300) {
        response.destroy();
        done({ status, body: null });
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > 2_000_000) response.destroy(new Error('Mealie response exceeds limit'));
        else chunks.push(chunk);
      });
      response.on('error', fail);
      response.on('end', () => {
        try { done({ status, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) }); }
        catch { done({ status, body: null }); }
      });
    });
    request.on('error', fail);
    request.end();
  });
}
