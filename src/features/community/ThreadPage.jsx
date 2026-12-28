import React, { useCallback, useState } from "react";
import { Alert, Button, Skeleton } from "antd";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import Closed from "./Closed";
import Post from "./Post";
import Suspended from "./Suspended";
import WriteForm from "./WriteForm";
import { getThread, writeAnswer } from "./api";
import useCommunity from "./useCommunity";
import { HERE } from "./words";
import "./community.css";

/** /community/posts/:postId: one post with its answers, oldest first. */
export default function ThreadPage() {
  const { t } = useTranslation();
  const { postId } = useParams();
  const [gone, setGone] = useState(false);
  const read = useCallback(async () => {
    try {
      const thread = await getThread(postId);
      setGone(false);
      return thread;
    } catch (err) {
      if (err.status !== 404) throw err;
      setGone(true); // deleted, hidden, or between two people of whom one blocked the other
      return null;
    }
  }, [postId]);
  const { me, data, error, said, setSaid, load, act, titleRef } = useCommunity(read);
  const focusTitle = () => titleRef.current;

  const answer = async (text, video) => {
    await writeAnswer(postId, text, video);
    await load();
    setSaid(t("community.thread.sent", "Your answer is there."));
    titleRef.current?.focus();
  };
  const parts = {
    rules: me?.rules || [],
    act,
    onReported: (words) => act(async () => {}, words),
    focusAfter: focusTitle,
  };

  return (
    <div className="community-page">
      <p>
        <Link className="community-link" to={HERE}>
          {t("community.back", "Back to all posts")}
        </Link>
      </p>
      <h1 ref={titleRef} tabIndex={-1}>
        {t("community.thread.title", "A post and its answers")}
      </h1>
      <p role="status">{said}</p>
      {error && <Alert type="warning" showIcon message={error} action={<Button onClick={load}>{t("community.again", "Try again")}</Button>} />}
      {!me && !error && <Skeleton active />}
      {me && !me.name && <p>{t("community.thread.join", "Only members can read this. You can join on the page with all posts.")}</p>}
      {me?.name && gone && <p>{t("community.thread.gone", "This post is not here, or not for you to see.")}</p>}
      {me?.name && data && (
        <>
          <Post post={data.post} {...parts} open />
          <section>
            <h2>{t("community.thread.answers", { defaultValue: "Answers ({{n}})", n: data.post.answers })}</h2>
            {data.post.answers > data.answers.length && (
              <p>{t("community.thread.newest", { defaultValue: "These are the newest {{n}}.", n: data.answers.length })}</p>
            )}
            {data.answers.length === 0 && <p>{t("community.thread.none", "Nobody has answered yet.")}</p>}
            <ul className="community-plainlist">
              {data.answers.map((a) => (
                <li key={a.id}>
                  <Post post={a} {...parts} />
                </li>
              ))}
            </ul>
          </section>
          <Closed why={me.closed_because} />
          {me.suspended && <Suspended suspended={me.suspended} rules={me.rules} />}
          {me.must_agree_again && <p>{t("community.thread.again", "The rules have changed. Read them on the page with all posts before you answer.")}</p>}
          {me.may_write && !data.post.hidden && (
            <WriteForm
              label={t("community.write.answer", { defaultValue: "Write an answer to {{name}}", name: data.post.author.name })}
              sendText={t("community.write.sendAnswer", "Send the answer")}
              onSend={answer}
            />
          )}
        </>
      )}
    </div>
  );
}
