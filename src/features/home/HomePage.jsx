import React, { useEffect, useState } from "react";
import { Button, Typography } from "antd";
import {
  BookOutlined,
  DownOutlined,
  ExperimentOutlined,
  FileTextOutlined,
  HeartOutlined,
  MessageOutlined,
  PlayCircleOutlined,
  TeamOutlined,
  TranslationOutlined,
  VideoCameraAddOutlined,
} from "@ant-design/icons";
import { useNavigate } from "react-router-dom";
import useProfile from "../../hooks/useProfile";
import { useFlags } from "../../hooks/useFlag";
import ErrorBoundary from "../../components/ErrorBoundary";
import NotificationsPanel from "../../components/ui/NotificationsPanel";
import GettingStarted, { markTried } from "./GettingStarted";
import { WaitingBanner } from "../teach/ClassroomsPage";
import { ContinueBanner, OpenClassesForNewcomers, YourClassrooms, YourCourses, YourVideos } from "./HomePictures";
import MetaDecorator from "../../components/MetaDecorator";
import { visibleTasks } from "./tasks";
import usePhone from "../../hooks/usePhone";
import PinnedRow from "../destinations/PinnedRow";
import usePreferences from "../preferences/store";
import FirstScreen from "./FirstScreen";
import HomeOnboarding from "./HomeOnboarding";
import { InterestRows, RecentRow } from "./HomeRows";
import "./home.css";

const { Title, Text } = Typography;

const ICONS = {
  message: <MessageOutlined />,
  translate: <TranslationOutlined />,
  camera: <VideoCameraAddOutlined />,
  play: <PlayCircleOutlined />,
  team: <TeamOutlined />,
  book: <BookOutlined />,
  model: <ExperimentOutlined />,
  document: <FileTextOutlined />,
  heart: <HeartOutlined />,
};

