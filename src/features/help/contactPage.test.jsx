import React from "react";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/renderWithProviders";

const m = vi.hoisted(() => ({ send: null }));

vi.mock("./sendContactMessage", async () => {
  const real = await vi.importActual("./sendContactMessage");
  return { ...real, sendContactMessage: (...args) => m.send(...args) };
});
vi.mock("../../components/MetaDecorator", () => ({ default: () => null }));

import ContactUs from "../../pages/ContactUs";

function fill() {
  fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Ana" } });
  fireEvent.change(screen.getByLabelText("Your e-mail"), { target: { value: "ana@example.org" } });
  fireEvent.change(screen.getByLabelText("What happened?"), { target: { value: "The reset e-mail never came." } });
}

describe("Get help page", () => {
  beforeEach(() => {
    m.send = vi.fn().mockResolvedValue({ emailed: true, recorded: true });
  });

  it("shows the support address and starts on the topic the link chose", () => {
    renderWithProviders(<ContactUs />, { route: "/contact-us?topic=login&from=/forgetpassword" });
    expect(screen.getByRole("heading", { name: "Get help" })).toBeTruthy();
    expect(screen.getByText("info@talk-motion.com")).toBeTruthy();
    expect(screen.getByText("I can't log in")).toBeTruthy();
  });

  it("says it was sent only after the e-mail went out, and passes the page it came from", async () => {
    renderWithProviders(<ContactUs />, { route: "/contact-us?topic=login&from=/forgetpassword" });
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    await waitFor(() => expect(screen.getByText(/^Sent\. We'll write back to/)).toBeTruthy());
    const [values, opts] = m.send.mock.calls[0];
    expect(values).toMatchObject({ name: "Ana", email: "ana@example.org", topic: "login" });
    expect(opts).toEqual({ page: "/forgetpassword" });
  });

  it("gives the e-mail address when sending fails", async () => {
    m.send = vi.fn().mockResolvedValue({ emailed: false, recorded: true });
    renderWithProviders(<ContactUs />, { route: "/contact-us?topic=broken" });
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    await waitFor(() => expect(screen.getByText("We couldn't send your message.")).toBeTruthy());
    expect(screen.getByText(/^Please e-mail us at .+ instead\.$/)).toBeTruthy(); // {{address}} is filled in by i18next in the app
  });

  it("asks for a topic when the link did not choose one", async () => {
    renderWithProviders(<ContactUs />, { route: "/contact-us" });
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Send message" }));
    await waitFor(() => expect(screen.getByText("Please choose one.")).toBeTruthy());
    expect(m.send).not.toHaveBeenCalled();
  });
});
