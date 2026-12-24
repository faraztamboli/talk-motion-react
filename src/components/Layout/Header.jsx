import React from "react";
import { MenuFoldOutlined, MenuUnfoldOutlined } from "@ant-design/icons";
import { Layout, Row, Col } from "antd";
import { UserMenu } from "../ui/UserMenu";
import LanguageSelector from "../ui/LanguageSelector";
import HeaderCartButton from "../../features/store/HeaderCartButton";
import FeatureGate from "../flags/FeatureGate";
import LauncherButton from "../../features/launcher/LauncherButton";
import AccessibilityButton from "../../features/preferences/AccessibilityButton";
import NoticeHistory from "../accessibility/NoticeHistory";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import logoSmall from "../../media/images/logo-small.png";
import "./mobile.css";

/** Phone top bar: the TalkMotion name (back to Home) and the account button. Language and
 * the cart are under More in the tab bar. */
function PhoneHeader() {
  return (
    <Layout.Header
      className="site-layout-background tm-topbar"
      style={{ position: "sticky", top: 0, zIndex: 10, borderBottom: "1px solid var(--color-neutral-200)" }}
    >
      <Link to="/" className="tm-topbar__brand" aria-label="TalkMotion, go to Home">
        <img src={logoSmall} alt="" />
        <span>TalkMotion</span>
      </Link>
      <div className="tm-topbar__tools">
        <FeatureGate flag="launcher">
          <LauncherButton compact />
        </FeatureGate>
        <FeatureGate flag="preferences">
          <AccessibilityButton compact />
          <NoticeHistory compact />
        </FeatureGate>
        <UserMenu />
      </div>
    </Layout.Header>
  );
}

const Header = (props) => {
  const { t } = useTranslation();
  if (props.phone) return <PhoneHeader />;
  const style = {
    padding: 0,
    position: "sticky",
    top: 0,
    zIndex: 1,
    width: "auto",
    marginLeft: props.collapsedWidth,
    transition: "all .10s ease-in-out",
  };

  const headerStyle = props.collapsed
    ? style
    : {
        ...style,
        marginLeft: props.sideBarWidth,
        transition: "all .30s ease-in-out",
      };

  return (
    <Layout.Header 
      className="site-layout-background" 
      style={{
        ...headerStyle,
        boxShadow: "0 2px 8px rgba(0,0,0,0.06)",
        borderBottom: "1px solid var(--color-neutral-200)"
      }}
    >
      <Row
        className="pl-4 pr-5"
        type="flex"
        justify="space-between"
        align="middle"
        wrap={false}
        style={{ height: "100%" }}
      >
        <Col>
          {/* A real button, so the keyboard reaches it and a screen reader says whether the menu
              shows its names (expanded) or only its icons. */}
          <button
            type="button"
            className="tm-menu-toggle"
            onClick={() => props.onCollapsed()}
            aria-label={t("header.sideMenu", "Side menu names")}
            aria-expanded={!props.collapsed}
            title={props.collapsed ? t("header.menuWide", "Show the menu names") : t("header.menuNarrow", "Show only the menu icons")}
          >
            {React.createElement(props.collapsed ? MenuUnfoldOutlined : MenuFoldOutlined, {
              className: "trigger",
              "aria-hidden": true,
              style: { fontSize: "18px", color: "inherit" },
            })}
          </button>
        </Col>
        <Col className="flex flex-center-center tm-header-tools">
          <FeatureGate flag="launcher">
            <LauncherButton />
          </FeatureGate>
          <FeatureGate flag="preferences">
            <AccessibilityButton />
            <NoticeHistory />
          </FeatureGate>
          <LanguageSelector size="default" />
          <FeatureGate flag="legacy_models_visible">
            <HeaderCartButton />
          </FeatureGate>
          <UserMenu />
        </Col>
      </Row>
    </Layout.Header>
  );
};

export default Header;
