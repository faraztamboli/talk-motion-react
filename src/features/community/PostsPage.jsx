import React, { useCallback, useState } from "react";
import { Alert, Button, Skeleton } from "antd";
import { useSelector } from "react-redux";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import AboutMe from "./AboutMe";
import Closed from "./Closed";
import JoinForm, { Rules } from "./JoinForm";
import Post from "./Post";
import Suspended from "./Suspended";
import WriteForm from "./WriteForm";
import { listPosts, writePost } from "./api";
import useCommunity from "./useCommunity";
import { useReason } from "./words";
import "./community.css";

/** /community/posts: what members wrote or signed, newest first, and what a person can do about it. */
export default function PostsPage() {
  const { t } = useTranslation();
  const reason = useReason();
  const read = useCallback(() => listPosts(), []);
  const { me, data, setData, error, setError, said, setSaid, load, act, titleRef } = useCommunity(read);
  const [busy, setBusy] = useState(false);
  const names = useSelector((state) => Boolean(state.apiAuth?.user?.is_platform_admin)); // may name the moderators
  const focusTitle = () => titleRef.current;

  const older = async () => {
    setBusy(true);
    try {
      const more = await listPosts(data.next);
      setData((now) => {
        const have = new Set(now.posts.map((p) => p.id));
        return { posts: [...now.posts, ...more.posts.filter((p) => !have.has(p.id))], next: more.next };
      });
      setSaid(t("community.posts.added", { defaultValue: "{{n}} older posts were added below.", n: more.posts.length }));
    } catch (err) {
      setError(reason(err));
    }
    setBusy(false);
  };

  const write = async (text, video) => {
    await writePost(text, video);
    await load();
    setSaid(t("community.posts.sent", "Your post is there. Everyone in the community can see it."));
    titleRef.current?.focus();
  };

  return (
    <div className="community-page">
      <h1 ref={titleRef} tabIndex={-1}>
        {t("community.posts.title", "Community posts")}
      </h1>
      <p>{t("community.posts.intro", "Write or sign to other people here. Only members see it, and there are no private messages.")}</p>
      <p role="status">{said}</p>
      {error && <Alert type="warning" showIcon message={error} action={<Button onClick={load}>{t("community.again", "Try again")}</Button>} />}
      {!me && !error && <Skeleton active />}
      {me && (
        <>
          <Closed why={me.closed_because} />
          {(me.moderator || names) && (
            <p>
              <Link className="community-link" to="/community/moderate">
                {me.moderator ? t("community.posts.desk", "Read the reports (moderators)") : t("community.posts.team", "Name the moderators")}
              </Link>
            </p>
          )}
          {!me.name && !me.closed_because && <JoinForm me={me} onJoined={load} />}
          {me.name && me.must_agree_again && <JoinForm me={me} onJoined={load} />}
          {me.suspended && <Suspended suspended={me.suspended} rules={me.rules} />}
          {me.may_write && (
            <WriteForm label={t("community.write.label", "Write a post")} sendText={t("community.write.send", "Post it")} onSend={write} />
          )}
          {me.name && data && (
            <>
              {data.posts.length === 0 && <p>{t("community.posts.none", "Nobody has written anything yet.")}</p>}
              <ul className="community-plainlist">
                {data.posts.map((p) => (
                  <li key={p.id}>
                    <Post
                      post={p}
                      rules={me.rules}
                      act={act}
                      onReported={(words) => act(async () => {}, words)}
                      focusAfter={focusTitle}
                    />
                  </li>
                ))}
              </ul>
              {data.next && (
                <Button onClick={older} loading={busy}>
                  {t("community.posts.older", "Show older posts")}
                </Button>
              )}
              <AboutMe key={me.name} me={me} act={act} focusAfter={focusTitle} />
              {!me.must_agree_again && (
                <details className="community-box">
                  <summary>{t("community.rules.title", "The rules")}</summary>
                  <Rules rules={me.rules} />
                </details>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