export function greeting(date = new Date()) {
  const h = date.getHours();
  if (h < 5) return "Hello";
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

export function TaskCard({ task, onOpen }) {
  return (
    <button
      type="button"
      className="tm-task"
      style={{ "--tm-accent": task.color }}
      onClick={() => onOpen(task.path)}
    >
      <span className="tm-task__icon" aria-hidden="true">{ICONS[task.icon]}</span>
      <span>
        <span className="tm-task__label">{task.label}</span>
        <span className="tm-task__hint">{task.hint}</span>
      </span>
    </button>
  );
}

/** Tasks shown on a phone before "More things to do". */
export const PHONE_TASKS = 4;

// Home cards the first screen already offers (WP5-1), left out of "More things to do".
const ON_FIRST_SCREEN = new Set(["talk", "translate", "explain"]);

/**
 * Home: one question, "What would you like to do?", answered with big plain-language cards.
 *
 * With the `destinations` flag (Deaf-first WP5), in this order: the first screen (start a
 * conversation with one tap, then Live captions, Type to speak, Sign recognition, Understand a
 * document), the optional questions until answered or skipped, Pinned, Used recently, the
 * classroom notices, a row per stated interest, the rest of the cards when no interest was
 * chosen, then the person's own classrooms, courses and videos. Without the flag, unchanged.
 */
export default function HomePage({ sm }) {
  const navigate = useNavigate();
  const flags = useFlags();
  const [prefs] = usePreferences();
  const { getUserProfile } = useProfile();
  const [first, setFirst] = useState("");

  useEffect(() => {
    let alive = true;
    Promise.resolve(getUserProfile())
      .then((p) => alive && setFirst(p?.first || ""))
      .catch(() => {}); // the greeting works without a name
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const phone = usePhone();
  const [allTasks, setAllTasks] = useState(false);
  const tasks = visibleTasks(flags);
  // On a phone, four big choices first; the rest one tap away, so the screen isn't a wall of cards.
  const shownTasks = phone && !allTasks ? tasks.slice(0, PHONE_TASKS) : tasks;
  const open = (path) => {
    if (path === "/converter") markTried("translate");
    navigate(path);
  };

  const taskCards = (
    <>
      <nav aria-label="Things you can do" className="tm-tasks" id="tm-home-tasks">
        {shownTasks.map((task) => (
          <TaskCard key={task.key} task={task} onOpen={open} />
        ))}
      </nav>
      {phone && tasks.length > PHONE_TASKS && (
        <Button
          size="large"
          block
          className="tm-tasks__more"
          aria-expanded={allTasks}
          aria-controls="tm-home-tasks"
          icon={<DownOutlined rotate={allTasks ? 180 : 0} aria-hidden />}
          onClick={() => setAllTasks((v) => !v)}
        >
          {allTasks ? "Show fewer" : `More things to do (${tasks.length - PHONE_TASKS})`}
        </Button>
      )}
    </>
  );

  const header = (
    <header className="tm-home__hello">
      <div>
        <Title level={1} className="tm-home__title">
          {greeting()}{first ? `, ${first}` : ""}
        </Title>
        <Text className="tm-home__sub">What would you like to do today?</Text>
      </div>
      <NotificationsPanel />
    </header>
  );

  const ownRows = (
    <>
      <ErrorBoundary compact>
        <YourClassrooms />
      </ErrorBoundary>
      <ErrorBoundary compact>
        <YourCourses />
      </ErrorBoundary>
      <ErrorBoundary compact>
        <YourVideos />
      </ErrorBoundary>
      <ErrorBoundary compact>
        <OpenClassesForNewcomers />
      </ErrorBoundary>
    </>
  );

  if (flags.destinations) {
    const otherTasks = tasks.filter((task) => !ON_FIRST_SCREEN.has(task.key));
    const noInterests = !(prefs.interests || []).some((i) => i !== "communicate");
    return (
      <>
        <MetaDecorator title="Home - TalkMotion" description="Choose what you want to do with TalkMotion" />
        <div className="layout-bg mh-100vh" style={{ padding: sm ? 12 : 24 }}>
          <div className={`tm-home${phone ? " tm-home--phone" : ""}`}>
            {header}
            <ErrorBoundary compact>
              <FirstScreen />
            </ErrorBoundary>
            <ErrorBoundary compact>
              <HomeOnboarding />
            </ErrorBoundary>
            <ErrorBoundary compact>
              <PinnedRow />
            </ErrorBoundary>
            <ErrorBoundary compact>
              <RecentRow />
            </ErrorBoundary>
            <ErrorBoundary compact>
              <WaitingBanner />
            </ErrorBoundary>
            <ErrorBoundary compact>
              <ContinueBanner />
            </ErrorBoundary>
            <ErrorBoundary compact>
              <InterestRows />
            </ErrorBoundary>
            {noInterests && otherTasks.length > 0 && (
              <section aria-labelledby="tm-more-heading">
                <h2 id="tm-more-heading" className="tm-pinned__heading">
                  More things to do
                </h2>
                <nav aria-label="More things to do" className="tm-tasks">
                  {otherTasks.map((task) => (
                    <TaskCard key={task.key} task={task} onOpen={open} />
                  ))}
                </nav>
              </section>
            )}
            {ownRows}
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <MetaDecorator title="Home - TalkMotion" description="Choose what you want to do with TalkMotion" />
      <div className="layout-bg mh-100vh" style={{ padding: sm ? 12 : 24 }}>
        <div className={`tm-home${phone ? " tm-home--phone" : ""}`}>
          {header}

          <ErrorBoundary compact>
            <PinnedRow />
          </ErrorBoundary>

          <ErrorBoundary compact>
            <WaitingBanner />
          </ErrorBoundary>

          {phone && taskCards}

          <ErrorBoundary compact>
            <ContinueBanner />
          </ErrorBoundary>

          <ErrorBoundary compact>
            <GettingStarted />
          </ErrorBoundary>

          {!phone && taskCards}

          {ownRows}
        </div>
      </div>
    </>
  );
}
