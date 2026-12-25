import React from "react";
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { flagsState, renderWithProviders } from "../../test/renderWithProviders";
import MobileTabBar, { activeDestinationTab, activePhoneTab, destinationTabs, hidesTabBar, phoneTabs } from "./MobileTabBar";

const waiting = vi.hoisted(() => ({ list: [] }));
vi.mock("../../features/teach/useWaitingRequests", () => ({ default: () => waiting.list }));
vi.mock("../../features/signBoard/useSignBoardRole", () => ({ default: () => null }));
vi.mock("../ui/LanguageSelector", () => ({ default: () => <select aria-label="Language" /> }));

const keys = (flags) => phoneTabs(flags).map((t) => t.key);

describe("phone tabs", () => {
  it("are Home, Talk, Videos and Classes with Conversation Mode, and Translate without it", () => {
    expect(keys({ conversation_v2: true })).toEqual(["home", "talk", "videos", "classes"]);
    expect(keys({})).toEqual(["home", "translate", "videos", "classes"]);
  });

  it("light the tab the page belongs to, and More for everything else", () => {
    const tabs = phoneTabs({ conversation_v2: true });
    expect(activePhoneTab(tabs, "/")).toBe("home");
    expect(activePhoneTab(tabs, "/dashboard")).toBe("home");
    expect(activePhoneTab(tabs, "/conversation/history")).toBe("talk");
    expect(activePhoneTab(tabs, "/video-subtitles/designer")).toBe("videos");
    expect(activePhoneTab(tabs, "/classroom/18")).toBe("classes");
    expect(activePhoneTab(tabs, "/classrooms/find")).toBe("classes");
    expect(activePhoneTab(tabs, "/courses/47")).toBe("classes");
    expect(activePhoneTab(tabs, "/explain")).toBe("more");
    expect(activePhoneTab(tabs, "/converter")).toBe("more");
    expect(activePhoneTab(tabs, "/profile")).toBe("more");
  });

  it("keep the tab a video was opened from", () => {
    const tabs = phoneTabs({});
    expect(activePhoneTab(tabs, "/video-subtitles/library/400")).toBe("videos");
    expect(activePhoneTab(tabs, "/video-subtitles/library/400", "/courses")).toBe("classes");
    // navFrom only counts on pages reached from several places
    expect(activePhoneTab(tabs, "/video-subtitles/mylibrary", "/courses")).toBe("videos");
  });

  it("step aside in a live conversation only", () => {
    expect(hidesTabBar("/conversation/abc123")).toBe(true);
    expect(hidesTabBar("/conversation")).toBe(false);
    expect(hidesTabBar("/conversation/history")).toBe(false);
    expect(hidesTabBar("/conversation/speaking")).toBe(false);
    expect(hidesTabBar("/classrooms")).toBe(false);
  });
});

function renderBar(route = "/", flags = { conversation_v2: true }) {
  return renderWithProviders(
    <>
      <input aria-label="Type here" />
      <button type="button">Press me</button>
      <MobileTabBar />
    </>,
    { route, preloadedState: { flags: flagsState(flags) } }
  );
}

