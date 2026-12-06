import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ rpc: null }));
vi.mock("../../api/rpc", () => ({ rpc: (...a) => m.rpc(...a), sessionToken: () => "tok" }));

import { sendContactMessage, toContactFields, topicLabel } from "./sendContactMessage";

const values = { name: " Ana ", email: " ana@example.org ", topic: "login", message: " I forgot my password. " };
const okFetch = () => vi.fn().mockResolvedValue({ ok: true });

describe("toContactFields", () => {
  it("fills the contact template's four fields in plain words", () => {
    const f = toContactFields(values, { page: "/forgetpassword" });
    expect(f).toEqual({
      first_name: "Ana",
      last_name: "[App: I can't log in]",
      email: "ana@example.org",
      message: "Topic: I can't log in\nSent from: /forgetpassword\n\nI forgot my password.",
    });
  });

  it("treats an unknown topic as something else", () => {
    expect(topicLabel("nope")).toBe("Something else");
  });
});

describe("sendContactMessage", () => {
  beforeEach(() => {
    m.rpc = null;
  });

  it("e-mails through EmailJS and records a copy with the server's five arguments", async () => {
    m.rpc = vi.fn().mockResolvedValue({ status: "Initialized" });
    const fetchImpl = okFetch();
    const out = await sendContactMessage(values, { fetchImpl });
    expect(out).toEqual({ emailed: true, recorded: true });

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://api.emailjs.com/api/v1.0/email/send");
    const body = JSON.parse(init.body);
    expect(body.service_id).toBe("service_tc4ncd4");
    expect(body.template_id).toBe("template_8vwlwpg");
    expect(body.template_params.email).toBe("ana@example.org");

    const [name, args] = m.rpc.mock.calls[0];
    expect(name).toBe("addContactUsMessage");
    expect(args).toEqual(["tok", "Ana", "[App: I can't log in]", "ana@example.org", expect.stringContaining("I forgot")]);
  });

  it("counts as sent when the e-mail goes out even if the server copy fails", async () => {
    m.rpc = async () => {
      throw new Error("disconnected");
    };
    expect(await sendContactMessage(values, { fetchImpl: okFetch() })).toEqual({ emailed: true, recorded: false });
  });

  it("reports not sent when the e-mail fails, even if the server kept a copy", async () => {
    m.rpc = async () => ({ status: "Initialized" });
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 403 });
    expect(await sendContactMessage(values, { fetchImpl })).toEqual({ emailed: false, recorded: true });
  });

  it("never throws when everything fails", async () => {
    m.rpc = async () => ({ status: "fail", error: "db down" });
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError("offline"));
    expect(await sendContactMessage(values, { fetchImpl })).toEqual({ emailed: false, recorded: false });
  });
});
