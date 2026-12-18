import React, { useEffect, useMemo, useState } from "react";
import { Layout, Menu } from "antd";
import { useLocation, useNavigate } from "react-router-dom";
import {
  buildDestinationItems,
  buildSidebarItems,
  collapsedSidebarItems,
  destinationOpenKey,
  selectedSidebarKey,
  withCounts,
} from "../../data/sidebarNav";
import { destinationForPath } from "../../features/registry/features";
import useNavFlags from "../../features/registry/useNavFlags";
import useWaitingRequests from "../../features/teach/useWaitingRequests";
import logoImg from "../../media/images/logo.png";
import logoSmall from "../../media/images/logo-small.png";
import "./sidebar.css";

const { Sider } = Layout;

const Sidebar = (props) => {
  const flags = useNavFlags();
  const navigate = useNavigate();
  const location = useLocation();
  const waiting = useWaitingRequests().length;
  const destinations = Boolean(flags.destinations);
  const items = useMemo(
    () => withCounts((destinations ? buildDestinationItems : buildSidebarItems)(flags), { "/classrooms": waiting }),
    [flags, waiting, destinations]
  );
  const selected = selectedSidebarKey(items, location.pathname, location.search, location.state?.navFrom);

  // Destination menu: the section you are in is open; others open and close on click. Moving
  // to another section opens that one and closes the rest.
  const navFrom = location.state?.navFrom;
  const here = destinationOpenKey(destinationForPath(navFrom && selected === navFrom ? navFrom : location.pathname));
  const [openKeys, setOpenKeys] = useState(here ? [here] : []);
  useEffect(() => {
    setOpenKeys(here ? [here] : []);
  }, [here]);
  const sections = destinations && !props.collapsed ? { openKeys, onOpenChange: setOpenKeys } : {};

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
        {...sections}
      />
    </Sider>
  );
};

export default Sidebar;
