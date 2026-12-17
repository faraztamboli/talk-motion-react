import React, { useEffect, useState } from "react";
import PropTypes from "prop-types";
import { Alert, Button, Drawer, Empty, Result, Space, Spin } from "antd";
import { CheckOutlined, VideoCameraOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import BoardAvatar from "./BoardAvatar";
import { useApproveBoardSignMutation } from "./signBoardApi";
import { prepareSignSet, setSign } from "../translator/avatar/signSets";
import { useNotices } from "../../components/accessibility/notices";

export const SET_NAMES = {
  "motion-capture": { name: "Motion capture", credit: "Sign Language Mocap Archive, Studio Galt (CC0)" },
  phone: { name: "Phone recording", credit: "PopSign ASL v1.0, Georgia Tech and DPAN (CC BY 4.0)" },
};

/**
 * Check the ready-made versions of a word (from the experimental sign sets) on the avatar, and
 * either use one as the avatar's sign or record our own instead.
 */
export default function ReviewDrawer({ row, sets, open, onClose, onRecord }) {
  const { t } = useTranslation();
  const [versions, setVersions] = useState(null); // [{ set, item }] once loaded
  const [approve, approveState] = useApproveBoardSignMutation();
  const [approved, setApproved] = useState(null);
  const [messageApi, holder] = useNotices();

  useEffect(() => {
    let alive = true;
    setVersions(null);
    setApproved(null);
    if (!row || !open) return undefined;
    (async () => {
      const found = [];
      for (const set of sets) {
        await prepareSignSet(set, [row.label], { letters: false });
        const pose = setSign(set, row.key);
        if (pose?.frames?.length) {
          found.push({ set, item: { word: row.label, label: row.label, concept: row.key, frames: pose.frames, fps: pose.fps, mirrored: pose.mirrored, fingerspelled: false } });
        }
      }
      if (alive) setVersions(found);
    })();
    return () => {
      alive = false;
    };
  }, [row?.key, open, sets.join(",")]);

  if (!row) return null;

  const use = async (version) => {
    const res = await approve({ key: row.key, source: version.set, frames: version.item.frames, fps: version.item.fps });
    if (res.error) {
      messageApi.error(res.error.message);
      return;
    }
    setApproved(version.set);
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={Math.min(880, typeof window !== "undefined" ? window.innerWidth : 880)}
      destroyOnClose
      className="tm-board-drawer"
      title={
        <span className="tm-board-drawer-title">
          {t("signBoard.review.title", "Check the ready-made sign for")} <strong>“{row.label}”</strong>
        </span>
      }
    >
      {holder}
      {approved ? (
        <Result
          status="success"
          title={t("signBoard.review.doneTitle", "Added. Thank you!")}
          subTitle={t("signBoard.review.doneText", "The avatar signs “{{word}}” in videos from now on.", { word: row.label })}
          extra={
            <Button type="primary" size="large" onClick={onClose}>
              {t("signBoard.record.backToBoard", "Back to the list")}
            </Button>
          }
        />
      ) : (
        <>
          <Alert
            type="warning"
            showIcon
            className="tm-board-review-note"
            message={t("signBoard.review.noteTitle", "These come from free sign collections and haven't been checked by a Deaf signer yet.")}
            description={t(
              "signBoard.review.noteText",
              "Watch each one. Use it only if it's the right sign for how the word is used in our videos, and it looks natural."
            )}
          />
          {versions === null ? (
            <div className="tm-board-center">
              <Space direction="vertical" align="center">
                <Spin />
                <span>{t("signBoard.review.loading", "Getting the signs…")}</span>
              </Space>
            </div>
          ) : versions.length === 0 ? (
            <Empty description={t("signBoard.review.none", "No ready-made version could be loaded.")} />
          ) : (
            <div className="tm-board-versions">
              {versions.map((v) => (
                <div key={v.set} className="tm-board-version">
                  <BoardAvatar item={v.item} tag={t(`signBoard.sets.${v.set}`, SET_NAMES[v.set]?.name || v.set)} />
                  <span className="tm-board-version-credit">{SET_NAMES[v.set]?.credit}</span>
                  <Button
                    type="primary"
                    size="large"
                    icon={<CheckOutlined />}
                    loading={approveState.isLoading && approveState.originalArgs?.source === v.set}
                    onClick={() => use(v)}
                  >
                    {t("signBoard.review.use", "Use this sign")}
                  </Button>
                </div>
              ))}
            </div>
          )}
          <div className="tm-board-review-other">
            <span>{t("signBoard.review.notRight", "Not right?")}</span>
            <Space wrap>
              <Button size="large" icon={<VideoCameraOutlined />} onClick={onRecord}>
                {t("signBoard.review.recordOwn", "Record our own instead")}
              </Button>
            </Space>
          </div>
        </>
      )}
    </Drawer>
  );
}

ReviewDrawer.propTypes = {
  row: PropTypes.shape({ key: PropTypes.string, label: PropTypes.string }),
  sets: PropTypes.arrayOf(PropTypes.string).isRequired,
  open: PropTypes.bool,
  onClose: PropTypes.func.isRequired,
  onRecord: PropTypes.func.isRequired,
};
