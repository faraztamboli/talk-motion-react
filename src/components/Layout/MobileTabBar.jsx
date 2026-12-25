import React, { useEffect, useMemo, useState } from "react";
import { Badge, Drawer } from "antd";
import {
  AppstoreOutlined,
  HomeOutlined,
  MailOutlined,
  MessageOutlined,
  PlayCircleOutlined,
  RightOutlined,
  ShoppingCartOutlined,
  TeamOutlined,
  TranslationOutlined,
  UserOutlined,
} from "@ant-design/icons";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { buildSidebarItems } from "../../data/sidebarNav";
import { DESTINATIONS, destinationForPath } from "../../features/registry/features";
import useNavFlags from "../../features/registry/useNavFlags";
import { featureIcon } from "../../features/launcher/icons";
import useWaitingRequests from "../../features/teach/useWaitingRequests";
import LanguageSelector from "../ui/LanguageSelector";
import ThemeSwitch from "../../theme/ThemeSwitch";
import "./mobile.css";

/**
 * The four places people go most, always one tap away at the bottom of the phone screen.
 * Everything else is under "More". With Conversation Mode the second tab is Talk (the
 * Translator is then under More); without it, Translate.
 */
export function phoneTabs(flags = {}) {
  return [
    { key: "home", to: "/", label: "Home", icon: <HomeOutlined />, match: [/^\/$/, /^\/dashboard(\/|$)/] },
    flags.conversation_v2
      ? { key: "talk", to: "/conversation", label: "Talk", icon: <MessageOutlined />, match: [/^\/conversation(\/|$)/] }
      : { key: "translate", to: "/converter", label: "Translate", icon: <TranslationOutlined />, match: [/^\/converter(\/|$)/] },
    { key: "videos", to: "/video-subtitles/mylibrary", label: "Videos", icon: <PlayCircleOutlined />, match: [/^\/video-subtitles(\/|$)/] },
    { key: "classes", to: "/classrooms", label: "Classes", icon: <TeamOutlined />, match: [/^\/classrooms?(\/|$)/, /^\/courses(\/|$)/] },
  ];
}

/**
 * With the `destinations` flag: the five destinations, each one tap away. Me takes the place of
 * More (its page holds the account, pinned items, language and theme), so there is no sheet.
 */
export function destinationTabs() {
  return DESTINATIONS.map((d) => ({ key: d.id, to: d.route, label: d.tab || d.name, icon: featureIcon(d.icon) }));
}

// A video or course opened from somewhere else keeps that place's tab lit (see useNavState).
const SHARED_PAGES = /^\/(video-subtitles\/library|courses)\/[^/]+/;

/** The destination tab for the current page, or null on a page outside all five. */
export function activeDestinationTab(pathname, navFrom = null) {
  return destinationForPath(navFrom && SHARED_PAGES.test(pathname) ? navFrom : pathname);
}

/** The tab for the current page: "home", "talk", ... or "more" for everything else. */
export function activePhoneTab(tabs, pathname, navFrom = null) {
  const path = navFrom && SHARED_PAGES.test(pathname) ? navFrom.split("?")[0] : pathname;
  const tab = tabs.find((t) => t.match.some((re) => re.test(path)));
  return tab ? tab.key : "more";
}

/**
 * Pages that need the whole screen: a live conversation has its own controls at the bottom.
 * The tab bar comes back on the way out.
 */
export function hidesTabBar(pathname) {
  return /^\/conversation\/(?!history(\/|$)|speaking(\/|$))[^/]+/.test(pathname);
}

const NOT_TYPING = /^(checkbox|radio|button|submit|reset|range|file|color|image)$/i;
function isTypingField(el) {
  if (!el) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === "TEXTAREA") return true;
  if (el.tagName === "INPUT") return !NOT_TYPING.test(el.type || "text") && !el.readOnly;
  return false;
}

/**
 * True while a text box has focus: the on-screen keyboard is up, so the tab bar steps aside.
 *
 * The bar never comes back in the middle of a press. Pressing a button or a checkbox takes the
 * focus out of the text box as the finger goes down; if the bar came back at that moment it
 * would be under the finger when it lifts, and the press would land on the bar, not on what was
 * pressed (found by journey Q on the Communication Pass form; Show text had its own way round
 * it). So while a finger or a mouse button is down the bar stays away, and it comes back just
 * after the press is over.
 */
function useTyping() {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    let timer = 0;
    let pressed = false; // a finger or a mouse button is down
    let waiting = false; // the focus left a text box during that press
    const look = () => {
      if (pressed) {
        waiting = true;
        return;
      }
      setTyping(isTypingField(document.activeElement));
    };
    // focusout fires before the next field's focusin; look once focus has settled.
    const settle = () => {
      clearTimeout(timer);
      timer = setTimeout(look, 50);
    };
    const onIn = (e) => {
      if (!isTypingField(e.target)) {
        settle();
        return;
      }
      clearTimeout(timer);
      waiting = false;
      setTyping(true);
    };
    const onDown = () => {
      pressed = true;
    };
    const onUp = () => {
      pressed = false;
      if (!waiting) return;
      waiting = false;
      settle();
    };
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", settle);
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("pointerup", onUp, true);
    document.addEventListener("pointercancel", onUp, true);
    window.addEventListener("blur", onUp);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("focusin", onIn);
      document.removeEventListener("focusout", settle);
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("pointerup", onUp, true);
      document.removeEventListener("pointercancel", onUp, true);
      window.removeEventListener("blur", onUp);
    };
  }, []);
  return typing;
}

