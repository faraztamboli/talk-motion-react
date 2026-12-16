import React from "react";
import PropTypes from "prop-types";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { MessageOutlined, PlayCircleFilled, SoundFilled, TeamOutlined } from "@ant-design/icons";
import MetaDecorator from "../../components/MetaDecorator";
import SkipLink from "../../components/accessibility/SkipLink";
import logoImg from "../../media/images/logo.png";
import "./auth.css";

/**
 * A small picture of the Talk screen: the other person's words as captions, and the reply
 * typed and spoken out loud. Decorative; the points next to it say the same in words.
 */
function TalkPicture() {
  const { t } = useTranslation();
  return (
    <div className="tm-auth-pic" aria-hidden="true">
      <div className="tm-auth-pic__bar">
        <span className="tm-auth-pic__dot" />
        {t("auth.pic.live", "Talking with: Pharmacist")}
      </div>
      <div className="tm-auth-pic__msg tm-auth-pic__msg--them">
        <span className="tm-auth-pic__who">{t("auth.pic.them", "Pharmacist")}</span>
        {t("auth.pic.themSays", "Your medicine is ready. Take one tablet each morning.")}
      </div>
      <div className="tm-auth-pic__msg tm-auth-pic__msg--me">
        <span className="tm-auth-pic__who">{t("auth.pic.me", "You typed")}</span>
        {t("auth.pic.meSays", "Thank you! With food or without?")}
        <span className="tm-auth-pic__spoken">
          <SoundFilled /> {t("auth.pic.spoken", "Spoken out loud")}
        </span>
      </div>
    </div>
  );
}

const POINTS = [
  {
    icon: <MessageOutlined />,
    title: ["auth.point1", "Talk with anyone"],
    text: ["auth.point1Text", "Their speech shows as captions. What you type is spoken out loud."],
  },
  {
    icon: <TeamOutlined />,
    title: ["auth.point2", "Learn in a class"],
    text: ["auth.point2Text", "Join a sign-language class and watch at your own pace."],
  },
  {
    icon: <PlayCircleFilled />,
    title: ["auth.point3", "Watch with a signer"],
    text: ["auth.point3Text", "Teachers add a signer and captions to their videos."],
  },
];

/**
 * The frame for the signed-out pages (log in, sign up, forgotten password). On a computer,
 * a picture of what TalkMotion does sits beside the form; on a phone only the form shows,
 * under a slim brand bar, so the first thing on screen is what to fill in.
 */
export default function AuthLayout({ pageTitle, pageDescription, title, lead, children, footer }) {
  const { t } = useTranslation();
  return (
    <div className="tm-auth">
      {/* The story panel and logo come first on the page: keyboard users can jump to the form. */}
      <SkipLink />
      <MetaDecorator title={pageTitle} description={pageDescription} />
      <aside className="tm-auth__story">
        <Link to="/" className="tm-auth__logo">
          <img src={logoImg} alt="TalkMotion" />
        </Link>
        <div className="tm-auth__story-body">
          <h2 className="tm-auth__headline">{t("auth.headline", "Talk, learn and watch, in sign language and captions.")}</h2>
          <TalkPicture />
          <ul className="tm-auth__points">
            {POINTS.map((p) => (
              <li key={p.title[0]}>
                <span className="tm-auth__point-icon" aria-hidden="true">
                  {p.icon}
                </span>
                <span>
                  <strong>{t(...p.title)}</strong>
                  <span>{t(...p.text)}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </aside>

      <main className="tm-auth__main" id="main-content">
        <div className="tm-auth__bar">
          <img src={logoImg} alt="TalkMotion" />
        </div>
        <div className="tm-auth__card">
          <h1 className="tm-auth__title">{title}</h1>
          {lead && <p className="tm-auth__lead">{lead}</p>}
          {children}
          {footer && <div className="tm-auth__footer">{footer}</div>}
        </div>
      </main>
    </div>
  );
}

AuthLayout.propTypes = {
  pageTitle: PropTypes.string,
  pageDescription: PropTypes.string,
  title: PropTypes.node.isRequired,
  lead: PropTypes.node,
  children: PropTypes.node,
  footer: PropTypes.node,
};
