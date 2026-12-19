import React from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useSelector } from "react-redux";
import { Alert, Button, Checkbox, Form, Input } from "antd";
import { useTranslation } from "react-i18next";
import AuthLayout from "./AuthLayout";
import useLogin, { safeReturnPath } from "../../hooks/useLogin";
import { loginDetails } from "../../data/PageDetails";
import { forgiveOnEdit, keepFocus } from "./formHelp";

/** Log in: two fields, "Forgot password?" right where it's needed, and a clear way to sign up. */
export default function LoginPage() {
  const { t } = useTranslation();
  const [form] = Form.useForm();
  const { onFinish, loading, contextHolder } = useLogin();
  const location = useLocation();
  const navigate = useNavigate();
  const { isLoggedIn, checked } = useSelector((state) => state.login);
  // Sign-up sends people here with their new username when it couldn't sign them in itself.
  const { username: newUsername, notice } = location.state || {};

  // Already signed in (a refresh on /login, or single sign-in finished): go where they meant to.
  // Not when they came to sign in again for Conversation Mode (W-3): then the form stays.
  const reauth = location.state?.reauth === true;
  if (checked && isLoggedIn && !loading && !reauth) {
    return <Navigate to={safeReturnPath(location.state?.from) || "/dashboard"} replace />;
  }

  return (
    <AuthLayout
      pageTitle={loginDetails.title}
      pageDescription={loginDetails.description}
      title={t("auth.login.title", "Welcome back")}
      lead={t("auth.login.lead", "Log in to TalkMotion.")}
      footer={
        <>
          {t("auth.login.new", "New to TalkMotion?")}
          <Button block className="tm-auth__alt" onClick={() => navigate("/signup")}>
            {t("auth.login.createAccount", "Create a free account")}
          </Button>
        </>
      }
    >
      {contextHolder}
      {reauth && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 20 }}
          message={t("auth.login.reauth", "Type your password again to use Conversation Mode on this device.")}
        />
      )}
      {notice === "created" && (
        <Alert
          type="success"
          showIcon
          style={{ marginBottom: 20 }}
          message={t("auth.login.created", "Your account is ready. Type your password to log in.")}
        />
      )}
      <Form
        form={form}
        onValuesChange={forgiveOnEdit(form)}
        layout="vertical"
        size="large"
        requiredMark={false}
        initialValues={{ remember: true, username: newUsername || "" }}
        onFinish={(values) => onFinish({ ...values, username: values.username.trim() })}
      >
        <Form.Item
          name="username"
          label={t("auth.login.username", "Username")}
          rules={[{ required: true, whitespace: true, message: t("auth.login.usernameNeeded", "Please type your username.") }]}
        >
          <Input autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus={!newUsername} />
        </Form.Item>

        <Form.Item
          name="password"
          label={t("auth.login.password", "Password")}
          className="tm-auth__password"
          rules={[{ required: true, message: t("auth.login.passwordNeeded", "Please type your password.") }]}
        >
          <Input.Password autoComplete="current-password" autoFocus={Boolean(newUsername)} />
        </Form.Item>
        <div className="tm-auth__forgot">
          <Link to="/forgetpassword">{t("auth.login.forgot", "Forgot password?")}</Link>
        </div>

        <Form.Item name="remember" valuePropName="checked">
          <Checkbox>{t("auth.login.remember", "Keep me logged in on this device")}</Checkbox>
        </Form.Item>

        <Button type="primary" htmlType="submit" block loading={loading} className="tm-auth__submit" {...keepFocus}>
          {loading ? t("auth.login.working", "Logging in...") : t("auth.login.submit", "Log in")}
        </Button>
      </Form>
    </AuthLayout>
  );
}
