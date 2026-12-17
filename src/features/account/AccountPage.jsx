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
import { nameIsTaken } from "../../hooks/useSignup";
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
 * The arguments for SessionServer.updateUserProfile: the new name and e-mail, with everything
 * the page doesn't show (middle name, address, photos) passed back unchanged. The server
 * overwrites every column, so leaving any out would erase it.
 */
export function profileUpdateArgs(token, profile, values) {
  const keep = (key) => profile?.[key] ?? null;
  return [
    token,
    values.first?.trim() || null,
    keep("middle"),
    values.last?.trim() || null,
    values.email.trim(),
    keep("street"),
    keep("city"),
    keep("country"),
    keep("zip"),
    keep("line2"),
    pictureUrl(profile?.sm_img),
    pictureUrl(profile?.lg_img),
  ];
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
    try {
      const email = values.email.trim();
      if (email.toLowerCase() !== String(profile.email || "").toLowerCase() && (await nameIsTaken(email)) === true) {
        form.setFields([{ name: "email", errors: [t("account.emailTaken", "Another account already uses this email.")] }]);
        return;
      }
      await rpc("SessionServer.updateUserProfile", profileUpdateArgs(sessionToken(), profile, values), { timeoutMs: TIMEOUT_MS });
      messageApi.success(t("account.saved", "Saved."));
      await load();
    } catch {
      messageApi.error(t("account.saveFailed", "We couldn't save that. Please try again."));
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
