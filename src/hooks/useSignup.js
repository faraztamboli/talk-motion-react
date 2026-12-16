import React, { useState } from "react";
import { useNavigate } from "react-router-dom";

import JS2Py from "../remotepyjs";
import { rpc } from "../api/rpc";
import useLocalStorage from "./useLocalStorage";
import useLogin from "./useLogin";
import { useNotices } from "../components/accessibility/notices";

const TIMEOUT_MS = 20000;

/**
 * Whether a username or e-mail already has an account. The server matches either, so one
 * call checks both. Null when the server can't say (offline), so the form doesn't block.
 */
export async function nameIsTaken(value) {
  if (!value) return false;
  try {
    const res = await rpc("SessionServer.checkIfUsernameExists", [value], { raw: true, timeoutMs: 8000 });
    return Boolean(res?.userAlreadyExists);
  } catch {
    return null;
  }
}

/** The server's reason, turned into which field to mark and what to say. */
export function signupProblem(error) {
  const text = String(error || "");
  if (/email already/i.test(text)) {
    return { field: "email", text: "This email already has an account. Log in instead, or use another email." };
  }
  if (/already exists/i.test(text)) {
    return { field: "username", text: "Someone already has this username. Try adding a number or your last name." };
  }
  return { field: null, text: "We couldn't create your account just now. Please try again in a minute." };
}

/**
 * Sign-up: create the account, then sign the person straight in and take them Home, so they
 * never type the same details twice. `form` is the antd form, for marking the field at fault.
 */
function useSignup(form) {
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState(null);
  const [token] = useLocalStorage("token");
  const navigate = useNavigate();
  const [messageApi, contextHolder] = useNotices();
  const { onFinish: logIn, contextHolder: loginHolder } = useLogin();

  const markField = ({ field, text }) => {
    if (field && form) form.setFields([{ name: field, errors: [text] }]);
    else setProblem(text);
  };

  const onFinish = async (values) => {
    setProblem(null);
    setLoading(true);
    const username = values.username.trim();
    const email = values.email.trim();
    let res;
    try {
      res = await rpc("SessionServer.registerLoginShort", ["", username, values.password, email], {
        raw: true,
        timeoutMs: TIMEOUT_MS,
      });
    } catch {
      res = null;
    }
    if (!res?.isUserRegistered) {
      setLoading(false);
      markField(signupProblem(res?.error));
      return;
    }

    // Unchanged from the old sign-up: ask for the free starter product with the stored token.
    try {
      JS2Py.PythonFunctions.TalkMotionServer.getProductForFree(token, 96, () => {});
    } catch {
      // Not needed to continue.
    }

    messageApi.open({ type: "success", content: "Your account is ready. Signing you in..." });
    logIn(
      { username, password: values.password, remember: true },
      {
        welcome: "Welcome to TalkMotion!",
        // The account exists, so the login page with the username filled in is the way on.
        onFailed: () =>
          navigate("/login", { replace: true, state: { username, notice: "created" } }),
      }
    );
  };

  return {
    onFinish,
    loading,
    problem,
    contextHolder: React.createElement(React.Fragment, null, contextHolder, loginHolder),
  };
}

export default useSignup;
