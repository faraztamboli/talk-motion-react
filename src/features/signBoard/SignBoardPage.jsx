import React, { useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import { Alert, Avatar, Button, Card, Empty, Input, Popover, Progress, Result, Segmented, Skeleton, Space, Tag, Tooltip } from "antd";
import {
  CheckCircleFilled,
  ScissorOutlined,
  EyeOutlined,
  SearchOutlined,
  TeamOutlined,
  UndoOutlined,
  VideoCameraOutlined,
} from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import Example from "./Example";
import PeopleModal from "./PeopleModal";
import RecordDrawer from "./RecordDrawer";
import ClipDrawer from "./ClipDrawer";
import ReviewDrawer, { SET_NAMES } from "./ReviewDrawer";
import { SKIP_REASONS, filterRows, formatSpelling, initials, nextToRecord, tabCounts } from "./boardLogic";
import {
  useClaimBoardSignMutation,
  useGetSignBoardQuery,
  useReleaseBoardSignMutation,
  useSkipBoardSignMutation,
} from "./signBoardApi";
import { SIGN_SETS, loadSetIndex } from "../translator/avatar/signSets";
import "./signBoard.css";
import { useNotices } from "../../components/accessibility/notices";

const PAGE = 20;
const EXPERIMENTAL = SIGN_SETS.filter((s) => s.experimental).map((s) => s.id);

/** Which experimental sets have each word: { key: [set ids] }. */
function useReadyVersions() {
  const [ready, setReady] = useState({});
  useEffect(() => {
    let alive = true;
    Promise.all(EXPERIMENTAL.map((id) => loadSetIndex(id).then((keys) => [id, keys]))).then((pairs) => {
      if (!alive) return;
      const out = {};
      for (const [id, keys] of pairs) for (const key of keys) (out[key] = out[key] || []).push(id);
      setReady(out);
    });
    return () => {
      alive = false;
    };
  }, []);
  return ready;
}

function SkipButton({ row, onSkip }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [other, setOther] = useState("");
  const skip = (reason) => {
    setOpen(false);
    setOther("");
    onSkip(row, reason);
  };
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      trigger="click"
      placement="bottomRight"
      title={t("signBoard.skip.title", "Keep “{{word}}” spelled?", { word: row.label })}
      content={
        <div className="tm-board-skip">
          <span className="tm-board-skip-why">{t("signBoard.skip.why", "Why? (it moves to “Kept spelled”, and can be undone)")}</span>
          {SKIP_REASONS.map((r) => (
            <Button key={r.value} block onClick={() => skip(r.value)}>
              {t(`signBoard.skip.${r.label}`, r.label)}
            </Button>
          ))}
          <Space.Compact block>
            <Input
              value={other}
              onChange={(e) => setOther(e.target.value)}
              onPressEnter={() => other.trim() && skip(other.trim())}
              placeholder={t("signBoard.skip.other", "Another reason")}
              maxLength={200}
            />
            <Button disabled={!other.trim()} onClick={() => skip(other.trim())}>
              {t("signBoard.skip.ok", "OK")}
            </Button>
          </Space.Compact>
        </div>
      }
    >
      <Button type="text" className="tm-board-quiet">
        {t("signBoard.skip.button", "Keep spelled")}
      </Button>
    </Popover>
  );
}

SkipButton.propTypes = { row: PropTypes.object.isRequired, onSkip: PropTypes.func.isRequired };

function Who({ person, fallback }) {
  return (
    <Avatar size="small" src={person?.photo || undefined} className="tm-board-who">
      {initials(person?.name || fallback)}
    </Avatar>
  );
}

Who.propTypes = { person: PropTypes.object, fallback: PropTypes.string };

