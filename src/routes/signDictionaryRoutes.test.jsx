/**
 * Which pages of the sign dictionary the flag closes (REVIEW-R94, D2): all but the person's own
 * recordings, where they can say no and take back what they offered.
 */
import React from "react";
import { expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { flagsState, makeStore, renderWithProviders } from "../test/renderWithProviders";
import AppRoutes from "./AppRoutes";

vi.mock("../features/account/LoginPage", () => ({ default: () => <p>Log in</p> }));
vi.mock("../features/signDictionary/MyRecordingsPage", () => ({ default: () => <p>My own recordings</p> }));
vi.mock("../features/signDictionary/DictionaryPage", () => ({ default: () => <p>The dictionary</p> }));

const at = (route, { on, signedIn = true }) => {
  const store = makeStore({ flags: flagsState({ sign_dictionary: on }) });
  const { apiAuth } = store.getState();
  renderWithProviders(<AppRoutes />, {
    route,
    store: makeStore({ ...store.getState(), apiAuth: { ...apiAuth, status: signedIn ? "authenticated" : "anonymous" } }),
  });
};

it.each([
  ["/learn/dictionary/mine", { on: false }, "My own recordings"],
  ["/learn/dictionary/mine", { on: true }, "My own recordings"],
  ["/learn/dictionary/mine", { on: false, signedIn: false }, "Log in"],
  ["/learn/dictionary", { on: true }, "The dictionary"],
])("%s %j: %s", async (route, who, text) => {
  at(route, who);
  expect(await screen.findByText(text)).toBeInTheDocument();
});

it("the dictionary itself is not there without the flag", async () => {
  at("/learn/dictionary", { on: false });
  expect(await screen.findByText("404")).toBeInTheDocument();
  expect(screen.queryByText("The dictionary")).toBeNull();
});
