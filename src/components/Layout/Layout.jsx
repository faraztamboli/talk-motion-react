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
            {/* Always rendered, so turning a phone sideways never remounts the page. */}
            <ConfigProvider theme={phone ? PHONE_THEME : undefined}>{props.children}</ConfigProvider>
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
