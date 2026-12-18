import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Button, Card, Collapse, Progress, Skeleton, Space, Typography } from "antd";
import AccessibleConfirm from "../../components/accessibility/AccessibleConfirm";
import { notices } from "../../components/accessibility/notices";
import { HeartOutlined, PlayCircleOutlined } from "@ant-design/icons";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { getProgress, getSets, resetProgress } from "./api";
import { buildSession, dueCount, playableWords, setStats } from "./schedule";
import PracticeSession from "./PracticeSession";
import "./learn.css";
import RelatedActions from "../destinations/RelatedActions";
import Suggestion from "../destinations/Suggestion";

/** /learn: first signs for hearing families of Deaf children, a few minutes a day. */
export default function LearnPage() {
  const { t } = useTranslation();
  const [data, setData] = useState(null);
  const [progress, setProgress] = useState([]);
  const [error, setError] = useState(null);
  const [session, setSession] = useState(null);
  // A practice session finished on this visit: the moment for the "real videos" tip (WP4-R4).
  const [practised, setPractised] = useState(false);

  const load = useCallback(() => {
    setError(null);
    return Promise.all([getSets(), getProgress()])
      .then(([sets, prog]) => {
        setData(sets);
        setProgress(prog.items || []);
      })
      .catch((err) => setError(err.message));
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const sets = useMemo(() => data?.sets || [], [data]);
  const today = useMemo(() => buildSession(sets, progress), [sets, progress]);
  const due = useMemo(() => dueCount(sets, progress), [sets, progress]);
  const anyPlayable = sets.some((s) => playableWords(s).length > 0);

  const start = (setKey = null) => {
    const words = buildSession(sets, progress, { setKey, newCount: setKey ? 50 : undefined });
    if (words.length) setSession(words);
    else notices.info(t("learn.nothingDue", "Nothing to practice in this set right now. Come back tomorrow."));
  };

  const finish = () => {
    setSession(null);
    setPractised(true);
    load();
  };

  const reset = async () => {
    try {
      await resetProgress();
      load();
    } catch (err) {
      notices.error(err.message);
    }
  };

  if (session) {
    return (
      <div className="learn-page">
        <PracticeSession words={session} onDone={finish} />
      </div>
    );
  }

  return (
    <div className="learn-page">
      <Typography.Title level={3} style={{ margin: 0 }}>
        <HeartOutlined /> {t("learn.title", "Learn signs at home")}
      </Typography.Title>
      <Typography.Paragraph style={{ margin: 0 }}>
        {t(
          "learn.intro",
          "Everyday signs for families with a Deaf child: mealtime, bedtime, feelings and play. A few minutes a day is enough. Watch a sign, sign along with your camera, then say how it went. Signs you know come back less often."
        )}
      </Typography.Paragraph>

      {error && <Alert type="warning" showIcon message={error} action={<Button onClick={load}>{t("learn.retry", "Try again")}</Button>} />}
      {!data && !error && <Skeleton active />}

      {data && (
        <>
          {practised && <Suggestion id="watch-signed-videos" />}
          <Card className="learn-today">
            <Space direction="vertical" style={{ width: "100%" }}>
              <Typography.Title level={4} style={{ margin: 0 }}>
                {t("learn.today", "Today")}
              </Typography.Title>
              {anyPlayable ? (
                <>
                  <Typography.Text>
                    {due > 0
                      ? `${t("learn.dueNow", "Signs to review")}: ${due}. ${t("learn.plusNew", "Plus a few new ones.")}`
                      : t("learn.newToday", "A few new signs to learn.")}
                  </Typography.Text>
                  <Button
                    type="primary"
                    size="large"
                    icon={<PlayCircleOutlined />}
                    onClick={() => start()}
                    disabled={today.length === 0}
                  >
                    {t("learn.practice", "Practice now")} ({today.length})
                  </Button>
                </>
              ) : (
                <Typography.Text type="secondary">
                  {t("learn.noVideos", "The sign videos are not available right now. Please try again later.")}
                </Typography.Text>
              )}
            </Space>
          </Card>

          <div className="learn-sets">
            {sets.map((s) => {
              const stats = setStats(s, progress);
              const missing = s.words.length - stats.total;
              return (
                <Card key={s.key} title={s.title} size="small">
                  <Typography.Paragraph type="secondary">{s.intro}</Typography.Paragraph>
                  <Progress
                    percent={stats.total ? Math.round((stats.learned / stats.total) * 100) : 0}
                    format={() => `${stats.learned} / ${stats.total}`}
                    aria-label={`${s.title}: ${stats.learned} / ${stats.total}`}
                  />
                  <Typography.Paragraph className="learn-words">
                    {playableWords(s).map((w) => w.word).join(", ")}
                  </Typography.Paragraph>
                  {missing > 0 && (
                    <Typography.Paragraph type="secondary" className="learn-note">
                      {t("learn.moreComing", "More signs in this set when their videos are ready")}: {missing}
                    </Typography.Paragraph>
                  )}
                  <Button onClick={() => start(s.key)} disabled={stats.total === 0}>
                    {t("learn.practiceSet", "Practice this set")}
                  </Button>
                </Card>
              );
            })}
          </div>

          <Collapse
            items={[
              {
                key: "tips",
                label: t("learn.tipsTitle", "Tips for signing with your child"),
                children: (
                  <ul className="learn-tips">
                    {(data.tips || []).map((tip) => (
                      <li key={tip}>{tip}</li>
                    ))}
                  </ul>
                ),
              },
            ]}
          />

          <Typography.Paragraph type="secondary" className="learn-note">
            {t(
              "learn.honest",
              "TalkMotion does not grade your signing; you decide how it went. The videos come from the TalkMotion community dictionary. The best way to learn is with Deaf adults: look for a local class or a Deaf mentor, or"
            )}{" "}
            <Link to="/classrooms/find">{t("learn.joinClass", "join a classroom here")}</Link>.
          </Typography.Paragraph>
          {progress.length > 0 && (
            <AccessibleConfirm title={t("learn.resetConfirm", "Start over? Your practice history is deleted.")} onConfirm={reset}>
              <Button type="link" danger style={{ padding: 0 }}>{t("learn.reset", "Start over")}</Button>
            </AccessibleConfirm>
          )}
        </>
      )}
      <RelatedActions screen="learn" />
    </div>
  );
}
