import React, { useEffect, useState } from "react";
import { useDispatch } from "react-redux";
import { Alert, Avatar, Button, Collapse, Form, Input, Skeleton, Upload } from "antd";
import { CameraOutlined, GlobalOutlined, LogoutOutlined, SettingOutlined, UserOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import MetaDecorator from "../../components/MetaDecorator";
import LanguageSelector from "../../components/ui/LanguageSelector";
import AIPreferences from "../../components/ui/AIPreferences";
import DevFlagPanel from "../../components/flags/DevFlagPanel";
import { rpc, sessionToken } from "../../api/rpc";
import { handleLogout } from "../../data/userMenuList";
import { setProfileImg } from "../../app/features/userSlice";
import { profileDetails } from "../../data/PageDetails";
import { pictureUrl } from "./picture";
import { forgiveOnEdit, keepFocus } from "./formHelp";
import "./auth.css";
import { useNotices } from "../../components/accessibility/notices";

const TIMEOUT_MS = 20000;

/** One or two letters for the round picture when there's no photo. */
export function initials(profile) {
  const words = [profile?.first, profile?.last].filter(Boolean);
  const source = words.length ? words : String(profile?.fullname || profile?.username || "").split(/\s+/);
  return source
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("");
}

/**
 * The arguments for SessionServer.updateUserProfile: the new name, with everything the page
 * doesn't change here (middle name, e-mail, address, photos) passed back unchanged. The server
 * overwrites every column, so leaving any out would erase it. The e-mail is never changed this
 * way: that needs the password, through changeEmail (TM-F-029).
 */
export function profileUpdateArgs(token, profile, values) {
  const keep = (key) => profile?.[key] ?? null;
  return [
    token,
    values.first?.trim() || null,
    keep("middle"),
    values.last?.trim() || null,
    keep("email"),
    keep("street"),
    keep("city"),
    keep("country"),
    keep("zip"),
    keep("line2"),
    pictureUrl(profile?.sm_img),
    pictureUrl(profile?.lg_img),
  ];
}

const sameEmail = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();

/** What changeEmail's answer means for the form: the field to mark and what to say, or null when done. */
export function emailChangeProblem(status, t) {
  switch (status) {
    case "changed":
    case "unchanged":
      return null;
    case "wrong_password":
      return { name: "currentPassword", text: t("account.passwordWrong", "That password isn't right.") };
    case "too_many_attempts":
      return {
        name: "currentPassword",
        text: t("account.passwordTooMany", "Too many tries. Please wait 15 minutes, then try again."),
      };
    case "taken":
      return { name: "email", text: t("account.emailTaken", "Another account already uses this email.") };
    case "invalid":
      return {
        name: "email",
        text: t("auth.signup.emailBad", "This doesn't look like an email. It should be like name@example.com."),
      };
    default:
      throw new Error(`changeEmail: unexpected answer ${status}`);
  }
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function Section({ icon, title, lead, children }) {
  return (
    <section className="tm-acct__card">
      <h2 className="tm-acct__h2">
        <span className="tm-acct__h2-icon" aria-hidden="true">
          {icon}
        </span>
        {title}
      </h2>
      {lead && <p className="tm-acct__lead">{lead}</p>}
      {children}
    </section>
  );
}

/**
 * My account: who you are, your photo, your language, and log out. One page instead of the
 * old Profile and Settings pages, with the rarely used switches tucked under "More settings".
 */
export default function AccountPage() {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const [form] = Form.useForm();
  const [messageApi, contextHolder] = useNotices();
  const [profile, setProfile] = useState(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [photoBroken, setPhotoBroken] = useState(false);
  // When the name is saved but the e-mail is not (WB-2): says which is which, until the next save.
  const [partial, setPartial] = useState(null);
  const typedEmail = Form.useWatch("email", form);
  const emailChanging = Boolean(profile) && typeof typedEmail === "string" && !sameEmail(typedEmail, profile.email);

  const load = async () => {
    setLoadFailed(false);
    try {
      const res = await rpc("getUserProfileNew", [sessionToken()], { timeoutMs: TIMEOUT_MS });
      setProfile(res);
      setPhotoBroken(false);
      dispatch(setProfileImg(res.sm_img));
      form.setFieldsValue({ first: res.first || "", last: res.last || "", email: res.email || "" });
      setDirty(false);
    } catch {
      setLoadFailed(true);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = async (values) => {
    setSaving(true);
    setPartial(null);
    let nameSaved = false;
    try {
      const email = values.email.trim();
      const emailChanged = !sameEmail(email, profile.email);
      const nameChanged =
        (values.first?.trim() || "") !== (profile.first || "") || (values.last?.trim() || "") !== (profile.last || "");
      if (nameChanged || !emailChanged) {
        await rpc("SessionServer.updateUserProfile", profileUpdateArgs(sessionToken(), profile, values), { timeoutMs: TIMEOUT_MS });
        setProfile((p) => ({ ...p, first: values.first?.trim() || null, last: values.last?.trim() || null }));
        nameSaved = nameChanged;
      }
      if (emailChanged) {
        // The e-mail is where password-reset links go, so changing it needs the password (TM-F-029).
        const res = await rpc("changeEmail", [sessionToken(), values.currentPassword || "", email], { timeoutMs: TIMEOUT_MS });
        const problem = emailChangeProblem(res?.status, t);
        if (problem) {
          form.setFields([{ name: problem.name, errors: [problem.text] }]);
          if (nameSaved) {
            setPartial(`${t("account.nameSavedEmailNot", "Your name is saved. Your email is not changed:")} ${problem.text}`);
          }
          return;
        }
      }
      form.setFieldValue("currentPassword", undefined);
      messageApi.success(t("account.saved", "Saved."));
      await load();
    } catch {
      if (nameSaved) {
        setPartial(
          t("account.nameSavedEmailFailed", "Your name is saved. We couldn't change your email. Please try again.")
        );
      } else {
        messageApi.error(t("account.saveFailed", "We couldn't save that. Please try again."));
      }
    } finally {
      setSaving(false);
    }
  };

  const uploadPhoto = async ({ file }) => {
    setUploading(true);
    try {
      const data = await readAsDataUrl(file);
      await rpc("uploadProfilePicture", [sessionToken(), data, true], { timeoutMs: 60000 });
      messageApi.success(t("account.photoSaved", "Your new photo is saved."));
      await load();
    } catch {
      messageApi.error(t("account.photoFailed", "We couldn't save that photo. Try a smaller picture."));
    } finally {
      setUploading(false);
    }
  };

  const photo = !photoBroken && pictureUrl(profile?.sm_img);
  const displayName = profile?.fullname?.trim() || profile?.username || "";

  return (
    <div className="tm-acct">
      {contextHolder}
      <MetaDecorator title={profileDetails.title} description={profileDetails.description} />
      <h1 className="tm-acct__title">{t("account.title", "My account")}</h1>

      {loadFailed && (
        <Alert
          type="error"
          showIcon
          message={t("account.loadFailed", "We couldn't load your account.")}
          action={<Button onClick={load}>{t("account.tryAgain", "Try again")}</Button>}
          style={{ marginBottom: 16 }}
        />
      )}

      <section className="tm-acct__card tm-acct__who">
        {profile ? (
          <>
            <Avatar
              size={88}
              src={photo || undefined}
              icon={!photo && !initials(profile) ? <UserOutlined /> : undefined}
              alt=""
              className="tm-acct__avatar"
              onError={() => {
                setPhotoBroken(true);
                return false;
              }}
            >
              {initials(profile)}
            </Avatar>
            <div className="tm-acct__who-text">
              <div className="tm-acct__name">{displayName}</div>
              <div className="tm-acct__username">
                {profile.fullname?.trim()
                  ? <>{t("account.loginName", "You log in as")} <strong>{profile.username}</strong></>
                  : t("account.addName", "Add your name below so teachers and classmates know who you are.")}
              </div>
              <Upload accept="image/*" showUploadList={false} customRequest={uploadPhoto}>
                <Button icon={<CameraOutlined />} loading={uploading} className="tm-acct__photo-btn">
                  {photo ? t("account.changePhoto", "Change photo") : t("account.addPhoto", "Add a photo")}
                </Button>
              </Upload>
            </div>
          </>
        ) : (
          !loadFailed && <Skeleton avatar active paragraph={{ rows: 1 }} />
        )}
      </section>

      <Section icon={<UserOutlined />} title={t("account.details", "Your details")}>
        <Form
          form={form}
          layout="vertical"
          size="large"
          requiredMark={false}
          onFinish={save}
          onValuesChange={(changed) => {
            setDirty(true);
            forgiveOnEdit(form)(changed);
          }}
          disabled={!profile}
        >
          <div className="tm-acct__row">
            <Form.Item name="first" label={t("account.first", "First name")}>
              <Input autoComplete="given-name" />
            </Form.Item>
            <Form.Item name="last" label={t("account.last", "Last name")}>
              <Input autoComplete="family-name" />
            </Form.Item>
          </div>
          <Form.Item
            name="email"
            label={t("account.email", "Email")}
            extra={t("account.emailWhy", "We use it to help you back in if you forget your password.")}
            rules={[
              { required: true, message: t("account.emailNeeded", "Please type your email.") },
              { type: "email", message: t("auth.signup.emailBad", "This doesn't look like an email. It should be like name@example.com.") },
            ]}
          >
            <Input type="email" autoComplete="email" inputMode="email" />
          </Form.Item>
          {emailChanging && (
            <Form.Item
              name="currentPassword"
              label={t("account.currentPassword", "Your password")}
              extra={t("account.currentPasswordWhy", "To change your email, type the password you log in with.")}
              rules={[{ required: true, message: t("account.currentPasswordNeeded", "Please type your password.") }]}
            >
              <Input.Password autoComplete="current-password" />
            </Form.Item>
          )}
          {partial && <Alert type="warning" showIcon className="tm-acct__partial" message={partial} />}
          <Button type="primary" htmlType="submit" size="large" loading={saving} disabled={!dirty} {...keepFocus}>
            {t("account.save", "Save changes")}
          </Button>
        </Form>
      </Section>

      <Section
        icon={<GlobalOutlined />}
        title={t("account.language", "Language")}
        lead={t("account.languageLead", "The language for menus and buttons.")}
      >
        <LanguageSelector size="large" style={{ width: "100%", maxWidth: 360 }} />
      </Section>

      <Collapse
        className="tm-acct__more"
        items={[
          {
            key: "more",
            label: (
              <span className="tm-acct__more-label">
                <SettingOutlined aria-hidden="true" /> {t("account.more", "More settings")}
              </span>
            ),
            children: (
              <>
                <AIPreferences />
                <DevFlagPanel />
              </>
            ),
          },
        ]}
      />

      <div className="tm-acct__logout">
        <Button size="large" icon={<LogoutOutlined />} onClick={handleLogout}>
          {t("account.logout", "Log out")}
        </Button>
      </div>
    </div>
  );
}
