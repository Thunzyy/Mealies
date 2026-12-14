export type TimeZoneGroup = { region: string; zones: { value: string; label: string }[] };

function offset(timeZone: string, at: Date): string {
  const part = new Intl.DateTimeFormat('en', { timeZone, timeZoneName: 'shortOffset' }).formatToParts(at).find(item => item.type === 'timeZoneName');
  return part?.value ?? '';
}

/** IANA time zones grouped by region, labelled « City · GMT+1 », with the current value kept even if the browser does not list it. */
export function timeZoneGroups(current: string, at = new Date()): TimeZoneGroup[] {
  const listed = Intl.supportedValuesOf?.('timeZone') ?? [];
  const zones = [...new Set(['UTC', ...listed, ...(current ? [current] : [])])];
  const groups = new Map<string, TimeZoneGroup['zones']>();
  for (const value of zones) {
    const slash = value.indexOf('/');
    const region = slash > 0 ? value.slice(0, slash) : 'UTC';
    const city = (slash > 0 ? value.slice(slash + 1) : value).replaceAll('_', ' ').replaceAll('/', ' · ');
    let label = city;
    try { label = `${city} · ${offset(value, at)}`; } catch { /* an unknown zone keeps its plain name */ }
    groups.set(region, [...(groups.get(region) ?? []), { value, label }]);
  }
  return [...groups].map(([region, items]) => ({ region, zones: items.sort((a, b) => a.label.localeCompare(b.label)) }))
    .sort((a, b) => a.region === 'UTC' ? -1 : b.region === 'UTC' ? 1 : a.region.localeCompare(b.region));
}
