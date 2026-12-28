import React, { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Button, Skeleton } from "antd";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import AccessibleConfirm from "../../components/accessibility/AccessibleConfirm";
import { getWord, removeVariant } from "./api";
import LibraryVideos from "./LibraryVideos";
import ReportSign from "./ReportSign";
import SignVideo from "./SignVideo";
import { HERE, day, useReason } from "./words";
import "./signDictionary.css";

/** /learn/dictionary/:wordId: every meaning of a word, each way to sign it, and its checked recordings. */
export default function WordPage() {
  const { t } = useTranslation();
  const reason = useReason();
  const { wordId } = useParams();
  const [word, setWord] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(() => {
    setError(null);
    return getWord(wordId)
      .then(setWord)
      .catch((err) => setError(reason(err)));
  }, [wordId, reason]);
  useEffect(() => {
    setWord(null);
    load();
  }, [load]);

  const heading = useRef(null);
  const navigate = useNavigate();
  /** A mistake. With the last way to sign it the word goes too, and then the list is where to be. */
  const remove = async (variant) => {
    setError(null);
    try {
      await removeVariant(variant.id);
      const ways = word.meanings.reduce((n, m) => n + m.variants.length, 0);
      if (ways > 1) await load();
      else navigate(HERE);
    } catch (err) {
      setError(reason(err));
    }
  };
  const removeText = t("signs.remove", "Remove this way to sign it");

  const none = word && word.meanings.every((m) => m.variants.every((v) => v.recordings.length === 0));
  return (
    <div className="signs-page">
      <p>
        <Link to={HERE}>{t("signs.back", "Back to the dictionary")}</Link>
      </p>
      {error && <Alert type="warning" showIcon message={error} action={<Button onClick={load}>{t("signs.again", "Try again")}</Button>} />}
      {!word && !error && <Skeleton active />}
      {word && (
        <>
          <h1 ref={heading} tabIndex={-1}>
            {word.word}
          </h1>
          {word.meanings.map((m) => (
            <section key={m.id} className="signs-meaning">
              <h2>{m.meaning}</h2>
              {m.variants.map((v) => {
                const about = { word: word.word, meaning: m.meaning, variant: v.name };
                const title = `${word.word}: ${m.meaning} (${v.name})`;
                return (
                  <div key={v.id}>
                    <h3>{v.region ? `${v.name} (${v.region})` : v.name}</h3>
                    {v.recordings.length === 0 && <p>{t("signs.noneChecked", "No checked recording yet")}</p>}
                    <ul className="signs-videos">
                      {v.recordings.map((r, i) => (
                        <li key={r.id}>
                          <SignVideo
                            url={r.video_url}
                            label={t("signs.video", {
                              defaultValue: "Sign for {{word}}: {{meaning}}. {{variant}}, recording {{n}}",
                              ...about,
                              n: i + 1,
                            })}
                          />
                          <p>{t("signs.checkedOn", { defaultValue: "Checked by a sign reviewer on {{day}}.", day: day(r.checked_at) })}</p>
                          {r.credit && <p>{t("signs.credit", { defaultValue: "Signed by {{name}}", name: r.credit })}</p>}
                          <ReportSign recordingId={r.id} word={word.word} />
                        </li>
                      ))}
                    </ul>
                    <Link
                      to={`${HERE}/mine?variant=${v.id}&for=${encodeURIComponent(title)}`}
                      aria-label={t("signs.offerFor", { defaultValue: "Offer a recording of yours for {{title}}", title })}
                    >
                      {t("signs.offer", "Offer a recording of yours")}
                    </Link>
                    {v.removable && (
                      <div className="signs-actions">
                        <AccessibleConfirm
                          title={t("signs.removeAsk", { defaultValue: "Remove “{{title}}”?", title })}
                          description={t("signs.removeWhat", "Use this for something that was typed wrong. Nobody has offered a recording for it.")}
                          okText={t("signs.removeYes", "Remove it")}
                          onConfirm={() => remove(v)}
                          focusAfter={() => heading.current}
                        >
                          <Button danger aria-label={`${removeText}: ${title}`}>
                            {removeText}
                          </Button>
                        </AccessibleConfirm>
                      </div>
                    )}
                  </div>
                );
              })}
            </section>
          ))}
          {none && <LibraryVideos word={word.word} />}
        </>
      )}
    </div>
  );
}
