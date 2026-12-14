import React from "react";
import { Link } from "react-router-dom";
import {
  ContainerOutlined,
  SettingOutlined,
  LogoutOutlined,
  CreditCardOutlined,
} from "@ant-design/icons";
import UserMenuProfileItem from "../components/ui/UserMenuProfileItem";
import { rpc, sessionToken } from "../api/rpc";
import { clearTokens, getAccessToken, getRefreshToken, signOutOnServer } from "../api/http";

export const handleLogout = () => {
  const token = sessionToken();
  const accessToken = getAccessToken();
  const refreshToken = getRefreshToken();
  // Drop the API tokens here right away, then tell both servers so the tokens and the classic
  // session stop working there as well (D-13). Never keep someone waiting to sign out: each
  // call gives up after 3 seconds (a server may be unreachable).
  clearTokens();
  const finish = () => {
    window.localStorage.removeItem("token");
    window.location.href = "/login";
  };
  const classic = token
    ? rpc("SessionServer.logOut", [token], { raw: true, timeoutMs: 3000 }).catch(() => {})
    : Promise.resolve();
  Promise.allSettled([classic, signOutOnServer({ accessToken, refreshToken })]).finally(finish);
};

const userMenu = [
  {
    key: "user_details",
    label: (
      <Link to="/profile" key={1}>
        <UserMenuProfileItem from="drawer" size="small" />
      </Link>
    ),
  },
  {
    key: "myModels",
    flag: "legacy_models_visible",
    label: (
      <Link to="/models" key={2}>
        <div className="user-menu-items">My Models</div>
      </Link>
    ),
    icon: <ContainerOutlined />,
    style: {
      paddingTop: ".8rem",
      paddingBottom: ".8rem",
    },
  },
  {
    key: "mySubscriptions",
    flag: "legacy_models_visible",
    label: (
      <Link to="/store/purchases" key={3}>
        <div className="user-menu-items">My purchases</div>
      </Link>
    ),
    icon: <CreditCardOutlined />,
    style: {
      paddingTop: ".8rem",
      paddingBottom: ".8rem",
    },
  },
  {
    key: "setting",
    label: (
      <Link to="/profile" key={4}>
        <div className="user-menu-items">My account</div>
      </Link>
    ),
    icon: <SettingOutlined />,
    style: {
      paddingTop: ".8rem",
      paddingBottom: ".8rem",
    },
  },
  {
    key: "logout",
    id: "logout",
    label: (
      <button
        type="button"
        className="user-menu-items"
        key={5}
        onClick={handleLogout}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleLogout();
          }
        }}
        style={{
          background: "none",
          border: "none",
          width: "100%",
          padding: "1rem 0.5rem",
          textAlign: "left",
          cursor: "pointer",
          color: "inherit",
          fontSize: "inherit",
          fontFamily: "inherit",
          fontWeight: 600,
          borderRadius: "5px",
        }}
        aria-label="Log out"
      >
        Log out
      </button>
    ),
    icon: <LogoutOutlined />,
    style: {
      paddingTop: ".8rem",
      paddingBottom: ".8rem",
    },
  },
];

/** User menu for the current flags (My Models / My Subscriptions follow legacy_models_visible). */
export function buildUserMenu(flags = {}) {
  return userMenu
    .filter((item) => !item.flag || Boolean(flags[item.flag]))
    // eslint-disable-next-line no-unused-vars
    .map(({ flag, ...item }) => item);
}

export default userMenu;
