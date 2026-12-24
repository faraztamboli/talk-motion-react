import React, { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Alert, Button, Form, Input } from "antd";
import { CheckCircleFilled, MailOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import AuthLayout from "./AuthLayout";
import { rpc, sessionToken } from "../../api/rpc";
import { forgotPasswordDetails } from "../../data/PageDetails";
import { MIN_PASSWORD } from "./SignupPage";
import { forgiveOnEdit, keepFocus } from "./formHelp";

const TIMEOUT_MS = 20000;

/** What a forgotPassword answer means for the person: sent, unknown account, or can't send. */
export function forgotOutcome(res) {
  if (res?.isValidUser) return "sent";
  if (res && !res.error) return "unknown";
  return "cantSend";
}

function BackToLogin() {
  const { t } = useTranslation();
  return <Link to="/login">{t("auth.forgot.back", "Back to log in")}</Link>;
}

/** Forgotten password: one field, then a clear "check your email" screen. */
export function ForgotPasswordPage() {
  const { t } = useTranslation();
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [sentTo, setSentTo] = useState(null);
  const [problem, setProblem] = useState(null);

  const onFinish = async ({ who }) => {
    setProblem(null);
    setLoading(true);
    let res = null;
    try {
      res = await rpc("SessionServer.forgotPassword", ["", who.trim()], { raw: true, timeoutMs: TIMEOUT_MS });
    } catch {
      res = null;
    }
    setLoading(false);
    const outcome = forgotOutcome(res);
    if (outcome === "sent") setSentTo(who.trim());
    else if (outcome === "unknown")
      form.setFields([
        { name: "who", errors: [t("auth.forgot.unknown", "We couldn't find an account with that email or username.")] },
      ]);
    else setProblem(true);
  };

  if (sentTo) {
    return (
      <AuthLayout
        pageTitle={forgotPasswordDetails.title}
        pageDescription={forgotPasswordDetails.description}
        title={t("auth.forgot.sentTitle", "Check your email")}
        footer={<BackToLogin />}
      >
        <div className="tm-auth__done">
          <MailOutlined className="tm-auth__done-icon" style={{ color: "var(--tm-action-secondary-fg)" }} aria-hidden="true" />
          <p className="tm-auth__lead">
            {t("auth.forgot.sentText", "We sent a link to reset your password. Open it on this device. It can take a few minutes, so check your spam folder too.")}
          </p>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      pageTitle={forgotPasswordDetails.title}
      pageDescription={forgotPasswordDetails.description}
      title={t("auth.forgot.title", "Forgot your password?")}
      lead={t("auth.forgot.lead", "No problem. We'll email you a link to make a new one.")}
      footer={<BackToLogin />}
    >
      {problem && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 20 }}
          message={t("auth.forgot.cantSendTitle", "We couldn't send the email right now.")}
          description={
            <>
              {t("auth.forgot.cantSendBefore", "Please try again later, or")}{" "}
              <Link to="/contact-us">{t("auth.forgot.contact", "contact us")}</Link>{" "}
              {t("auth.forgot.cantSendAfter", "and we'll help you get back in.")}
            </>
          }
        />
      )}
      <Form form={form} layout="vertical" size="large" requiredMark={false} onFinish={onFinish} onValuesChange={forgiveOnEdit(form)}>
        <Form.Item
          name="who"
          label={t("auth.forgot.who", "Your email or username")}
          rules={[{ required: true, whitespace: true, message: t("auth.forgot.whoNeeded", "Please type your email or username.") }]}
        >
          <Input autoComplete="email" autoCapitalize="none" spellCheck={false} autoFocus />
        </Form.Item>
        <Button type="primary" htmlType="submit" block loading={loading} className="tm-auth__submit" {...keepFocus}>
          {t("auth.forgot.submit", "Send me the link")}
        </Button>
      </Form>
    </AuthLayout>
  );
}

/**
 * What a resetPassword reply means for the page (R17-1). The server never says "success" while sessions
 * from before the reset could still be signed in; it says password_changed false (nothing changed, try
 * again) or true (changed, but signing out everywhere did not finish: a new link finishes it). A reply
 * without that field is the old meaning: the link expired or was used.
 */
