// Typed RPC client. Types come straight from `server/src/actions.ts` — no
// codegen. `createActionClient` returns a proxy that POSTs `{action, args}`
// to `./actions` and returns the typed response.
//
// Universal edition: the app is multi-account. The session token (from
// sign-up / log-in) is kept in localStorage and injected into every data
// action's args by the proxy below, so call sites stay `api.getBank({})`
// while the server scopes everything to the signed-in account. Auth
// actions (signUp / logIn / getAccount) and the global seedContent are
// passed through untouched.

import type { Actions } from "../../server/src/actions";
import { createActionClient } from "@hatch/space-sdk/client";

const TOKEN_KEY = "aab-universal-session";

export function getSessionToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setSessionToken(token: string | null): void {
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Storage unavailable (private view) — in-memory state still carries
    // the session for this visit; a reload will ask for sign-in again.
  }
}

const rawClient = createActionClient<typeof Actions>();

const PASSTHROUGH = new Set(["signUp", "logIn", "getAccount", "seedContent"]);

type AnyFn = (args: Record<string, unknown>) => unknown;

const apiProxy = new Proxy(rawClient, {
  get(target, prop, receiver) {
    const value = Reflect.get(target, prop, receiver) as unknown;
    if (typeof value !== "function" || typeof prop !== "string") return value;
    if (PASSTHROUGH.has(prop)) return value;
    const fn = value as AnyFn;
    return (args: Record<string, unknown> = {}) =>
      fn({ ...args, sessionToken: getSessionToken() ?? "" });
  },
});

export const api = apiProxy;

// Re-exported for convenience so client code can do
//
//     import { api, type ApiResponse } from "./api";
//
// They are also available directly from "@hatch/space-sdk/client".
export type { ApiRequest, ApiResponse } from "@hatch/space-sdk/client";
