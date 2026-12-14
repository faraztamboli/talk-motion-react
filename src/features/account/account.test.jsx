import React from "react";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/renderWithProviders";

const m = vi.hoisted(() => ({ rpc: null, logIn: null }));

vi.mock("../../api/rpc", () => ({
  rpc: (...args) => m.rpc(...args),
  sessionToken: () => "sid-1",
}));
vi.mock("../../remotepyjs", () => ({
  default: { PythonFunctions: { TalkMotionServer: { getProductForFree: vi.fn() } } },
}));
vi.mock("../../hooks/useLogin", () => ({
  default: () => ({ onFinish: m.logIn, loading: false, contextHolder: null }),
  safeReturnPath: () => null,
}));
vi.mock("../../components/ui/LanguageSelector", () => ({ default: () => <div>language picker</div> }));
vi.mock("../../components/ui/AIPreferences", () => ({ default: () => <div>ai preferences</div> }));

import SignupPage from "./SignupPage";
import LoginPage from "./LoginPage";
import { ForgotPasswordPage, ResetPasswordPage, forgotOutcome } from "./PasswordPages";
import AccountPage, { emailChangeProblem, initials, profileUpdateArgs } from "./AccountPage";
import { pictureUrl } from "./picture";
import { signupProblem } from "../../hooks/useSignup";

const PROFILE = {
  username: "dana",
  fullname: "Dana Lee",
  first: "Dana",
  middle: "Q",
  last: "Lee",
  email: "dana@example.com",
  street: "1 Main St",
  city: "Austin",
  country: "US",
  zip: "78701",
  line2: null,
  sm_img: "https://video.talk-motion.com/profile/dana/dana_sm.png",
  lg_img: "https://video.talk-motion.com/profile/dana/dana_lg.png",
};

/** A stand-in server: answers by function name. */
function server(answers) {
  m.rpc = vi.fn(async (name, args) => {
    const answer = answers[name];
    if (answer instanceof Error) throw answer;
    return typeof answer === "function" ? answer(...args) : answer;
  });
}

const type = (label, value) => {
  const input = screen.getByLabelText(label);
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
};

beforeEach(() => {
  m.logIn = vi.fn();
  server({});
});

describe("helpers", () => {
  it("turns the server's sign-up reasons into the field to fix", () => {
    expect(signupProblem("User already exists").field).toBe("username");
    expect(signupProblem("Email already registered").field).toBe("email");
    expect(signupProblem(undefined).field).toBe(null);
  });

  it("reads a forgotten-password answer", () => {
    expect(forgotOutcome({ isValidUser: true })).toBe("sent");
    expect(forgotOutcome({ isValidUser: false, email: "x" })).toBe("unknown");
    expect(forgotOutcome({ isValidUser: false, error: "Email not configured." })).toBe("cantSend");
    expect(forgotOutcome(null)).toBe("cantSend");
  });

  it("keeps the photo, middle name, address and e-mail when saving a new name", () => {
    const args = profileUpdateArgs("sid", PROFILE, { first: " Dee ", last: "Lee", email: "dee@example.com" });
    expect(args).toEqual([
      "sid", "Dee", "Q", "Lee", "dana@example.com", "1 Main St", "Austin", "US", "78701", null,
      PROFILE.sm_img, PROFILE.lg_img,
    ]);
  });

  it("reads changeEmail's answers", () => {
    const t = (_key, text) => text;
    expect(emailChangeProblem("changed", t)).toBe(null);
    expect(emailChangeProblem("unchanged", t)).toBe(null);
    expect(emailChangeProblem("wrong_password", t).name).toBe("currentPassword");
    expect(emailChangeProblem("too_many_attempts", t).text).toMatch(/15 minutes/);
    expect(emailChangeProblem("taken", t).name).toBe("email");
    expect(emailChangeProblem("invalid", t).name).toBe("email");
    expect(() => emailChangeProblem(undefined, t)).toThrow();
  });

  it("treats stored 'null' text as no photo, and makes initials", () => {
    expect(pictureUrl("null")).toBe(null);
    expect(pictureUrl("None")).toBe(null);
    expect(pictureUrl(PROFILE.sm_img)).toBe(PROFILE.sm_img);
    expect(initials(PROFILE)).toBe("DL");
    expect(initials({ username: "sam" })).toBe("S");
  });
});

