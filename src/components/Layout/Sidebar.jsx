import React, { useMemo } from "react";
import { Layout, Menu } from "antd";
import { useSelector } from "react-redux";
import { useLocation, useNavigate } from "react-router-dom";
import { buildSidebarItems, accountFlags, collapsedSidebarItems, selectedSidebarKey, withCounts } from "../../data/sidebarNav";
import useWaitingRequests from "../../features/teach/useWaitingRequests";
import { useGetSignBoardAccessQuery } from "../../features/signBoard/signBoardApi";
import { useFlags } from "../../hooks/useFlag";
import logoImg from "../../media/images/logo.png";
import logoSmall from "../../media/images/logo-small.png";
import "./sidebar.css";

const { Sider } = Layout;

const Sidebar = (props) => {
  const flags = useFlags();
  const navigate = useNavigate();
  const location = useLocation();
  const apiUser = useSelector((state) => state.apiAuth?.user);
  const waiting = useWaitingRequests().length;
  const signBoard = Boolean(useGetSignBoardAccessQuery().data?.role);
  const items = useMemo(
    () => withCounts(buildSidebarItems({ ...flags, ...accountFlags(apiUser), sign_board: signBoard }), { "/classrooms": waiting }),
    [flags, apiUser, waiting, signBoard]
  );
  const selected = selectedSidebarKey(items, location.pathname, location.search, location.state?.navFrom);

  return (
    <Sider
      className="side-bar"
      trigger={null}
      collapsible="true"
      collapsedWidth={props.collapsedWidth}
      width={props.sideBarWidth}
      collapsed={props.collapsed}
    >
      <div className="logo">
        {props.sideBarWidth === 200 && !props.collapsed ? (
          <img src={logoImg} alt="TalkMotion" className="center rounded" />
        ) : (
          <img src={logoSmall} alt="TalkMotion" className="center rounded" />
        )}
      </div>
      <Menu
        theme="dark"
        mode="inline"
        className="tm-sidebar-menu"
        selectedKeys={selected ? [selected] : []}
        items={props.collapsed ? collapsedSidebarItems(items) : items}
        onClick={({ key }) => navigate(key)}
      />
    </Sider>
  );
};

export default Sidebar;