describe("MobileTabBar", () => {
  it("shows five labelled tabs and marks where you are", () => {
    renderBar("/classroom/18");
    const nav = screen.getByRole("navigation", { name: "Main" });
    for (const name of ["Home", "Talk", "Videos", "Classes", "More"]) {
      expect(nav).toHaveTextContent(name);
    }
    expect(screen.getByRole("link", { name: /Classes/ })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: /Home/ })).not.toHaveAttribute("aria-current");
    expect(document.body).toHaveClass("tm-has-tabbar");
  });

  it("says how many people are waiting to join", () => {
    waiting.list = [{ id: 1 }, { id: 2 }];
    renderBar("/");
    expect(screen.getByRole("link", { name: /Classes\s*, 2 waiting/ })).toBeInTheDocument();
    waiting.list = [];
  });

  it("opens More with every other place, your account and Contact us", async () => {
    renderBar("/");
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    const sheet = await screen.findByRole("dialog");
    for (const name of ["Understand a letter", "Translate", "Make a video", "Join a classroom", "My account", "Contact us"]) {
      expect(sheet).toHaveTextContent(name);
    }
    expect(screen.getByRole("button", { name: "More" })).toHaveAttribute("aria-expanded", "true");
  });

  it("gets out of the way while you type, and comes back after", async () => {
    renderBar("/");
    const nav = screen.getByRole("navigation", { hidden: true });
    act(() => screen.getByLabelText("Type here").focus());
    expect(nav).toHaveClass("tm-tabbar--hidden");
    expect(document.body).not.toHaveClass("tm-has-tabbar");
    act(() => screen.getByLabelText("Type here").blur());
    await act(() => new Promise((r) => setTimeout(r, 80)));
    expect(nav).not.toHaveClass("tm-tabbar--hidden");
  });

  it("does not come back under the finger: it waits until a press that left the text box is over", async () => {
    renderBar("/");
    const nav = screen.getByRole("navigation", { hidden: true });
    const box = screen.getByLabelText("Type here");
    const button = screen.getByRole("button", { name: "Press me" });
    act(() => box.focus());
    expect(nav).toHaveClass("tm-tabbar--hidden");
    // the finger goes down on the button: the focus moves, the bar stays away
    fireEvent.pointerDown(button);
    act(() => button.focus());
    await act(() => new Promise((r) => setTimeout(r, 120)));
    expect(nav).toHaveClass("tm-tabbar--hidden");
    // the finger lifts: the press is over, the bar is back
    fireEvent.pointerUp(button);
    expect(nav).toHaveClass("tm-tabbar--hidden");
    await act(() => new Promise((r) => setTimeout(r, 120)));
    expect(nav).not.toHaveClass("tm-tabbar--hidden");
    expect(document.body).toHaveClass("tm-has-tabbar");
  });

  it("a press that ends back in a text box keeps the bar away; a press that is cancelled lets it back", async () => {
    renderBar("/");
    const nav = screen.getByRole("navigation", { hidden: true });
    const box = screen.getByLabelText("Type here");
    const button = screen.getByRole("button", { name: "Press me" });
    act(() => box.focus());
    fireEvent.pointerDown(button);
    act(() => button.focus());
    act(() => box.focus());
    fireEvent.pointerUp(button);
    await act(() => new Promise((r) => setTimeout(r, 120)));
    expect(nav).toHaveClass("tm-tabbar--hidden");
    fireEvent.pointerDown(button);
    act(() => button.focus());
    fireEvent.pointerCancel(button);
    await act(() => new Promise((r) => setTimeout(r, 120)));
    expect(nav).not.toHaveClass("tm-tabbar--hidden");
  });

  it("with the keyboard alone it comes back as before", async () => {
    renderBar("/");
    const nav = screen.getByRole("navigation", { hidden: true });
    act(() => screen.getByLabelText("Type here").focus());
    act(() => screen.getByRole("button", { name: "Press me" }).focus());
    await act(() => new Promise((r) => setTimeout(r, 120)));
    expect(nav).not.toHaveClass("tm-tabbar--hidden");
  });

  it("is not shown in a live conversation", () => {
    renderBar("/conversation/abc123");
    expect(screen.getByRole("navigation", { hidden: true })).toHaveClass("tm-tabbar--hidden");
  });
});

describe("MobileTabBar with the five destinations", () => {
  it("has a tab per destination and lights the one the page belongs to", () => {
    expect(destinationTabs().map((t) => [t.key, t.to])).toEqual([
      ["home", "/dashboard"],
      ["communicate", "/communicate"],
      ["learn", "/learning"],
      ["community", "/community"],
      ["me", "/me"],
    ]);
    expect(activeDestinationTab("/conversation/history")).toBe("communicate");
    expect(activeDestinationTab("/classroom/18")).toBe("learn");
    expect(activeDestinationTab("/video-subtitles/library/400")).toBe("community");
    expect(activeDestinationTab("/video-subtitles/library/400", "/courses")).toBe("learn");
    expect(activeDestinationTab("/video-subtitles/mylibrary", "/courses")).toBe("community");
    expect(activeDestinationTab("/profile")).toBe("me");
  });

  it("shows Me instead of More, with no sheet, and the waiting count on Learn", () => {
    waiting.list = [{ id: 1 }];
    renderBar("/classroom/18", { conversation_v2: true, destinations: true });
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(within(nav).getAllByRole("link").map((a) => a.querySelector(".tm-tabbar__label").textContent)).toEqual([
      "Home",
      "Talk",
      "Learn",
      "Videos",
      "Me",
    ]);
    expect(screen.queryByRole("button", { name: "More" })).toBeNull();
    expect(screen.getByRole("link", { name: /Learn\s*, 1 waiting/ })).toHaveAttribute("aria-current", "page");
    waiting.list = [];
  });
});