function BoardRow({ row, people, top, ready, onRecord, onReview, onClips, onSkip, onUndo }) {
  const { t } = useTranslation();
  const by = row.by ? people[row.by] || { name: row.by } : null;
  const versions = ready[row.key] || [];
  const takenByOther = row.status === "claimed" && !row.mine;
  const share = top > 0 ? Math.max(4, Math.round((row.seconds / top) * 100)) : 0;
  return (
    <Card className={`tm-board-row is-${row.status}${row.mine ? " is-mine" : ""}`} bordered={false}>
      <div className="tm-board-row-rank" aria-label={t("signBoard.row.rank", "Rank {{rank}}", { rank: row.rank })}>
        {row.status === "done" ? <CheckCircleFilled /> : row.rank}
      </div>
      <div className="tm-board-row-body">
        <div className="tm-board-row-head">
          <h3 className="tm-board-row-word">{row.label}</h3>
          {row.kind === "phrase" && <Tag color="purple">{t("signBoard.row.phrase", "Phrase")}</Tag>}
          {versions.length > 0 && row.status !== "done" && (
            <Tag color="green" icon={<EyeOutlined />}>
              {t("signBoard.row.ready", "Ready-made version to check")}
            </Tag>
          )}
          {row.clips > 0 && row.status !== "done" && (
            <Tag color="blue" icon={<ScissorOutlined />}>
              {t("signBoard.row.inSigned", "Signed in our videos")}
            </Tag>
          )}
        </div>
        <div className="tm-board-row-impact">
          {row.status === "done" ? (
            <span>
              {t("signBoard.row.saves", "Saves {{time}} of spelling", { time: formatSpelling(row.seconds) })} ·{" "}
              {row.videos === 1 ? t("signBoard.row.inVideo", "in 1 video") : t("signBoard.row.inVideos", "in {{count}} videos", { count: row.videos })}
            </span>
          ) : (
            <>
              <span>
                {t("signBoard.row.spelled", "Spelled {{uses}} in {{videos}}: about {{time}} of spelling", {
                  uses: row.uses === 1 ? t("signBoard.row.once", "once") : t("signBoard.row.times", "{{n}} times", { n: row.uses }),
                  videos: row.videos === 1 ? t("signBoard.row.oneVideo", "1 video") : t("signBoard.row.videos", "{{n}} videos", { n: row.videos }),
                  time: formatSpelling(row.seconds),
                })}
              </span>
              <Progress percent={share} showInfo={false} size="small" status="normal" strokeColor="#f59e0b" className="tm-board-row-bar" aria-hidden />
            </>
          )}
        </div>
        {row.examples?.[0] && <Example example={row.examples[0]} words={row.words} />}
        {row.status !== "todo" && by && (
          <div className="tm-board-row-status">
            <Who person={by} fallback={row.by} />
            {row.status === "claimed" &&
              (row.mine
                ? t("signBoard.row.youRecording", "You're recording this")
                : t("signBoard.row.recording", "{{name}} is recording this", { name: by.name }))}
            {row.status === "skipped" &&
              t("signBoard.row.skipped", "{{name}} kept it spelled: {{why}}", { name: by.name, why: row.detail || "—" })}
            {row.status === "done" &&
              (String(row.detail || "").startsWith("approved:")
                ? t("signBoard.row.approved", "{{name}} chose the {{set}} version", {
                    name: by.name,
                    set: SET_NAMES[row.detail.split(":")[1]]?.name?.toLowerCase() || row.detail.split(":")[1],
                  })
                : String(row.detail || "").startsWith("video:")
                  ? t("signBoard.row.fromVideoBy", "{{name}} took it from one of our signed videos", { name: by.name })
                  : t("signBoard.row.recorded", "Recorded by {{name}}", { name: by.name }))}
          </div>
        )}
      </div>
      <div className="tm-board-row-actions">
        {(row.status === "todo" || row.mine) && row.status !== "done" && row.status !== "skipped" && (
          <>
            <Button type="primary" size="large" icon={<VideoCameraOutlined />} onClick={() => onRecord(row)}>
              {t("signBoard.row.record", "Record")}
            </Button>
            {row.clips > 0 && (
              <Button size="large" icon={<ScissorOutlined />} onClick={() => onClips(row)}>
                {t("signBoard.row.fromVideo", "Take it from a video ({{n}})", { n: row.clips })}
              </Button>
            )}
            {versions.length > 0 && (
              <Button size="large" icon={<EyeOutlined />} onClick={() => onReview(row, versions)}>
                {t("signBoard.row.check", "Check ready-made")}
              </Button>
            )}
            <SkipButton row={row} onSkip={onSkip} />
          </>
        )}
        {takenByOther && !row.can_undo && (
          <Tooltip title={t("signBoard.row.takenHint", "Pick another word, or ask them. A claim lapses after a week.")}>
            <Button size="large" disabled>
              {t("signBoard.row.taken", "Being recorded")}
            </Button>
          </Tooltip>
        )}
        {row.can_undo && (
          <Button type="text" icon={<UndoOutlined />} onClick={() => onUndo(row)} className="tm-board-quiet">
            {row.status === "claimed"
              ? row.mine
                ? t("signBoard.row.letGo", "Let someone else do it")
                : t("signBoard.row.free", "Free it up")
              : t("signBoard.row.undoSkip", "Put back on the list")}
          </Button>
        )}
      </div>
    </Card>
  );
}

BoardRow.propTypes = {
  row: PropTypes.object.isRequired,
  people: PropTypes.object.isRequired,
  top: PropTypes.number.isRequired,
  ready: PropTypes.object.isRequired,
  onRecord: PropTypes.func.isRequired,
  onReview: PropTypes.func.isRequired,
  onClips: PropTypes.func.isRequired,
  onSkip: PropTypes.func.isRequired,
  onUndo: PropTypes.func.isRequired,
};

