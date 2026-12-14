import type { CatalogueManifest } from '../../shared/catalogue-contract/contract';

// Adopted user photos belong to their contributors, so a self-hosted import never receives them.
export function importableManifest(manifest: CatalogueManifest, adoptedHashes: ReadonlySet<string>): CatalogueManifest {
  return { ...manifest, entries: manifest.entries.filter(entry => !entry.image || !adoptedHashes.has(entry.image.hash)) };
}

// A Worker's subrequest to another zone leaves from Cloudflare's shared egress addresses, so
// CF-Connecting-IP would put every self-hosted importer in one bucket. CF-Worker names the
// calling Worker's zone and keeps each importer in its own bucket.
export function importRateKey(headers: Headers): string {
  return headers.get('CF-Worker') ?? headers.get('CF-Connecting-IP') ?? 'local';
}
