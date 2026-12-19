/**
 * W-3 (reviewer, WP4/WP5 round, P2): signed in to classic TalkMotion but not to Conversation Mode,
 * opening a Conversation Mode page (Home's one tap, a link) sent people to the login page, which
 * saw the classic sign-in and sent them straight back: an empty page alternating between
 * /conversation and /login about eight times a second. Now the page stays on a screen that says
 * what to do, and the login page keeps its form for someone who came to sign in again.
 */
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { configureStore } from "@reduxjs/toolkit";
import PrivateRoute from "./PrivateRoute";
import LoginPage from "../features/account/LoginPage";

vi.mock("../hooks/useLogin", async (importOriginal) => ({
  ...(await importOriginal()),
  default: () => ({ onFinish: vi.fn(), loading: false, contextHolder: null }),
}));

/** Counts how often each path is shown, to see a loop. After 40 it stops the app with an error,
 * so a loop fails the test instead of filling memory. */
const visits = [];
function Visits() {
  const location = useLocation();
  if (visits.length >= 40) throw new Error(`navigation loop: ${visits.slice(0, 6).join(" -> ")} ...`);
  React.useEffect(() => {
    visits.push(location.pathname);
  }, [location]);
  return null;
}

function renderApp({ apiStatus, isLoggedIn, path = "/conversation", state }) {
  visits.length = 0;
  const store = configureStore({
    reducer: {
      apiAuth: () => ({ status: apiStatus }),
      login: () => ({ checked: true, isLoggedIn, ssoInProgress: false }),
      server: () => ({ phase: "connected", everConnected: true }),
    },
  });
  return render(
    <Provider store={store}>
      <MemoryRouter initialEntries={[state ? { pathname: path, state } : path]}>
        <Visits />
        <Routes>
          <Route path="/conversation" element={<PrivateRoute auth="api" />}>
            <Route path="/conversation" element={<p>Conversation Mode</p>} />
          </Route>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/dashboard" element={<p>Home</p>} />
        </Routes>
      </MemoryRouter>
    </Provider>
  );
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 300)));

describe("a Conversation Mode page without a Conversation Mode sign-in (W-3)", () => {
  it("signed in to classic: stays on one screen that says what to do, no loop", async () => {
    renderApp({ apiStatus: "unavailable", isLoggedIn: true });
    await settle();
    expect(visits).toEqual(["/conversation"]);
    expect(screen.getByText("Sign in again to use Conversation Mode")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign in again" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Go to Home" })).toBeInTheDocument();
  });

  it("Sign in again opens the login form, which stays although classic is signed in", async () => {
    renderApp({ apiStatus: "unavailable", isLoggedIn: true });
    await settle();
    act(() => screen.getByRole("button", { name: "Sign in again" }).click());
    await settle();
    expect(visits).toEqual(["/conversation", "/login"]);
    expect(screen.getByText("Type your password again to use Conversation Mode on this device.")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
  });

  it("the API cannot be reached: says so with Try again, and does not send people to log in", async () => {
    renderApp({ apiStatus: "failed", isLoggedIn: true });
    await settle();
    expect(visits).toEqual(["/conversation"]);
    expect(screen.getByText("We can't reach Conversation Mode right now")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("signed in neither way: goes to the login page once and stays there", async () => {
    renderApp({ apiStatus: "unavailable", isLoggedIn: false });
    await settle();
    expect(visits).toEqual(["/conversation", "/login"]);
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
  });

  it("signed in to Conversation Mode: the page opens", async () => {
    renderApp({ apiStatus: "authenticated", isLoggedIn: false });
    await settle();
    expect(screen.getByText("Conversation Mode")).toBeInTheDocument();
  });

  it("a plain visit to /login while signed in still goes on to Home", async () => {
    renderApp({ apiStatus: "authenticated", isLoggedIn: true, path: "/login" });
    await settle();
    expect(visits).toEqual(["/login", "/dashboard"]);
  });
});

/** Every element a keyboard user can Tab to, in the order the browser would use (no tabindex here). */
const tabStops = (root) =>
  [...root.querySelectorAll("a[href], button, input, select, textarea, [tabindex]")].filter(
    (el) => el.getAttribute("tabindex") !== "-1" && !el.disabled
  );

describe("each action on these screens is one control (REVIEW-R3 W-3b)", () => {
  const screens = [
    ["Sign in again", { apiStatus: "unavailable", isLoggedIn: true }, ["Sign in again", "Go to Home"]],
    ["Can't reach", { apiStatus: "failed", isLoggedIn: true }, ["Try again", "Go to Home"]],
    ["Refused", { apiStatus: "unavailable", isLoggedIn: true, state: { apiRefused: true } }, ["Go to Home", "Use a different account"]],
  ];
  for (const [label, setup, actions] of screens) {
    it(`${label}: no button inside a link, one Tab stop per action`, async () => {
      const { container } = renderApp(setup);
      await settle();
      expect(container.querySelectorAll("a button, button a, a a, button button")).toHaveLength(0);
      const stops = tabStops(container).map((el) => el.textContent.trim());
      expect(stops).toEqual(actions);
    });
  }

  it("Go to Home still goes Home", async () => {
    renderApp({ apiStatus: "unavailable", isLoggedIn: true });
    await settle();
    act(() => screen.getByRole("button", { name: "Go to Home" }).click());
    await settle();
    expect(screen.getByText("Home")).toBeInTheDocument();
  });
});

describe("Conversation Mode refused the password typed again (REVIEW-R3 W-3a)", () => {
  it("says so, and does not ask for the password again", async () => {
    renderApp({ apiStatus: "unavailable", isLoggedIn: true, state: { apiRefused: true } });
    await settle();
    expect(visits).toEqual(["/conversation"]);
    expect(screen.getByText("Conversation Mode did not accept this sign-in")).toBeInTheDocument();
    expect(screen.queryByText("Sign in again to use Conversation Mode")).toBeNull();
    expect(screen.queryByRole("button", { name: "Sign in again" })).toBeNull();
  });

  it("Use a different account opens the login form, which stays", async () => {
    renderApp({ apiStatus: "unavailable", isLoggedIn: true, state: { apiRefused: true } });
    await settle();
    act(() => screen.getByRole("button", { name: "Use a different account" }).click());
    await settle();
    expect(visits).toEqual(["/conversation", "/login"]);
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
  });

  it("a later visit without that answer asks to sign in again as before", async () => {
    renderApp({ apiStatus: "unavailable", isLoggedIn: true });
    await settle();
    expect(screen.getByText("Sign in again to use Conversation Mode")).toBeInTheDocument();
  });
});
