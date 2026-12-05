import React from "react";
import { Link } from "react-router-dom";
import { Alert, Button, Form, Input } from "antd";
import { useTranslation } from "react-i18next";
import AuthLayout from "./AuthLayout";
import useSignup, { nameIsTaken } from "../../hooks/useSignup";
import { signupDetails } from "../../data/PageDetails";
import { forgiveOnEdit, keepFocus } from "./formHelp";

export const USERNAME_PATTERN = /^[A-Za-z0-9._-]+$/;
export const MIN_PASSWORD = 8;

/**
 * Sign up in three fields. No "confirm password": the eye button shows what was typed
 * instead. Taken usernames and e-mails are caught as soon as the person leaves the field,
 * and a finished sign-up goes straight to Home, already signed in.
 */
export default function SignupPage() {
  const { t } = useTranslation();
  const [form] = Form.useForm();
  const { onFinish, loading, problem, contextHolder } = useSignup(form);

  const notTaken = (text) => ({
    validateTrigger: "onBlur",
    async validator(_, value) {
      if (!value || !value.trim()) return;
      if ((await nameIsTaken(value.trim())) === true) throw new Error(text);
    },
  });

  return (
    <AuthLayout
      pageTitle={signupDetails.title}
      pageDescription={signupDetails.description}
      title={t("auth.signup.title", "Create your account")}
      lead={t("auth.signup.lead", "It's free and takes about a minute.")}
      footer={
        <>
          {t("auth.signup.haveAccount", "Already have an account?")}{" "}
          <Link to="/login">{t("auth.signup.logIn", "Log in")}</Link>
        </>
      }
    >
      {contextHolder}
      {problem && <Alert type="error" showIcon message={problem} style={{ marginBottom: 20 }} />}
      <Form form={form} layout="vertical" size="large" requiredMark={false} onFinish={onFinish} onValuesChange={forgiveOnEdit(form)} validateTrigger="onBlur">
        <Form.Item
          name="email"
          label={t("auth.email", "Email")}
          extra={t("auth.signup.emailWhy", "Only used to help you back in if you forget your password.")}
          rules={[
            { required: true, message: t("auth.signup.emailNeeded", "Please type your email.") },
            { type: "email", message: t("auth.signup.emailBad", "This doesn't look like an email. It should be like name@example.com.") },
            notTaken(t("auth.signup.emailTaken", "This email already has an account. Log in instead, or use another email.")),
          ]}
        >
          <Input type="email" autoComplete="email" inputMode="email" placeholder="name@example.com" />
        </Form.Item>

        <Form.Item
          name="username"
          label={t("auth.signup.username", "Pick a username")}
          extra={t("auth.signup.usernameWhy", "You'll use it to log in. Letters and numbers, no spaces.")}
          rules={[
            { required: true, message: t("auth.signup.usernameNeeded", "Please pick a username.") },
            { min: 3, message: t("auth.signup.usernameShort", "Use at least 3 letters or numbers.") },
            {
              pattern: USERNAME_PATTERN,
              message: t("auth.signup.usernameChars", "Use only letters, numbers, dots, dashes or underscores. No spaces."),
            },
            notTaken(t("auth.signup.usernameTaken", "Someone already has this username. Try adding a number or your last name.")),
          ]}
        >
          <Input autoComplete="username" autoCapitalize="none" spellCheck={false} />
        </Form.Item>

        <Form.Item
          name="password"
          label={t("auth.signup.password", "Make a password")}
          extra={t("auth.signup.passwordWhy", "At least {{count}} characters. Tap the eye to see what you typed.", { count: MIN_PASSWORD })}
          rules={[
            { required: true, message: t("auth.signup.passwordNeeded", "Please make a password.") },
            { min: MIN_PASSWORD, message: t("auth.signup.passwordShort", "Use at least {{count}} characters.", { count: MIN_PASSWORD }) },
          ]}
        >
          <Input.Password autoComplete="new-password" />
        </Form.Item>

        <Button type="primary" htmlType="submit" block loading={loading} className="tm-auth__submit" {...keepFocus}>
          {loading ? t("auth.signup.working", "Creating your account...") : t("auth.signup.submit", "Create my account")}
        </Button>
      </Form>
    </AuthLayout>
  );
}
