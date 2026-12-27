/* eslint-env node */
// Where a portable journey runs. The steps are the same in both; what differs is who answers.
//
//   stand-in   a server of our own on this computer (e2e/journeys/standin.mjs). It can lose a
//              connection without a sign, or be a server from before. No account is real.
//   staging    the real API and the real pages behind one address, on an isolated machine, with
//              made-up accounts. It is started by whoever runs the acceptance tests, who gives
//              its address (--base-url) and a file that makes accounts (--people):
//
//                export async function person(name, flags)   -> { id, username, access, refresh, ... }
//                export const apiCommit                      the exact commit the API was built from
//                export const isolation                      [[what, true | false, seen], ...]
//
// Only an address on this computer is accepted as staging: these journeys press buttons and write
// things, and must never reach the live site by a mistyped address.
//
// A site: { url, port, server, start, enter(context), received(conversation, words), failures,
//           outside, close }. `server` is the stand-in, or null in staging.
import path from "node:path";
import { pathToFileURL } from "node:url";
import { FLAGS, makeServer, returningPerson } from "../journeys/lib.mjs";
import { serveStandIn } from "../journeys/standin.mjs";

const HERE_ONLY = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function checkBaseUrl(text) {
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new Error(`--base-url is not an address: ${text}`);
  }
  if (!/^https?:$/.test(url.protocol) || !HERE_ONLY.has(url.hostname)) throw new Error(`--base-url must be on this computer (localhost), not ${url.hostname || text}`);
  return url.origin;
}

const preferencesFor = (settings) => returningPerson({ theme: settings.theme, ...(settings.textSize ? { text_size: settings.textSize } : {}) });

export function standIn({ dist }) {
  return {
    environment: "stand-in",
    api: { commit: "stand-in" },
    isolation: null,
    async open({ flags, settings, prepare = () => {}, server: options = {}, seed = {} }) {
      const server = makeServer({ flags: { ...FLAGS, ...flags }, preferences: preferencesFor(settings), ...options });
      prepare(server);
      const site = await serveStandIn({ dist, server, seed: { theme: settings.theme, ...seed } });
      return {
        url: site.url,
        port: site.port,
        server,
        start: "/dashboard",
        // The starting state is in the page itself, so that a phone gets it too.
        enter: async () => {},
        received: async (_conversation, words) => server.spoken.filter((u) => u.text === words).length,
        failures: site.failures,
        outside: site.refused,
        close: site.close,
      };
    },
  };
}

/** Runs in the page before the app: the session of a made-up account, and the look of this run. */
function seedSession({ access, refresh, theme }) {
  if (sessionStorage.getItem("tm_e2e_seeded")) return;
  sessionStorage.setItem("tm_e2e_seeded", "1");
  localStorage.setItem("tm_access_token", access);
  localStorage.setItem("tm_refresh_token", refresh);
  localStorage.setItem("tm_theme", theme);
  // As the app writes it (src/theme/startupTheme.js): the theme, and whose it is. In the older form
  // it was not read, and every page of a returning person began light and then changed colour.
  let owner = null;
  try {
    owner = JSON.parse(atob(localStorage.getItem("tm_refresh_token").split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).sub || null;
  } catch {
    // no session, or a token that names nobody
  }
  localStorage.setItem("tm_theme_resolved", JSON.stringify({ t: theme, u: owner }));
}

/** What a --people file must give, or nothing runs. */
export function checkPeople({ person, apiCommit, isolation }) {
  if (typeof person !== "function" || !/^[0-9a-f]{40}$/.test(apiCommit || "") || !Array.isArray(isolation) || !isolation.length) {
    throw new Error("the --people file must export person(name, flags), apiCommit (40 characters) and isolation (what was looked at, and found)");
  }
  const open = isolation.filter(([, alone]) => alone !== true);
  if (open.length) throw new Error(`the staging is not isolated: ${open.map(([what]) => what).join("; ")}`);
  return { person, apiCommit, isolation };
}

export async function staging({ baseUrl, people }) {
  const url = checkBaseUrl(baseUrl);
  if (!people) throw new Error("staging needs --people <file>");
  const { person, apiCommit, isolation } = checkPeople(await import(pathToFileURL(path.resolve(people)).href));
  return {
    environment: "staging",
    api: { commit: apiCommit },
    isolation,
    async open({ name, flags, settings }) {
      const who = await person(name, { ...FLAGS, ...flags });
      const ask = async (method, where, body) => {
        const answer = await fetch(`${url}/api/v1${where}`, {
          method,
          headers: { Authorization: `Bearer ${who.access}`, ...(body ? { "Content-Type": "application/json" } : {}) },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
        if (!answer.ok) throw new Error(`staging answered ${answer.status} to ${method} ${where.replace(/[0-9a-f-]{36}/g, "<id>")}`);
        return answer.status === 204 ? null : answer.json();
      };
      await ask("PUT", "/me/preferences", preferencesFor(settings));
      const outside = [];
      return {
        url,
        port: Number(new URL(url).port) || (url.startsWith("https") ? 443 : 80),
        server: null,
        // Home waits for the classic service, which does not run there.
        start: "/conversation",
        enter: async (context) => {
          await context.addInitScript(seedSession, { access: who.access, refresh: who.refresh, theme: settings.theme });
          const asked = (to) => {
            if (/^(https?|wss?):/.test(to) && new URL(to).host !== new URL(url).host) outside.push(new URL(to).origin);
          };
          context.on("request", (r) => asked(r.url()));
          context.on("page", (page) => page.on("websocket", (ws) => asked(ws.url())));
        },
        // The proof that words were stored, and how often: the server's own list, asked as this person.
        received: async (conversation, words) => (await ask("GET", `/conversations/${conversation}/utterances`)).items.filter((u) => u.text === words).length,
        failures: [],
        outside,
        close: async () => {},
      };
    },
  };
}
