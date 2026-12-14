import { ExpoTransport, tick } from './dispatch.ts';
import { fetchMealie } from './instance.ts';
import { createRelay } from './relay.ts';
import { PushStore } from './store.ts';

interface Env {
  DB: D1Database;
  /** Only when the Expo project enables enhanced push security. */
  EXPO_ACCESS_TOKEN?: string;
  /** Optional Workers Rate Limiting binding, keyed by household channel. */
  EVENT_LIMIT?: RateLimit;
}

let cached: { env: Env; store: PushStore; transport: ExpoTransport; relay: ReturnType<typeof createRelay> } | undefined;

function relayFor(env: Env) {
  if (cached?.env !== env) {
    const store = new PushStore(env.DB);
    const transport = new ExpoTransport(env.EXPO_ACCESS_TOKEN);
    const limiter = env.EVENT_LIMIT;
    cached = { env, store, transport, relay: createRelay({
      store, mealie: fetchMealie,
      dispatch: () => tick(store, transport),
      limit: limiter ? async key => (await limiter.limit({ key })).success : undefined,
    }) };
  }
  return cached;
}

export default {
  fetch(request, env, ctx) {
    return relayFor(env).relay(request, task => ctx.waitUntil(task));
  },
  scheduled(_controller, env, ctx) {
    const { store, transport } = relayFor(env);
    ctx.waitUntil(tick(store, transport));
  },
} satisfies ExportedHandler<Env>;
