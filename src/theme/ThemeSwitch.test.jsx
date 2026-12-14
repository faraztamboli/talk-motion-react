import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import ThemeProvider, { THEME_KEY } from "./ThemeProvider";
import ThemeSwitch from "./ThemeSwitch";

function renderSwitch(flags) {
  const store = configureStore({ reducer: { flags: () => ({ values: flags }) } });
  return render(
    <Provider store={store}>
      <ThemeProvider direction="ltr">
        <ThemeSwitch />
      </ThemeProvider>
    </Provider>
  );
}

describe("screen colours switch", () => {
  const original = window.matchMedia;
  beforeEach(() => {
    window.matchMedia = vi.fn((query) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  });
  afterEach(() => {
    window.matchMedia = original;
    localStorage.clear();
    delete document.documentElement.dataset.theme;
  });

  it("is not offered while the theme_choice flag is off", () => {
    renderSwitch({ theme_choice: false });
    expect(screen.queryByRole("group", { name: "Screen colours" })).toBeNull();
  });

  it("offers four labelled choices and applies one at once", () => {
    renderSwitch({ theme_choice: true });
    const group = screen.getByRole("group", { name: "Screen colours" });
    expect(group).toBeInTheDocument();
    for (const name of ["Same as my device", "Light", "Dark", "High contrast"]) {
      expect(screen.getByRole("radio", { name })).toBeInTheDocument();
    }
    expect(screen.getByRole("radio", { name: "Same as my device" })).toBeChecked();

    fireEvent.click(screen.getByRole("radio", { name: "Dark" }));
    expect(screen.getByRole("radio", { name: "Dark" })).toBeChecked();
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem(THEME_KEY)).toBe("dark");
  });
});