describe("Sign up", () => {
  it("asks for three things only, with no confirm-password box", () => {
    renderWithProviders(<SignupPage />, { route: "/signup" });
    expect(screen.getByRole("heading", { name: "Create your account" })).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.getByLabelText("Pick a username")).toBeInTheDocument();
    expect(screen.getByLabelText("Make a password")).toBeInTheDocument();
    expect(screen.queryByText(/confirm/i)).not.toBeInTheDocument();
    expect(screen.queryByText("Hello Again!")).not.toBeInTheDocument();
  });

  it("says a username is taken as soon as the person leaves the box", async () => {
    server({ "SessionServer.checkIfUsernameExists": (name) => ({ userAlreadyExists: name === "taken" }) });
    renderWithProviders(<SignupPage />, { route: "/signup" });
    type("Pick a username", "taken");
    expect(await screen.findByText(/already has this username/)).toBeInTheDocument();
  });

  it("clears a field's error as soon as the person starts fixing it", async () => {
    server({ "SessionServer.checkIfUsernameExists": (name) => ({ userAlreadyExists: name === "taken" }) });
    renderWithProviders(<SignupPage />, { route: "/signup" });
    type("Pick a username", "taken");
    expect(await screen.findByText(/already has this username/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Pick a username"), { target: { value: "taken2" } });
    await waitFor(() => expect(screen.queryByText(/already has this username/)).not.toBeInTheDocument());
  });

  it("creates the account and signs the person straight in", async () => {
    server({
      "SessionServer.checkIfUsernameExists": { userAlreadyExists: false },
      "SessionServer.registerLoginShort": { isUserRegistered: true },
    });
    renderWithProviders(<SignupPage />, { route: "/signup" });
    type("Email", "new@example.com");
    type("Pick a username", "newbie");
    type("Make a password", "longenough");
    fireEvent.click(screen.getByRole("button", { name: "Create my account" }));
    await waitFor(() => expect(m.logIn).toHaveBeenCalled());
    expect(m.rpc).toHaveBeenCalledWith(
      "SessionServer.registerLoginShort",
      ["", "newbie", "longenough", "new@example.com"],
      expect.anything()
    );
    const [values, opts] = m.logIn.mock.calls[0];
    expect(values).toEqual({ username: "newbie", password: "longenough", remember: true });
    expect(opts.welcome).toMatch(/Welcome/);
  });

  it("does not claim success when the server refuses", async () => {
    server({
      "SessionServer.checkIfUsernameExists": { userAlreadyExists: false },
      "SessionServer.registerLoginShort": { isUserRegistered: false, error: "Email already registered" },
    });
    renderWithProviders(<SignupPage />, { route: "/signup" });
    type("Email", "old@example.com");
    type("Pick a username", "someone");
    type("Make a password", "longenough");
    fireEvent.click(screen.getByRole("button", { name: "Create my account" }));
    expect(await screen.findByText(/This email already has an account/)).toBeInTheDocument();
    expect(m.logIn).not.toHaveBeenCalled();
  });
});

describe("Log in", () => {
  it("has the forgot link by the password and a way to sign up", () => {
    renderWithProviders(<LoginPage />, { route: "/login" });
    expect(screen.getByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Forgot password?" })).toHaveAttribute("href", "/forgetpassword");
    expect(screen.getByRole("button", { name: "Create a free account" })).toBeInTheDocument();
  });

  it("trims the username before logging in", async () => {
    renderWithProviders(<LoginPage />, { route: "/login" });
    type("Username", "  dana ");
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "pw" } });
    fireEvent.click(screen.getByRole("button", { name: "Log in" }));
    await waitFor(() => expect(m.logIn).toHaveBeenCalled());
    expect(m.logIn.mock.calls[0][0]).toMatchObject({ username: "dana", password: "pw", remember: true });
  });
});

