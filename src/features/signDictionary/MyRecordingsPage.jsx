import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import PropTypes from "prop-types";
import { Alert, Button, Skeleton } from "antd";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import AccessibleConfirm from "../../components/accessibility/AccessibleConfirm";
import { useFlag, useFlagsReady } from "../../hooks/useFlag";
import NotFound from "../../pages/Errors/404Error";
import {
  answerPermission,
  contribute,
  getPermissions,
  listMine,
  listOwnVideos,
  replaceVideo,
  submitRecording,
  withdrawRecording,
} from "./api";
import SignVideo from "./SignVideo";
import { HERE, useReason } from "./words";
import "./signDictionary.css";

/** One of the person's own sign videos, seen before it is used, and the statement about who is in it. */
function ChooseVideo({ videos, statement, chosen, setChosen, sure, setSure }) {
  const { t } = useTranslation();
  const video = videos.find((v) => String(v.id) === chosen);
  return (
    <>
      <label className="signs-field">
        {t("signs.mine.which", "Which of your videos?")}
        <select
          className="signs-select"
          value={chosen}
          onChange={(e) => {
            setChosen(e.target.value);
            setSure(false); // the statement was about the other video
          }}
        >
          <option value="">{t("signs.mine.choose", "Choose a video")}</option>
          {videos.map((v) => (
            <option key={v.id} value={String(v.id)}>{`${v.concept} (${v.id})`}</option>
          ))}
        </select>
      </label>
      {video && (
        <SignVideo
          url={video.url}
          label={t("signs.mine.chosen", { defaultValue: "The video you chose: {{concept}}", concept: video.concept })}
        />
      )}
      <label className="signs-check">
        <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />
        <span>{statement}</span>
      </label>
    </>
  );
}

ChooseVideo.propTypes = {
  videos: PropTypes.array.isRequired,
  statement: PropTypes.string.isRequired,
  chosen: PropTypes.string.isRequired,
  setChosen: PropTypes.func.isRequired,
  sure: PropTypes.bool.isRequired,
  setSure: PropTypes.func.isRequired,
};

/** Each use by itself, in the words the server sent. Nothing is ticked beforehand. */
function Uses({ asked, answers, onAnswer, busy, onlyNo = false }) {
  const { t } = useTranslation();
  // A use that is not asked for is left out, unless this person once said yes: that can always be taken back.
  const items = asked.items.filter((p) => (p.open && !onlyNo) || answers[p.key]);
  if (!items.length) return <p>{t("signs.mine.nothingAllowed", "You allow nothing with this recording.")}</p>;
  const training = asked.items.some((p) => p.key === "training" && p.open);
  return (
    <fieldset className="signs-choices">
      <legend>{t("signs.mine.uses", "What do you allow? Each is a separate question.")}</legend>
      {items.map((p) => (
        <label key={p.key} className="signs-check">
          <input
            type="checkbox"
            checked={Boolean(answers[p.key])}
            disabled={Boolean(busy)}
            onChange={(e) => onAnswer(p.key, e.target.checked)}
          />
          <span>{p.text}</span>
        </label>
      ))}
      {!answers.dictionary && (
        <p>
          {t(
            "signs.mine.alsoLibrary",
            "Without a yes to the dictionary, TalkMotion also stops showing this video in its video library and in the lessons, if it is there now."
          )}
        </p>
      )}
      {!training && (
        <p>
          {t(
            "signs.mine.noTraining",
            "Recordings offered here are not used to train computer programs. If TalkMotion ever wants to do that, it will be a question of its own, and no answer means no."
          )}
        </p>
      )}
    </fieldset>
  );
}

Uses.propTypes = {
  asked: PropTypes.object.isRequired,
  answers: PropTypes.object.isRequired,
  onAnswer: PropTypes.func.isRequired,
  busy: PropTypes.string,
  onlyNo: PropTypes.bool,
};

/** A new recording for one way to sign one meaning. Saving shows it to nobody. */
function Offer({ variant, title, asked, videos, onDone }) {
  const { t } = useTranslation();
  const reason = useReason();
  const [chosen, setChosen] = useState("");
  const [sure, setSure] = useState(false);
  const [answers, setAnswers] = useState({ dictionary: false, attribution: false, training: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await contribute({ variant_id: variant, video_id: Number(chosen), statement: true, permissions: answers, wording: asked.wording });
    } catch (err) {
      setError(reason(err));
      setBusy(false);
      return;
    }
    onDone();
  };
  return (
    <section className="signs-box">
      <h2>{t("signs.mine.offerFor", { defaultValue: "Offer a recording for {{title}}", title })}</h2>
      {videos.length === 0 ? (
        <p>{t("signs.mine.noVideos", "You have no sign videos in TalkMotion that can be offered yet.")}</p>
      ) : (
        <form onSubmit={save}>
          <ChooseVideo {...{ videos, chosen, setChosen, sure, setSure }} statement={asked.statement} />
          <Uses asked={asked} answers={answers} onAnswer={(key, yes) => setAnswers({ ...answers, [key]: yes })} />
          {error && (
            <p role="alert" className="signs-error">
              {error}
            </p>
          )}
          <Button type="primary" htmlType="submit" loading={busy} disabled={!chosen || !sure}>
            {t("signs.mine.save", "Save (nobody sees it yet)")}
          </Button>
        </form>
      )}
    </section>
  );
}

