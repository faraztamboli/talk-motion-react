import React from "react";
import { Layout } from "antd";
import Header from "../Layout/Header";
import Sidebar from "../Layout/Sidebar";
import selectLayout from "../HOCs/SelectLayout";
import Footer from "./Footer";
import { Content } from "antd/es/layout/layout";
import SkipLink from "../accessibility/SkipLink";
import MobileTabBar from "./MobileTabBar";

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

  return (
    <Layout className={`mh-100vh${phone ? " tm-phone" : ""}`}>
      <SkipLink />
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
            <>{props.children}</>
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
