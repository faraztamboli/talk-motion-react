/**
 * The stand-in web server of the portable browser journeys (e2e/journeys/standin.mjs), asked
 * directly, with no browser: what it serves, how it answers, and what it lets a page reach.
 * It is test code; this test is here because the unit tests run on every change.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeServer, returningPerson, seedDevice, seedValues } from "../../e2e/journeys/lib.mjs";
import { serveStandIn, withSeed } from "../../e2e/journeys/standin.mjs";

// the package for Node, not the stub it has for browsers
const WebSocket = createRequire(import.meta.url)("ws");

const PAGE = "<!doctype html><html><head><title>TalkMotion</title><script src=\"/app.js\"></script></head><body></body></html>";
let dist;
let site;
let server;

beforeEach(async () => {
  dist = fs.mkdtempSync(path.join(os.tmpdir(), "tm-standin-"));
  fs.writeFileSync(path.join(dist, "index.html"), PAGE);
  fs.writeFileSync(path.join(dist, "app.js"), "console.log('app')");
  fs.writeFileSync(path.join(path.dirname(dist), `${path.basename(dist)}-outside.txt`), "outside");
  server = makeServer({ preferences: returningPerson() });
  site = await serveStandIn({ dist, server, name: "127.0.0.1" });
});
afterEach(async () => {
  await site.close();
  fs.rmSync(dist, { recursive: true, force: true });
  fs.rmSync(`${dist}-outside.txt`, { force: true });
});

const talk = () => new Promise((resolve, reject) => {
  const ws = new WebSocket(`${site.url.replace("http", "ws")}/ws/conversations/c1?token=x`);
  const heard = [];
  ws.on("message", (data) => heard.push(JSON.parse(data)));
  ws.on("open", () => resolve({ ws, heard, send: (type, payload = {}) => ws.send(JSON.stringify({ id: "1", type, payload })) }));
  ws.on("error", reject);
});
const until = async (what) => {
  for (let i = 0; i < 100 && !what(); i += 1) await new Promise((r) => { setTimeout(r, 20); });
  expect(Boolean(what())).toBe(true);
};

describe("the stand-in web server", () => {
  it("gives the build's files, and the app's page with 200 for everything else, as production does", async () => {
    const js = await fetch(`${site.url}/app.js`);
    expect([js.status, js.headers.get("content-type"), await js.text()]).toEqual([200, "text/javascript", "console.log('app')"]);
    for (const address of ["/", "/index.html", "/conversation/c1", "/missing.js"]) {
      const page = await fetch(site.url + address);
      expect(page.status, address).toBe(200);
      expect(page.headers.get("content-type"), address).toBe("text/html; charset=utf-8");
      expect(await page.text(), address).toContain("<title>TalkMotion</title>");
    }
  });

  it("gives nothing from outside the build", async () => {
    const outside = `..%2f${path.basename(dist)}-outside.txt`;
    const text = await (await fetch(`${site.url}/${outside}`)).text();
    expect(text).toContain("<title>TalkMotion</title>");
    expect(text).not.toContain("outside");
  });

  it("puts the starting state in before the app's first script, and no value can break out of it", async () => {
    const page = await (await fetch(site.url)).text();
    expect(page.indexOf("tok-signer")).toBeGreaterThan(0);
    expect(page.indexOf("tok-signer")).toBeLessThan(page.indexOf("/app.js"));
    const odd = withSeed(PAGE, seedValues({ storage: { note: "</script><script>alert(1)</script>" } }));
    expect(odd.match(/<\/script>/g)).toHaveLength(2); // the seed's own and the app's
    expect(() => withSeed("<p>no head</p>", [])).toThrow("no <head>");
  });

  it("the starting state is what a signed-in device has, and is put in once", () => {
    const box = () => {
      const kept = {};
      return { kept, setItem: (k, v) => { kept[k] = String(v); }, getItem: (k) => kept[k] ?? null };
    };
    const [local, session] = [box(), box()];
    const code = `(${seedDevice.toString()})(${JSON.stringify(seedValues({ theme: "dark", account: 7 }))})`;
    // eslint-disable-next-line no-new-func
    const inPage = new Function("window", "localStorage", "sessionStorage", "EventTarget", code);
    inPage({}, local, session, class {});
    expect(local.kept).toMatchObject({ token: "tok-signer", tm_access_token: "api-tok-signer", tm_theme: "dark" });
    expect(JSON.parse(Buffer.from(local.kept.tm_refresh_token.split(".")[1], "base64url"))).toMatchObject({ sub: "7" });
    local.setItem("tm_theme", "light"); // the person changes it
    inPage({}, local, session, class {});
    expect(local.kept.tm_theme).toBe("light");
  });

  it("answers the API as the in-page stand-in does, and keeps what was changed", async () => {
    const api = (p, options) => fetch(`${site.url}/api/v1${p}`, options);
    expect((await (await api("/me")).json()).username).toBe("signer");
    await api("/me/preferences", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ changes: { "accessibility.theme": "dark" } }) });
    expect(server.preferences.accessibility.theme).toBe("dark");
    const made = await api("/conversations", { method: "POST", body: JSON.stringify({ mode: "same_device" }) });
    expect([made.status, (await made.json()).id, server.created]).toEqual([201, "c1", [{ mode: "same_device" }]]);
    const gone = await api("/me/pass", { method: "DELETE" });
    expect([gone.status, await gone.text()]).toEqual([204, ""]);
  });

  it("gives no answer at all while it is offline, and answers again after", async () => {
    server.offline = true;
    await expect(fetch(`${site.url}/api/v1/me`)).rejects.toThrow();
    server.offline = false;
    expect((await fetch(`${site.url}/api/v1/me`)).status).toBe(200);
  });

  it("carries a conversation: greeting, words both ways, one answer for one message", async () => {
    server.answers = true;
    const { ws, heard, send } = await talk();
    send("hello");
    await until(() => heard.some((m) => m.type === "hello.ack"));
    server.say(1, "Good morning.");
    await until(() => heard.some((m) => m.payload.text === "Good morning."));
    send("speak.confirm", { text: "Hello.", client_msg_id: "a" });
    send("speak.confirm", { text: "Hello.", client_msg_id: "a" });
    await until(() => heard.filter((m) => m.type === "speak.accepted").length === 2);
    expect(server.spoken.map((u) => u.text)).toEqual(["Hello."]);
    ws.close();
  });

  it("can lose the connection the three ways the journeys use: cut, silent, and not there", async () => {
    const first = await talk();
    await until(() => server.socket);
    const closed = new Promise((r) => { first.ws.on("close", (code) => r(code)); });
    server.drop();
    expect(await closed).toBe(1012);

    server.socket = null;
    const second = await talk();
    await until(() => server.socket);
    const before = server.sent.length;
    server.deafen("lost");
    second.send("speak.confirm", { text: "Hello?", client_msg_id: "b" });
    await new Promise((r) => { setTimeout(r, 150); });
    expect([second.ws.readyState, server.sent.length, second.heard]).toEqual([WebSocket.OPEN, before, []]);
    second.ws.close();

    server.socketDown = true;
    const third = new WebSocket(`${site.url.replace("http", "ws")}/ws/conversations/c1`);
    expect(await new Promise((r) => { third.on("close", (code) => r(code)); })).toBe(1012);
  });

  it("tells the browser to reach no other site, and lists what it refused", async () => {
    const policy = (await fetch(site.url)).headers.get("content-security-policy");
    expect(policy).toMatch(/^default-src 'self' data: blob:/);
    expect(policy).not.toMatch(/https:|\s\*/);
    await fetch(`${site.url}/__standin/refused`, { method: "POST", body: JSON.stringify({ "csp-report": { "blocked-uri": "https://fonts.googleapis.com" } }) });
    expect(site.refused).toEqual(["https://fonts.googleapis.com"]);
  });
});