describe("Forgotten password", () => {
  it("shows 'check your email' once the link is sent", async () => {
    server({ "SessionServer.forgotPassword": { isValidUser: true } });
    renderWithProviders(<ForgotPasswordPage />, { route: "/forgetpassword" });
    type("Your email or username", "dana");
    fireEvent.click(screen.getByRole("button", { name: "Send me the link" }));
    expect(await screen.findByRole("heading", { name: "Check your email" })).toBeInTheDocument();
  });

  it("says plainly when email can't be sent, with a way to get help", async () => {
    server({ "SessionServer.forgotPassword": { isValidUser: false, error: "Email not configured." } });
    renderWithProviders(<ForgotPasswordPage />, { route: "/forgetpassword" });
    type("Your email or username", "dana");
    fireEvent.click(screen.getByRole("button", { name: "Send me the link" }));
    expect(await screen.findByText("We couldn't send the email right now.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "contact us" })).toHaveAttribute("href", "/contact-us");
  });

  it("explains a reset link with no code", () => {
    renderWithProviders(<ResetPasswordPage />, { route: "/resetpassword" });
    expect(screen.getByRole("heading", { name: "This link isn't complete" })).toBeInTheDocument();
  });
});

describe("My account", () => {
  it("shows who you are, without a fake 'pro' badge", async () => {
    server({ getUserProfileNew: PROFILE });
    renderWithProviders(<AccountPage />, { route: "/profile" });
    expect(await screen.findByText("Dana Lee")).toBeInTheDocument();
    expect(screen.getByText("dana")).toBeInTheDocument();
    expect(screen.queryByText("pro")).not.toBeInTheDocument();
    expect(screen.getByText("Change photo")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Log out$/ })).toBeInTheDocument();
  });

  it("saves a new name without touching the photo or address", async () => {
    server({ getUserProfileNew: PROFILE, "SessionServer.updateUserProfile": { status: "ok" } });
    renderWithProviders(<AccountPage />, { route: "/profile" });
    await screen.findByText("Dana Lee");
    const save = screen.getByRole("button", { name: "Save changes" });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Dee" } });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    await waitFor(() =>
      expect(m.rpc).toHaveBeenCalledWith("SessionServer.updateUserProfile", expect.any(Array), expect.anything())
    );
    const args = m.rpc.mock.calls.find(([name]) => name === "SessionServer.updateUserProfile")[1];
    expect(args[1]).toBe("Dee");
    expect(args.slice(5, 9)).toEqual(["1 Main St", "Austin", "US", "78701"]);
    expect(args.slice(10)).toEqual([PROFILE.sm_img, PROFILE.lg_img]);
  });

  it("asks for the password only when the e-mail changes, and changes it with changeEmail", async () => {
    server({ getUserProfileNew: PROFILE, changeEmail: { status: "changed" } });
    renderWithProviders(<AccountPage />, { route: "/profile" });
    await screen.findByText("Dana Lee");
    expect(screen.queryByLabelText("Your password")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "dee@example.com" } });
    const password = await screen.findByLabelText("Your password");
    fireEvent.change(password, { target: { value: "secret pw" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(m.rpc).toHaveBeenCalledWith("changeEmail", ["sid-1", "secret pw", "dee@example.com"], expect.anything())
    );
    // the name did not change, so the profile write (which can't change the e-mail) is skipped
    expect(m.rpc.mock.calls.some(([name]) => name === "SessionServer.updateUserProfile")).toBe(false);
  });

  it("will not send an e-mail change without the password", async () => {
    server({ getUserProfileNew: PROFILE, changeEmail: { status: "changed" } });
    renderWithProviders(<AccountPage />, { route: "/profile" });
    await screen.findByText("Dana Lee");
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "dee@example.com" } });
    await screen.findByLabelText("Your password");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Please type your password.")).toBeInTheDocument();
    expect(m.rpc.mock.calls.some(([name]) => name === "changeEmail")).toBe(false);
  });

  it("says when the password is wrong, without claiming it saved", async () => {
    server({ getUserProfileNew: PROFILE, changeEmail: { status: "wrong_password" } });
    renderWithProviders(<AccountPage />, { route: "/profile" });
    await screen.findByText("Dana Lee");
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "dee@example.com" } });
    fireEvent.change(await screen.findByLabelText("Your password"), { target: { value: "nope" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("That password isn't right.")).toBeInTheDocument();
    expect(screen.queryByText("Saved.")).not.toBeInTheDocument();
  });

  it("offers to try again when the account can't load", async () => {
    server({ getUserProfileNew: new Error("timeout") });
    renderWithProviders(<AccountPage />, { route: "/profile" });
    expect(await screen.findByText("We couldn't load your account.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