export function resetOutcome(res) {
  if (res?.status === "success") return "done";
  if (res?.password_changed === false) return "notChanged";
  if (res?.password_changed === true) return "incomplete";
  return "expired";
}

/** The page the e-mailed link opens: type a new password once (the eye shows it), done. */
export function ResetPasswordPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const code = params.get("code");
  const [loading, setLoading] = useState(false);
  const [form] = Form.useForm();
  const [done, setDone] = useState(false);
  const [failed, setFailed] = useState(false);

  const onFinish = async ({ password }) => {
    setFailed(false);
    setLoading(true);
    let res = null;
    try {
      res = await rpc("SessionServer.resetPassword", [sessionToken() || "", code, password, password], {
        raw: true,
        timeoutMs: TIMEOUT_MS,
      });
    } catch {
      res = null;
    }
    setLoading(false);
    const outcome = resetOutcome(res);
    if (outcome === "done") setDone(true);
    else setFailed(outcome);
  };

  const askAgain = <Link to="/forgetpassword">{t("auth.reset.askAgain", "Ask for a new link")}</Link>;

  if (done) {
    return (
      <AuthLayout pageTitle={forgotPasswordDetails.title} title={t("auth.reset.doneTitle", "Your password is changed")}>
        <div className="tm-auth__done">
          <CheckCircleFilled className="tm-auth__done-icon" aria-hidden="true" />
          <p className="tm-auth__lead">{t("auth.reset.doneText", "You can log in with your new password now.")}</p>
          <Button type="primary" block className="tm-auth__submit" onClick={() => navigate("/login")}>
            {t("auth.reset.logIn", "Log in")}
          </Button>
        </div>
      </AuthLayout>
    );
  }

  if (!code) {
    return (
      <AuthLayout pageTitle={forgotPasswordDetails.title} title={t("auth.reset.noCodeTitle", "This link isn't complete")} footer={askAgain}>
        <p className="tm-auth__lead">
          {t("auth.reset.noCodeText", "Open the link from your email again. If it still doesn't work, ask for a new one.")}
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      pageTitle={forgotPasswordDetails.title}
      title={t("auth.reset.title", "Make a new password")}
      lead={t("auth.reset.lead", "Pick something you'll remember.")}
      footer={<BackToLogin />}
    >
      {failed === "notChanged" && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 20 }}
          message={t("auth.reset.notChanged", "Your password wasn't changed. Please try again.")}
        />
      )}
      {failed === "incomplete" && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 20 }}
          message={t("auth.reset.incomplete", "Your password was changed, but signing you out everywhere didn't finish.")}
          description={
            <Link to="/forgetpassword">{t("auth.reset.incompleteAsk", "Ask for a new link to finish it")}</Link>
          }
        />
      )}
      {failed === "expired" && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 20 }}
          message={t("auth.reset.failed", "This link has expired or was already used.")}
          description={askAgain}
        />
      )}
      <Form form={form} layout="vertical" size="large" requiredMark={false} onFinish={onFinish} onValuesChange={forgiveOnEdit(form)}>
        <Form.Item
          name="password"
          label={t("auth.reset.password", "New password")}
          extra={t("auth.signup.passwordWhy", "At least {{count}} characters. Tap the eye to see what you typed.", { count: MIN_PASSWORD })}
          rules={[
            { required: true, message: t("auth.reset.passwordNeeded", "Please type a new password.") },
            { min: MIN_PASSWORD, message: t("auth.signup.passwordShort", "Use at least {{count}} characters.", { count: MIN_PASSWORD }) },
          ]}
        >
          <Input.Password autoComplete="new-password" autoFocus />
        </Form.Item>
        <Button type="primary" htmlType="submit" block loading={loading} className="tm-auth__submit" {...keepFocus}>
          {t("auth.reset.submit", "Save my new password")}
        </Button>
      </Form>
    </AuthLayout>
  );
}