Offer.propTypes = {
  variant: PropTypes.string.isRequired,
  title: PropTypes.string.isRequired,
  asked: PropTypes.object.isRequired,
  videos: PropTypes.array.isRequired,
  onDone: PropTypes.func.isRequired,
};

function useStateWords() {
  const { t } = useTranslation();
  return (item) => {
    if (item.video_gone && item.status !== "withdrawn") {
      return t("signs.state.gone", "Not shown: this video is no longer among your sign videos in TalkMotion.");
    }
    if (item.held) {
      return t("signs.state.held", "Out of the dictionary for now: somebody reported that it should not be here. Another sign reviewer looks at it first.");
    }
    if (item.status === "draft") return t("signs.state.draft", "Not sent to be checked. Nobody else sees it.");
    if (item.status === "returned") return t("signs.state.returned", "Sent back by a sign reviewer. It is not in the dictionary.");
    if (item.status === "withdrawn") return t("signs.state.withdrawn", "Taken back. The dictionary does not use it any more.");
    if (item.status === "in_review") {
      return item.permissions.dictionary
        ? t("signs.state.inReview", "Waiting for a sign reviewer. It is not in the dictionary yet.")
        : t("signs.state.inReviewNot", "Not being checked: you do not allow it to be shown.");
    }
    return item.shown
      ? t("signs.state.shown", "Checked, and shown in the dictionary.")
      : t("signs.state.notShown", "Checked, but not shown: you do not allow it.");
  };
}

/** One recording: where it stands, what is allowed, and the ways to change or end that. */
function Recording({ item, asked, videos, onChange, afterWithdraw, onlyNo }) {
  const { t } = useTranslation();
  const reason = useReason();
  const stateWords = useStateWords();
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [said, setSaid] = useState("");
  const [other, setOther] = useState(false);
  const [chosen, setChosen] = useState("");
  const [sure, setSure] = useState(false);
  const name = `${item.word}: ${item.meaning} (${item.variant})`;
  const named = (what) => `${what}. ${name}`;
  const canSend = !onlyNo && !item.video_gone && (item.status === "draft" || item.status === "returned");

  const run = async (what, work, done) => {
    setBusy(what);
    setError(null);
    setSaid("");
    try {
      onChange(await work());
      setSaid(done);
      return true;
    } catch (err) {
      setError(reason(err));
      return false;
    } finally {
      setBusy(null);
    }
  };
  const answer = (key, yes) =>
    run(
      key,
      () => answerPermission(item.id, key, yes, asked.wording),
      yes ? t("signs.mine.allowed", "Saved: allowed.") : t("signs.mine.notAllowed", "Saved: not allowed any more.")
    );
  const change = async (e) => {
    e.preventDefault();
    const done = t("signs.mine.replaced", "Changed. Answer the questions for this video, then send it to be checked.");
    if (!(await run("video", () => replaceVideo(item.id, Number(chosen)), done))) return;
    setOther(false);
    setChosen("");
    setSure(false);
  };

  return (
    <li className="signs-box">
      <h2>{name}</h2>
      <p>
        <strong>{stateWords(item)}</strong>
      </p>
      {item.note && <p>{t("signs.mine.note", { defaultValue: "The reviewer wrote: {{note}}", note: item.note })}</p>}
      {item.video_url && !item.video_gone && <SignVideo url={item.video_url} label={t("signs.mine.video", { defaultValue: "Your recording for {{name}}", name })} />}
      {item.status !== "withdrawn" && (
        <>
          <Uses asked={asked} answers={item.permissions} busy={busy} onAnswer={answer} onlyNo={onlyNo} />
          {canSend && !item.permissions.dictionary && (
            <p>{t("signs.mine.needYes", "It can be checked once you allow it to be shown in the dictionary.")}</p>
          )}
          <div className="signs-actions">
            {canSend && (
              <Button
                type="primary"
                loading={busy === "submit"}
                disabled={!item.permissions.dictionary}
                aria-label={named(t("signs.mine.submit", "Send it to be checked"))}
                onClick={() => run("submit", () => submitRecording(item.id), t("signs.mine.submitted", "Sent to be checked."))}
              >
                {t("signs.mine.submit", "Send it to be checked")}
              </Button>
            )}
            {videos.length > 0 && (
              <Button aria-expanded={other} aria-label={named(t("signs.mine.other", "Use another video"))} onClick={() => setOther(!other)}>
                {t("signs.mine.other", "Use another video")}
              </Button>
            )}
            <AccessibleConfirm
              title={t("signs.mine.withdrawAsk", "Take this recording back?")}
              description={t(
                "signs.mine.withdrawWhat",
                "It leaves the dictionary now, and it is not shown there or in the lessons any more. Your video itself stays where it is, and sign models that use it keep it."
              )}
              okText={t("signs.mine.withdraw", "Take it back")}
              onConfirm={() => run("withdraw", () => withdrawRecording(item.id), t("signs.mine.withdrawn", "Taken back."))}
              focusAfter={afterWithdraw}
            >
              <Button danger aria-label={named(t("signs.mine.withdraw", "Take it back"))}>
                {t("signs.mine.withdraw", "Take it back")}
              </Button>
            </AccessibleConfirm>
          </div>
          {other && (
            <form onSubmit={change}>
              <ChooseVideo {...{ videos, chosen, setChosen, sure, setSure }} statement={asked.statement} />
              <Button htmlType="submit" loading={busy === "video"} disabled={!chosen || !sure}>
                {t("signs.mine.useThis", "Use this video")}
              </Button>
            </form>
          )}
        </>
      )}
      <p role="status">{said}</p>
      {error && (
        <p role="alert" className="signs-error">
          {error}
        </p>
      )}
    </li>
  );
}

