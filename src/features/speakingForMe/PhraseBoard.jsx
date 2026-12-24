import React, { useMemo, useState } from "react";
import { Button, Empty, Segmented, Skeleton, Typography } from "antd";
import { SoundOutlined } from "@ant-design/icons";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { groupPhrases } from "./useQuickPhrases";
import "./speakingForMe.css";

/**
 * Ready-made things to say. One tap speaks the phrase: the person chose it themselves, so it
 * needs no second step (unlike a machine suggestion). Works without a language model, so also
 * in private mode.
 */
export default function PhraseBoard({ phrases = [], loading = false, onSpeak, disabled = false, manageLink = true }) {
  const { t } = useTranslation();
  const groups = useMemo(() => groupPhrases(phrases), [phrases]);
  const [chosen, setChosen] = useState(null);
  const current = groups.find((g) => g.key === chosen) || groups[0];

  if (loading) return <Skeleton active paragraph={{ rows: 2 }} />;

  return (
    <div className="sfm-board" role="region" aria-label={t("speaking.phrases", "Phrases")}>
      {groups.length > 1 && (
        <Segmented
          className="sfm-sets"
          value={current?.key}
          onChange={setChosen}
          options={groups.map((g) => ({ value: g.key, label: t(`speaking.set.${g.key}`, g.label) }))}
          aria-label={t("speaking.phraseSets", "Phrase sets")}
        />
      )}
      {current ? (
        <div className="sfm-phrases">
          {current.items.map((p) => (
            <Button
              key={p.id}
              size="large"
              className="sfm-phrase"
              icon={<SoundOutlined aria-hidden />}
              disabled={disabled}
              onClick={() => onSpeak?.(p)}
              aria-label={`${t("speaking.say", "Say")}: ${p.text}`}
            >
              {p.text}
            </Button>
          ))}
        </div>
      ) : (
        <Empty description={t("speaking.noPhrases", "No phrases yet")} />
      )}
      {manageLink && (
        <Typography.Text type="secondary" className="sfm-board-foot">
          {t("speaking.tapToSay", "Tap a phrase to say it.")}{" "}
          <Link className="tm-text-link" to="/conversation/speaking">{t("speaking.editPhrases", "Add your own phrases")}</Link>
        </Typography.Text>
      )}
    </div>
  );
}