function Stat({ value, label, children }) {
  return (
    <div className="tm-board-stat">
      <span className="tm-board-stat-value">{value}</span>
      <span className="tm-board-stat-label">{label}</span>
      {children}
    </div>
  );
}

Stat.propTypes = { value: PropTypes.node, label: PropTypes.node, children: PropTypes.node };

/**
 * "Signs to record": the words the avatar spells letter by letter in our captioned videos, most
 * spelling first. Experts record a sign (or approve a ready-made one), and the avatar uses it in
 * every video at once. Refreshes every 30 s, so people see each other's progress.
 */
export default function SignBoardPage() {
  const { t } = useTranslation();
  const { data, error, isLoading, refetch } = useGetSignBoardQuery(undefined, { pollingInterval: 30000 });
  const [claim] = useClaimBoardSignMutation();
  const [release] = useReleaseBoardSignMutation();
  const [skip] = useSkipBoardSignMutation();
  const [tab, setTab] = useState("todo");
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [recording, setRecording] = useState(null);
  const [reviewing, setReviewing] = useState(null); // { row, sets }
  const [cutting, setCutting] = useState(null); // a row, while taking its sign from a video
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [messageApi, holder] = useNotices();
  const ready = useReadyVersions();

  const rows = data?.rows || [];
  const people = data?.people || {};
  const counts = useMemo(() => tabCounts(rows), [rows]);
  const visible = useMemo(() => filterRows(rows, tab, query), [rows, tab, query]);
  const top = useMemo(() => Math.max(0, ...rows.filter((r) => r.status !== "done").map((r) => r.seconds)), [rows]);
  useEffect(() => setShown(PAGE), [tab, query]);

  /** Claims a word for this person; false (with a message) when someone else has it. */
  const claimFor = async (row) => {
    if (row.status === "claimed" && row.mine) return true;
    const res = await claim(row.key);
    if (!res.error) return true;
    const name = res.error.by ? people[res.error.by]?.name || res.error.by : null;
    messageApi.warning(
      res.error.code === "taken" && name
        ? t("signBoard.claim.taken", "{{name}} is already recording “{{word}}”. Pick another word.", { name, word: row.label })
        : res.error.message
    );
    return false;
  };
  const startCutting = async (row) => {
    if (await claimFor(row)) setCutting(row);
  };
  const startRecording = async (row) => {
    setReviewing(null);
    setCutting(null);
    if (!(row.status === "claimed" && row.mine)) {
      const res = await claim(row.key);
      if (res.error) {
        const name = res.error.by ? people[res.error.by]?.name || res.error.by : null;
        messageApi.warning(
          res.error.code === "taken" && name
            ? t("signBoard.claim.taken", "{{name}} is already recording “{{word}}”. Pick another word.", { name, word: row.label })
            : res.error.message
        );
        return;
      }
    }
    setRecording(row);
  };
  const onSkip = async (row, reason) => {
    const res = await skip({ key: row.key, reason });
    if (res.error) messageApi.error(res.error.message);
    else messageApi.success(t("signBoard.skip.done", "“{{word}}” stays spelled. Find it under “Kept spelled”.", { word: row.label }));
  };
  const onUndo = async (row) => {
    const res = await release(row.key);
    if (res.error) messageApi.error(res.error.message);
  };
  const next = recording ? nextToRecord(rows, recording.key) : null;

  if (error) {
    const notAllowed = error.code === "not_allowed";
    return (
      <Result
        status={notAllowed ? "403" : "warning"}
        title={notAllowed ? t("signBoard.notAllowed", "This page is for TalkMotion's sign experts") : t("signBoard.failed", "The list couldn't be loaded")}
        subTitle={notAllowed ? t("signBoard.notAllowedHint", "Ask a TalkMotion admin to add you if you'd like to help record signs.") : error.message}
        extra={!notAllowed && <Button onClick={refetch}>{t("common.tryAgain", "Try again")}</Button>}
      />
    );
  }

  const summary = data?.summary;
  const isAdmin = data?.me?.role === "admin";

  return (
    <div className="tm-board">
      {holder}
      <header className="tm-board-header">
        <div>
          <h1>{t("signBoard.title", "Signs to record")}</h1>
          <p className="tm-board-intro">
            {t(
              "signBoard.intro",
              "When the avatar doesn't know a sign, it spells the word letter by letter, which is slow to watch. These are the words it spells most in our videos. Each sign you add helps every video at once."
            )}
          </p>
        </div>
        {isAdmin && (
          <Button icon={<TeamOutlined />} size="large" onClick={() => setPeopleOpen(true)}>
            {t("signBoard.people.button", "People")}
          </Button>
        )}
      </header>

      {isLoading || !summary ? (
        <Skeleton active paragraph={{ rows: 2 }} />
      ) : (
        <section className="tm-board-stats" aria-label={t("signBoard.stats.aria", "Progress")}>
          <Stat
            value={`${Math.round(summary.signed_share * 100)}%`}
            label={t("signBoard.stats.signed", "of words in {{videos}} videos are signed, not spelled", { videos: summary.videos })}
          >
            <Progress percent={Math.round(summary.signed_share * 100)} showInfo={false} strokeColor="#16a34a" />
          </Stat>
          <Stat value={formatSpelling(summary.spelling_seconds)} label={t("signBoard.stats.spelling", "of spelling left in those videos")} />
          <Stat
            value={summary.done}
            label={
              summary.done
                ? t("signBoard.stats.added", "signs added here, saving {{time}} of spelling", { time: formatSpelling(summary.saved_seconds) })
                : t("signBoard.stats.addedNone", "signs added here so far. Yours could be the first!")
            }
          />
        </section>
      )}

      <div className="tm-board-tools">
        <Segmented
          size="large"
          value={tab}
          onChange={setTab}
          options={[
            { value: "todo", label: t("signBoard.tabs.todo", "To record ({{n}})", { n: counts.todo }) },
            { value: "mine", label: t("signBoard.tabs.mine", "I'm recording ({{n}})", { n: counts.mine }) },
            { value: "done", label: t("signBoard.tabs.done", "Added ({{n}})", { n: counts.done }) },
            { value: "skipped", label: t("signBoard.tabs.skipped", "Kept spelled ({{n}})", { n: counts.skipped }) },
          ]}
        />
        <Input
          allowClear
          size="large"
          prefix={<SearchOutlined />}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("signBoard.search", "Find a word")}
          aria-label={t("signBoard.search", "Find a word")}
          className="tm-board-search"
        />
      </div>

      {isLoading ? (
        <Skeleton active paragraph={{ rows: 8 }} />
      ) : visible.length === 0 ? (
        <Empty
          className="tm-board-empty"
          description={
            query
              ? t("signBoard.empty.search", "No word here matches “{{q}}”.", { q: query })
              : {
                  todo: t("signBoard.empty.todo", "Nothing left to record. Wonderful!"),
                  mine: t("signBoard.empty.mine", "You're not recording anything yet. Press Record on a word in “To record”."),
                  done: t("signBoard.empty.done", "No signs added here yet."),
                  skipped: t("signBoard.empty.skipped", "No words are kept spelled."),
                }[tab]
          }
        />
      ) : (
        <div className="tm-board-list">
          {tab === "todo" && !query && (
            <Alert
              type="success"
              showIcon
              className="tm-board-tip"
              message={t("signBoard.tip", "Start at the top: those words save the most spelling. A green tag means a ready-made sign exists. Check it first, it's quicker than recording.")}
            />
          )}
          {visible.slice(0, shown).map((row) => (
            <BoardRow
              key={row.key}
              row={row}
              people={people}
              top={top}
              ready={ready}
              onRecord={startRecording}
              onReview={(r, sets) => setReviewing({ row: r, sets })}
              onClips={startCutting}
              onSkip={onSkip}
              onUndo={onUndo}
            />
          ))}
          {visible.length > shown && (
            <Button size="large" block onClick={() => setShown((n) => n + PAGE)} className="tm-board-more">
              {t("signBoard.more", "Show more ({{n}} left)", { n: visible.length - shown })}
            </Button>
          )}
        </div>
      )}

      <RecordDrawer
        row={recording}
        open={Boolean(recording)}
        onClose={() => setRecording(null)}
        onNext={next ? () => startRecording(next) : undefined}
        nextLabel={next ? t("signBoard.record.nextWord", "Next: “{{word}}”", { word: next.label }) : undefined}
      />
      <ClipDrawer
        row={cutting}
        open={Boolean(cutting)}
        onClose={() => setCutting(null)}
        onNext={cutting && nextToRecord(rows, cutting.key) ? () => startRecording(nextToRecord(rows, cutting.key)) : undefined}
        nextLabel={cutting && nextToRecord(rows, cutting.key) ? t("signBoard.record.nextWord", "Next: “{{word}}”", { word: nextToRecord(rows, cutting.key).label }) : undefined}
      />
      <ReviewDrawer
        row={reviewing?.row || null}
        sets={reviewing?.sets || []}
        open={Boolean(reviewing)}
        onClose={() => setReviewing(null)}
        onRecord={() => startRecording(reviewing.row)}
      />
      {isAdmin && <PeopleModal open={peopleOpen} onClose={() => setPeopleOpen(false)} me={data?.me?.username} />}
    </div>
  );
}