Recording.propTypes = {
  item: PropTypes.object.isRequired,
  asked: PropTypes.object.isRequired,
  videos: PropTypes.array.isRequired,
  onChange: PropTypes.func.isRequired,
  afterWithdraw: PropTypes.func.isRequired,
  onlyNo: PropTypes.bool.isRequired,
};

/**
 * /learn/dictionary/mine: what a person has offered to the dictionary, and what they allow (WP18).
 * Without the flag the page is there for who has offered something, to say no and to take back;
 * for anybody else there is no such page.
 */
export default function MyRecordingsPage() {
  const { t } = useTranslation();
  const reason = useReason();
  const [params, setParams] = useSearchParams();
  const flag = useFlag("sign_dictionary");
  const ready = useFlagsReady();
  const variant = flag ? params.get("variant") : null;
  const [data, setData] = useState(null); // { asked, mine, videos }; videos null: they cannot be read
  const [error, setError] = useState(null);
  const [none, setNone] = useState(false);
  const [saved, setSaved] = useState(false);
  const titleRef = useRef(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      // The videos come from an older part of TalkMotion. Without it a person can still take everything back.
      const [asked, mine, videos] = await Promise.all([getPermissions(), listMine(), flag ? listOwnVideos().catch(() => null) : []]);
      setData({ asked, mine, videos });
    } catch (err) {
      if (!flag && err.status === 404) setNone(true);
      else setError(reason(err));
    }
  }, [reason, flag]);
  useEffect(() => {
    if (ready) load();
  }, [load, ready]);

  const done = async () => {
    setSaved(true);
    setParams({}, { replace: true });
    await load();
    titleRef.current?.focus();
  };
  const changed = (now) => setData((d) => ({ ...d, mine: d.mine.map((m) => (m.id === now.id ? now : m)) }));

  if (none) return <NotFound />;
  return (
    <div className="signs-page">
      {flag && <p>
        <Link to={HERE}>{t("signs.back", "Back to the dictionary")}</Link>
      </p>}
      <h1 ref={titleRef} tabIndex={-1}>
        {t("signs.mine.title", "My sign recordings")}
      </h1>
      <p>
        {t(
          "signs.mine.intro",
          "Videos of you that you offer to the sign dictionary. You decide about each use, for each recording, and you can change your mind at any time."
        )}
      </p>
      {ready && !flag && (
        <p>
          {t(
            "signs.mine.switchedOff",
            "The sign dictionary is not switched on for your account now. You can still say no here, and take your recordings back. Nothing new can be allowed or sent."
          )}
        </p>
      )}
      {error && <Alert type="warning" showIcon message={error} action={<Button onClick={load}>{t("signs.again", "Try again")}</Button>} />}
      {data && !data.videos && (
        <Alert
          type="warning"
          showIcon
          message={t("signs.mine.videosFailed", "Your videos cannot be read right now, so you cannot choose one.")}
          action={<Button onClick={load}>{t("signs.again", "Try again")}</Button>}
        />
      )}
      {!data && !error && <Skeleton active />}
      <p role="status">{saved ? t("signs.mine.saved", "Saved. Send it to be checked when you are ready.") : ""}</p>
      {data && (
        <>
          {variant && data.videos && (
            <Offer key={variant} variant={variant} title={params.get("for") || ""} asked={data.asked} videos={data.videos} onDone={done} />
          )}
          {data.mine.length === 0 && !variant && (
            <p>
              {t(
                "signs.mine.none",
                "You have not offered a recording yet. Find a word in the dictionary and choose “Offer a recording of yours”."
              )}
            </p>
          )}
          <ul className="signs-plainlist">
            {data.mine.map((item) => (
              <Recording
                key={item.id}
                item={item}
                asked={data.asked}
                videos={data.videos || []}
                onChange={changed}
                afterWithdraw={() => titleRef.current}
                onlyNo={!flag}
              />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
