import React from "react";
import {
  AppstoreOutlined,
  BgColorsOutlined,
  BookOutlined,
  CameraOutlined,
  CommentOutlined,
  CompassOutlined,
  ExperimentOutlined,
  FileTextOutlined,
  FontSizeOutlined,
  HeartOutlined,
  HistoryOutlined,
  HomeOutlined,
  IdcardOutlined,
  LineChartOutlined,
  LockOutlined,
  MailOutlined,
  MessageOutlined,
  PlayCircleOutlined,
  ShopOutlined,
  ShoppingCartOutlined,
  SoundOutlined,
  TeamOutlined,
  TranslationOutlined,
  UserOutlined,
  UsergroupAddOutlined,
  VideoCameraAddOutlined,
  CustomerServiceOutlined,
  AudioOutlined,
} from "@ant-design/icons";

/** The accessibility figure (antd has none). Decorative like the others. */
export function AccessibilityIcon() {
  return (
    <span role="img" aria-hidden="true" className="anticon">
      <svg viewBox="0 0 24 24" width="1em" height="1em" fill="currentColor" focusable="false">
        <circle cx="12" cy="3.6" r="2.1" />
        <path d="M20.6 7.6l-.4-1.9c-2.7.7-5.4 1-8.2 1s-5.5-.3-8.2-1l-.4 1.9c2.1.5 4.3.9 6.5 1.1V12l-2.2 9.3 1.9.5L11.4 15h1.2l1.8 6.8 1.9-.5L14.1 12V8.7c2.2-.2 4.4-.6 6.5-1.1z" />
      </svg>
    </span>
  );
}

/** Registry icon keys (src/features/registry/features.js) to icons. Decorative: names say it all. */
const ICONS = {
  accessibility: <AccessibilityIcon />,
  message: <MessageOutlined />,
  fontSize: <FontSizeOutlined />,
  colours: <BgColorsOutlined />,
  interpreter: <CustomerServiceOutlined />,
  sound: <SoundOutlined />,
  phrases: <CommentOutlined />,
  history: <HistoryOutlined />,
  document: <FileTextOutlined />,
  translate: <TranslationOutlined />,
  heart: <HeartOutlined />,
  team: <TeamOutlined />,
  join: <UsergroupAddOutlined />,
  book: <BookOutlined />,
  compass: <CompassOutlined />,
  play: <PlayCircleOutlined />,
  camera: <VideoCameraAddOutlined />,
  record: <CameraOutlined />,
  user: <UserOutlined />,
  model: <ExperimentOutlined />,
  shop: <ShopOutlined />,
  chart: <LineChartOutlined />,
  mail: <MailOutlined />,
  audio: <AudioOutlined />,
  home: <HomeOutlined />,
  cart: <ShoppingCartOutlined />,
  pass: <IdcardOutlined />,
  privacy: <LockOutlined />,
};

export function featureIcon(key) {
  return ICONS[key] || <AppstoreOutlined />;
}

export const ICON_KEYS = Object.keys(ICONS);
