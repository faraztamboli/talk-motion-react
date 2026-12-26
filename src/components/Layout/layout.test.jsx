/**
 * The page inside the layout is never taken down and built again when the window crosses the
 * line between the phone layout and the wide one (REVIEW-R66, R66-W1).
 *
 * Before, the layout gave antd a theme on phones and none otherwise. antd adds a wrapper around
 * the page only when it has a theme, so crossing the line changed what the page sits in, and
 * React built the page again: chosen document pages, an explanation, a reply being typed and the
 * conversation's connection were lost by turning a small tablet, narrowing a window or zooming in.
 */
import React, { useEffect, useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import { renderWithProviders } from "../../test/renderWithProviders";
import AppLayout, { PHONE_THEME, WIDE_THEME } from "./Layout";

vi.mock("./Header", () => ({ default: ({ phone }) => <header>{phone ? "phone header" : "wide header"}</header> }));
vi.mock("./Sidebar", () => ({ default: () => <nav aria-label="Sidebar" /> }));
vi.mock("./Footer", () => ({ default: () => <footer>footer</footer> }));
vi.mock("./MobileTabBar", () => ({ default: () => <nav aria-label="Tabs" /> }));
vi.mock("../accessibility/SkipLink", () => ({ default: () => null }));
vi.mock("../../features/launcher/Launcher", () => ({ default: () => null }));

const seen = { mounts: 0, unmounts: 0 };

function Page() {
  const [words, setWords] = useState("");
  useEffect(() => {
    seen.mounts += 1;
    return () => {
      seen.unmounts += 1;
    };
  }, []);
  return <input aria-label="Reply" value={words} onChange={(e) => setWords(e.target.value)} />;
}

function Window() {
  const [phone, setPhone] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setPhone((now) => !now)}>
        cross the line
      </button>
      <AppLayout phone={phone} collapsed={false} collapsedWidth={80} sideBarWidth={240} onCollapsed={() => {}}>
        <Page />
      </AppLayout>
    </>
  );
}

beforeEach(() => {
  seen.mounts = 0;
  seen.unmounts = 0;
});

describe("the layout around a page", () => {
  it("keeps the page, and what was typed in it, when the window crosses between wide and phone", () => {
    renderWithProviders(<Window />, { route: "/dashboard" });
    expect(screen.getByText("wide header")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Reply"), { target: { value: "Where is platform four?" } });
    const box = screen.getByLabelText("Reply");

    // wide -> phone (a small tablet turned upright, a window narrowed, zooming in)
    act(() => screen.getByRole("button", { name: "cross the line" }).click());
    expect(screen.getByText("phone header")).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "Tabs" })).toBeTruthy();
    expect(screen.getByLabelText("Reply")).toBe(box);
    expect(box.value).toBe("Where is platform four?");

    // phone -> wide
    act(() => screen.getByRole("button", { name: "cross the line" }).click());
    expect(screen.getByText("wide header")).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "Sidebar" })).toBeTruthy();
    expect(screen.getByLabelText("Reply")).toBe(box);
    expect(box.value).toBe("Where is platform four?");

    expect(seen).toEqual({ mounts: 1, unmounts: 0 });
  });

  it("gives antd a theme on both sides of the line: one for phones, an empty one otherwise", () => {
    // An empty theme changes nothing that is drawn (antd takes everything from the app's own
    // theme around it); what matters is that it is a theme, on both sides.
    expect(WIDE_THEME).toEqual({});
    expect(PHONE_THEME.components.Switch).toBeTruthy();
  });
});
