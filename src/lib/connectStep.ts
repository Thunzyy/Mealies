import type { AppInfo, ProxyHeader } from './mealieApi';

export type SignInMethod = 'password' | 'api-token' | 'browser' | 'oidc';

export interface ConnectOptions {
  methods: SignInMethod[];
  defaultMethod: SignInMethod;
}

/** The address as the app stores it, or null when it is not an http(s) URL with a host. */
export function normalizeServerUrl(input: string): string | null {
  const url = input.trim().replace(/\/+$/, '');
  return /^https?:\/\/[^/]/.test(url) ? url : null;
}

/**
 * Whether a typed address looks finished enough to check the server on its own: the host ends in a
 * domain of two letters or more, is an IPv4 address or localhost, or a port follows it.
 */
export function isCompleteServerAddress(input: string): boolean {
  const match = /^https?:\/\/([^/:?#]+)(:\d+)?(?:[/?#]|$)/i.exec(input.trim());
  if (!match) return false;
  const [, host, port] = match;
  return Boolean(port) || host.toLowerCase() === 'localhost'
    || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || /[^.]\.[a-z]{2,}$/i.test(host);
}

/**
 * What the sign-in menu offers for a server. A null answer (unreachable, older Mealie, or a proxy
 * in the way) keeps credentials, token and browser. Username and password come first wherever the
 * server accepts them; a server that refuses passwords starts on its SSO when it has one.
 */
export function connectOptions(appInfo: AppInfo | null): ConnectOptions {
  const passwords = appInfo?.allowPasswordLogin !== false;
  const oidc = appInfo?.enableOidc ?? false;
  const methods: SignInMethod[] = [...(passwords ? ['password' as const] : []), 'api-token', 'browser', ...(oidc ? ['oidc' as const] : [])];
  return { methods, defaultMethod: passwords ? 'password' : oidc ? 'oidc' : 'api-token' };
}
export interface SignInInputs {
  headers: ProxyHeader[];
  username: string;
  password: string;
  apiToken: string;
}

/**
 * The fields the sign-in step opens with. What was typed belongs to the server it was typed for:
 * another server starts from its own saved headers and its single saved account, so a proxy secret
 * or a password is never sent to a server it was not meant for.
 */
export function startingInputs(
  server: string,
  inputsServer: string | null,
  saved: { headers: ProxyHeader[]; accounts: { username: string; password: string }[] },
  typed: SignInInputs,
): SignInInputs {
  if (server === inputsServer) return typed;
  const account = saved.accounts.length === 1 ? saved.accounts[0] : null;
  return { headers: saved.headers, username: account?.username ?? '', password: account?.password ?? '', apiToken: '' };
}
