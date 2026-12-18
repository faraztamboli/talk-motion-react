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
  LineChartOutlined,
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

/** Registry icon keys (src/features/registry/features.js) to icons. Decorative: names say it all. */
const ICONS = {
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
};

export function featureIcon(key) {
  return ICONS[key] || <AppstoreOutlined />;
}

export const ICON_KEYS = Object.keys(ICONS);
