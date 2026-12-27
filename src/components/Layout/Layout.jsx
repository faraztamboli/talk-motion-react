import React from "react";
import { ConfigProvider, Layout } from "antd";
import Header from "../Layout/Header";
import Sidebar from "../Layout/Sidebar";
import selectLayout from "../HOCs/SelectLayout";
import Footer from "./Footer";
import { Content } from "antd/es/layout/layout";
import SkipLink from "../accessibility/SkipLink";
import MobileTabBar from "./MobileTabBar";
import { useFlag } from "../../hooks/useFlag";
import Launcher from "../../features/launcher/Launcher";

// Phones: bigger switches, so "Public" / "Private" inside them reads at 14px instead of 12px and
// the knob is easier to hit. antd works out the whole switch from these tokens.
export const PHONE_THEME = {
  components: {
    Switch: { fontSize: 16, lineHeight: 1.75, controlHeight: 56, fontSizeSM: 14 },
  },
};

// Everything else: no changes of its own (antd takes the app's theme from around it). It is still
// given as a theme, and not left out: antd puts a wrapper around the page only when it has a
// theme, so "a theme on phones, none otherwise" took the page down and built it again every time
// the window crossed the line between the two layouts (REVIEW-R66, R66-W1).
export const WIDE_THEME = {};

function AppLayout(props) {
  const style = {
    marginLeft: props.collapsedWidth,
    transition: "all .20s ease-in-out",
  };
  const layoutStyle = props.collapsed
    ? style
    : { ...style, marginLeft: props.sideBarWidth };

  // Phones: a compact top bar and a bottom tab bar; no sidebar and no footer (Contact us is
  // under More).
  const phone = Boolean(props.phone);
  const launcher = useFlag("launcher");

  return (
    <Layout className={`mh-100vh${phone ? " tm-phone" : ""}`}>
      <SkipLink />
      {launcher && <Launcher />}
      <Header
        phone={phone}
        collapsed={props.collapsed}
        onCollapsed={props.onCollapsed}
        sideBarWidth={props.sideBarWidth}
        collapsedWidth={props.collapsedWidth}
      />
      <Layout hasSider={!phone}>
        {!phone && (
          <Sidebar
            collapsed={props.collapsed}
            onCollapsed={props.onCollapsed}
            sideBarWidth={props.sideBarWidth}
            collapsedWidth={props.collapsedWidth}
          />
        )}
        <Content
          className="site-layout-background mh-100vh"
          id="main-content"
          role="main"
          tabIndex={-1}
        >
          <Layout className="site-layout mh-100vh" style={layoutStyle}>
            {/* Always rendered, and always with a theme, so turning a device or resizing the
                window never takes the page down (layout.test.jsx). */}
            <ConfigProvider theme={phone ? PHONE_THEME : WIDE_THEME}>{props.children}</ConfigProvider>
          </Layout>
        </Content>
      </Layout>
      {phone ? (
        <MobileTabBar />
      ) : (
        <Footer
          collapsed={props.collapsed}
          collapsedWidth={props.collapsedWidth}
          sideBarWidth={props.sideBarWidth}
        />
      )}
    </Layout>
  );
}

export default selectLayout(AppLayout);