function MoreRow({ to, icon, label, current, onClose }) {
  return (
    <li>
      <Link to={to} className="tm-more__row" aria-current={current ? "page" : undefined} onClick={onClose}>
        <span className="tm-more__icon" aria-hidden="true">{icon}</span>
        <span className="tm-more__label">{label}</span>
        <RightOutlined className="tm-more__chev" aria-hidden="true" />
      </Link>
    </li>
  );
}

/** Everything in the app, in the same plain-language groups as the desktop sidebar. */
export function MoreSheet({ open, onClose, groups, cart, pathname }) {
  const { t } = useTranslation();
  const here = (to) => to === pathname;
  return (
    <Drawer
      placement="bottom"
      open={open}
      onClose={onClose}
      height="auto"
      rootClassName="tm-more-root"
      className="tm-more"
      title={t("nav.more.title", "More")}
      closeIcon={<span className="tm-more__close">{t("nav.more.close", "Close")}</span>}
    >
      {groups.map((g) => (
        <section key={g.key} className="tm-more__group" aria-label={typeof g.label === "string" ? g.label : undefined}>
          <h3 className="tm-more__heading">{g.label}</h3>
          <ul className="tm-more__list">
            {g.children.map((c) => (
              <MoreRow key={c.key} to={c.key} icon={c.icon} label={c.label} current={here(c.key)} onClose={onClose} />
            ))}
          </ul>
        </section>
      ))}
      <section className="tm-more__group" aria-label={t("nav.more.you", "You")}>
        <h3 className="tm-more__heading">{t("nav.more.you", "You")}</h3>
        <ul className="tm-more__list">
          <MoreRow to="/profile" icon={<UserOutlined />} label={t("nav.more.account", "My account")} current={here("/profile")} onClose={onClose} />
          {cart && <MoreRow to="/store/cart" icon={<ShoppingCartOutlined />} label={t("nav.more.cart", "Cart")} current={here("/store/cart")} onClose={onClose} />}
          <MoreRow to="/contact-us" icon={<MailOutlined />} label={t("nav.more.contact", "Contact us")} current={here("/contact-us")} onClose={onClose} />
        </ul>
        <div className="tm-more__language">
          <span className="tm-more__label">{t("nav.more.language", "Language")}</span>
          <LanguageSelector size="large" />
        </div>
        <ThemeSwitch className="tm-more__theme" />
      </section>
    </Drawer>
  );
}

/** Bottom tab bar for the phone layout (see usePhone). */
export default function MobileTabBar() {
  const { t } = useTranslation();
  const flags = useNavFlags();
  const location = useLocation();
  const waiting = useWaitingRequests().length;
  const typing = useTyping();
  const [moreOpen, setMoreOpen] = useState(false);
  const destinations = Boolean(flags.destinations);

  const tabs = useMemo(() => (destinations ? destinationTabs() : phoneTabs(flags)), [flags, destinations]);
  const groups = useMemo(() => buildSidebarItems(flags).filter((e) => e.children), [flags]);
  const active = destinations
    ? activeDestinationTab(location.pathname, location.state?.navFrom)
    : activePhoneTab(tabs, location.pathname, location.state?.navFrom);
  // Waiting join requests show on the tab that holds classrooms.
  const waitingTab = destinations ? "learn" : "classes";
  const hidden = hidesTabBar(location.pathname) || typing;

  // Leaving a page closes the sheet (a row was tapped, or the browser went back).
  useEffect(() => setMoreOpen(false), [location.pathname, location.search]);

  // Pages pad their bottom for the bar while it shows (mobile.css: body.tm-has-tabbar).
  useEffect(() => {
    document.body.classList.toggle("tm-has-tabbar", !hidden);
    return () => document.body.classList.remove("tm-has-tabbar");
  }, [hidden]);

  return (
    <>
      <nav className={`tm-tabbar${hidden ? " tm-tabbar--hidden" : ""}`} aria-label={t("nav.tabs", "Main")} aria-hidden={hidden || undefined}>
        {tabs.map((tab) => {
          const count = tab.key === waitingTab ? waiting : 0;
          const current = active === tab.key && !moreOpen;
          return (
            <Link
              key={tab.key}
              to={tab.to}
              className="tm-tabbar__tab"
              aria-current={current ? "page" : undefined}
              tabIndex={hidden ? -1 : undefined}
            >
              <span className="tm-tabbar__icon" aria-hidden="true">
                {count > 0 ? <Badge count={count} size="small" overflowCount={99}>{tab.icon}</Badge> : tab.icon}
              </span>
              <span className="tm-tabbar__label">{t(`nav.tab.${tab.key}`, tab.label)}</span>
              {count > 0 && <span className="tm-visually-hidden">{`, ${count} waiting`}</span>}
            </Link>
          );
        })}
        {!destinations && (
        <button
          type="button"
          className="tm-tabbar__tab"
          aria-current={active === "more" || moreOpen ? "page" : undefined}
          aria-haspopup="dialog"
          aria-expanded={moreOpen}
          tabIndex={hidden ? -1 : undefined}
          onClick={() => setMoreOpen(true)}
        >
          <span className="tm-tabbar__icon" aria-hidden="true"><AppstoreOutlined /></span>
          <span className="tm-tabbar__label">{t("nav.tab.more", "More")}</span>
        </button>
        )}
      </nav>
      {!destinations && (
        <MoreSheet
          open={moreOpen}
          onClose={() => setMoreOpen(false)}
          groups={groups}
          cart={Boolean(flags.legacy_models_visible)}
          pathname={location.pathname}
        />
      )}
    </>
  );
}
