import React, { useId, useMemo, useState } from "react";
import { Button, Empty, Input, Segmented, Skeleton, Typography } from "antd";
import { SearchOutlined, SoundOutlined, StarFilled } from "@ant-design/icons";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { groupPhrases, searchPhrases } from "./useQuickPhrases";
import "./speakingForMe.css";

const FAVOURITES = "\u0000favourites"; // not a name a set can have

/**
 * Ready-made things to say. One tap speaks the phrase: the person chose it themselves, so it
 * needs no second step (unlike a machine suggestion). Works without a language model, so also
 * in private mode.
 *
 * `large` (Deaf-first WP9, flag phrase_board): large tiles, a search box, the person's
 * favourites first, and their sets as a row of buttons. Without it the board is as it was.
 *
 * @param {object} props
 * @param {boolean} props.search      with `large`: the search box (left out where room is short)
 * @param {string} props.action       what a tap does, for the name of each tile ("Say", "Show")
 * @param {React.ReactNode} props.icon  the icon on each tile
 * @param {string|null} props.notice  a line above the board (e.g. that this is the copy kept on
 *                                    the device)
 * @param {string|null} props.openWith  the set to show until the person chooses one (WP12: the
 *                                    set of the conversation's situation); the first otherwise
 */
export default function PhraseBoard({
  phrases = [],
  loading = false,
  onSpeak,
  disabled = false,
  manageLink = true,
  large = false,
  search = true,
  action,
  icon,
  notice = null,
  openWith = null,
}) {
  const { t } = useTranslation();
  const searchId = useId();
  const groups = useMemo(() => groupPhrases(phrases), [phrases]);
  const favourites = useMemo(() => phrases.filter((p) => p.favourite), [phrases]);
  const [chosen, setChosen] = useState(null);
  const [query, setQuery] = useState("");
  const say = action || t("speaking.say", "Say");

  if (loading) return <Skeleton active paragraph={{ rows: 2 }} />;

  const foot = manageLink && (
    <Typography.Text type="secondary" className="sfm-board-foot">
      {large ? null : <>{t("speaking.tapToSay", "Tap a phrase to say it.")}{" "}</>}
      <Link className="tm-text-link" to="/conversation/speaking">{t("speaking.editPhrases", "Add your own phrases")}</Link>
    </Typography.Text>
  );

  if (!large) {
    const current = groups.find((g) => g.key === chosen) || groups.find((g) => g.key === openWith) || groups[0];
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
                aria-label={`${say}: ${p.text}`}
              >
                {p.text}
              </Button>
            ))}
          </div>
        ) : (
          <Empty description={t("speaking.noPhrases", "No phrases yet")} />
        )}
        {foot}
      </div>
    );
  }

  const tabs = [
    ...(favourites.length > 0 ? [{ key: FAVOURITES, label: t("speaking.favourites", "Favourites"), items: favourites }] : []),
    ...groups.map((g) => ({ ...g, label: t(`speaking.set.${g.key}`, g.label) })),
  ];
  const current = tabs.find((tab) => tab.key === chosen) || tabs.find((tab) => tab.key === openWith) || tabs[0];
  const searching = Boolean(query.trim());
  const shown = searching ? searchPhrases(phrases, query) : current?.items || [];
  const found =
    shown.length === 0
      ? t("speaking.noneFound", "No phrase has these words.")
      : shown.length === 1
        ? t("speaking.oneFound", "1 phrase found")
        : `${shown.length} ${t("speaking.manyFound", "phrases found")}`;

  return (
    <div className="sfm-board sfm-board--large" role="region" aria-label={t("speaking.phrases", "Phrases")}>
      {notice && <p className="sfm-board-note" role="status">{notice}</p>}
      {search && phrases.length > 0 && (
        <div className="sfm-search">
          <label className="tm-visually-hidden" htmlFor={searchId}>{t("speaking.search", "Search your phrases")}</label>
          <Input
            id={searchId}
            size="large"
            allowClear
            value={query}
            maxLength={80}
            prefix={<SearchOutlined aria-hidden />}
            placeholder={t("speaking.searchShort", "Search phrases")}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      )}
      {searching ? (
        <p className="sfm-board-note" role="status">{found}</p>
      ) : (
        tabs.length > 1 && (
          <div className="sfm-tabs" role="group" aria-label={t("speaking.phraseSets", "Phrase sets")}>
            {tabs.map((tab) => (
              <Button
                key={tab.key}
                className="sfm-tab"
                type={tab.key === current?.key ? "primary" : "default"}
                aria-pressed={tab.key === current?.key}
                onClick={() => setChosen(tab.key)}
              >
                {tab.key === FAVOURITES && <StarFilled aria-hidden />} {tab.label}
              </Button>
            ))}
          </div>
        )
      )}
      {shown.length > 0 ? (
        <div className="sfm-tiles">
          {shown.map((p) => (
            <Button
              key={p.id}
              size="large"
              className="sfm-tile"
              icon={icon || <SoundOutlined aria-hidden />}
              disabled={disabled}
              onClick={() => onSpeak?.(p)}
            >
              <span>
                <span className="tm-visually-hidden">{say}: </span>
                {p.text}
              </span>
            </Button>
          ))}
        </div>
      ) : (
        !searching && <Empty description={t("speaking.noPhrases", "No phrases yet")} />
      )}
      {foot}
    </div>
  );
}
