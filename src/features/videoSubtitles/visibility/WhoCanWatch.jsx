import React, { useState } from "react";
import PropTypes from "prop-types";
import { Alert, Button, Input, Modal, Skeleton } from "antd";
import { CheckCircleFilled, GlobalOutlined, LinkOutlined, LockOutlined, TeamOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import AccessibleModal from "../../../components/accessibility/AccessibleModal";
import confirmDialog from "../../../components/accessibility/confirmDialog";
import { useNotices } from "../../../components/accessibility/notices";
import { rpcErrorMessage } from "../../../api/rpc";
import { useGetRecordingDetailsQuery, useSetRecordingVisibilityMutation } from "../recordingsApi";
import { VISIBILITIES, linkAddress } from "./visibility";
import "./visibility.css";

export const VISIBILITY_ICONS = { private: LockOutlined, classroom: TeamOutlined, link: LinkOutlined, public: GlobalOutlined };

/** The choices in words: { private: { name, help }, ... } */
export function visibilityWords(t) {
  return {
    private: {
      name: t("subtitles.who.private", "Only me"),
      help: t("subtitles.who.privateHelp", "Classes and courses that have this video do not see it."),
    },
    classroom: {
      name: t("subtitles.who.classroom", "My classes"),
      help: t("subtitles.who.classroomHelp", "Also people in the classes and courses that have this video. If none has it, only you."),
    },
    link: {
      name: t("subtitles.who.link", "Anyone with the link"),
      help: t("subtitles.who.linkHelp", "Also anyone signed in to TalkMotion who has the link. It is not listed in the library."),
    },
    public: {
      name: t("subtitles.who.public", "Everyone on TalkMotion"),
      help: t("subtitles.who.publicHelp", "Listed in the library for everyone signed in."),
    },
  };
}

/** The four choices and, with "Anyone with the link", the link. Owner only. */
export default function WhoCanWatch({ recording }) {
  const { t } = useTranslation();
  const [messageApi, contextHolder] = useNotices();
  const [setVisibility, { isLoading }] = useSetRecordingVisibilityMutation();
  const [oldAddresses, setOldAddresses] = useState(0);
  const words = visibilityWords(t);
  const now = recording.visibility;
  const address = now === "link" && recording.link ? linkAddress(recording.id, recording.link) : null;

  const save = async (visibility, newLink = false) => {
    const res = await setVisibility({ id: recording.id, visibility, newLink });
    if (res.error) {
      messageApi.error(
        res.error.code === "unavailable"
          ? t("subtitles.who.unavailable", "This choice is not available yet. Nothing was changed.")
          : rpcErrorMessage(res.error, t("subtitles.publish.privacyFailed", "Who can see the recording couldn't be changed."))
      );
      return;
    }
    setOldAddresses(res.data.oldAddresses);
    messageApi.success(
      newLink
        ? t("subtitles.who.newLinkDone", "There is a new link. The old one does not work any more.")
        : t("subtitles.who.saved", "Who can watch: {{name}}", { name: words[visibility].name })
    );
  };

  const ask = (title, content, okText, go) => {
    // Not returned to the dialog: it closes at once and the notice says how it went.
    confirmDialog(Modal, { title, content, okText, onOk: () => { go(); } });
  };

  const choose = (next) => {
    if (next === now) return;
    const linkEnds = t("subtitles.who.linkEnds", "The link you gave to people will stop working.");
    if (next === "public") {
      ask(
        t("subtitles.publish.makePublicQ", "Make this recording public?"),
        [t("subtitles.publish.publicHelp", "It will be listed in the library for everyone signed in."), now === "link" && linkEnds].filter(Boolean).join(" "),
        t("subtitles.publish.makePublic", "Make it public"),
        () => save(next)
      );
    } else if (now === "link") {
      ask(t("subtitles.who.endLinkQ", "End the link?"), linkEnds, t("subtitles.who.endLink", "End the link"), () => save(next));
    } else save(next);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      messageApi.success(t("subtitles.who.copied", "Link copied"));
    } catch {
      // No clipboard here (an old browser, or not allowed): the link is in the field to select.
      messageApi.error(t("subtitles.who.copyFailed", "The link couldn't be copied. Select it in the field and copy it yourself."));
    }
  };

  return (
    <div className="tm-who">
      {contextHolder}
      <fieldset className="tm-who__choices">
        <legend className="tm-sub-label">{t("subtitles.publish.visibility", "Who can watch")}</legend>
        {VISIBILITIES.map((value) => {
          const Icon = VISIBILITY_ICONS[value];
          return (
            <button key={value} type="button" className={`tm-who__choice ${now === value ? "is-on" : ""}`} aria-pressed={now === value} disabled={isLoading} onClick={() => choose(value)}>
              <Icon aria-hidden />
              <span>
                <strong>{words[value].name}</strong>
                <small>{words[value].help}</small>
              </span>
              {now === value && <CheckCircleFilled aria-hidden />}
            </button>
          );
        })}
      </fieldset>

      {address && (
        <div className="tm-who__link">
          <label className="tm-sub-label" htmlFor={`tm-who-link-${recording.id}`}>
            {t("subtitles.who.linkLabel", "Link to this video")}
          </label>
          <Input id={`tm-who-link-${recording.id}`} size="large" readOnly value={address} onFocus={(e) => e.target.select()} />
          <div className="tm-who__buttons">
            <Button type="primary" size="large" icon={<LinkOutlined aria-hidden />} onClick={copy}>
              {t("subtitles.who.copy", "Copy link")}
            </Button>
            <Button
              size="large"
              disabled={isLoading}
              onClick={() =>
                ask(
                  t("subtitles.who.newLinkQ", "Make a new link?"),
                  t("subtitles.who.newLinkHelp", "The link you gave to people will stop working. You can then give the new one to the people who should watch."),
                  t("subtitles.who.newLink", "Make a new link"),
                  () => save("link", true)
                )
              }
            >
              {t("subtitles.who.newLink", "Make a new link")}
            </Button>
          </div>
        </div>
      )}

      {oldAddresses > 0 && (
        <Alert
          type="warning"
          showIcon
          className="tm-who__note"
          message={t("subtitles.who.oldAddresses", "Someone who kept the address of a signing clip may still be able to open it")}
          description={t(
            "subtitles.who.oldAddressesHelp",
            "Your choice is saved, but {{count}} of the signing clips could not be given a new address. To be sure, delete that signing and record it again.",
            { count: oldAddresses }
          )}
        />
      )}

      <p className="tm-who__note">
        {recording.peopleByName > 0 &&
          `${t("subtitles.who.byName", "{{count}} people have access by name or bought this video. They keep it, whatever you choose.", {
            count: recording.peopleByName,
            defaultValue_one: "{{count}} person has access by name or bought this video. They keep it, whatever you choose.",
          })} `}
        {t("subtitles.who.copies", "Copies that someone already saved cannot be taken back.")}
      </p>
    </div>
  );
}

WhoCanWatch.propTypes = { recording: PropTypes.object.isRequired };

/** The same in a dialog, for a video of a list or the video's page. `recordingId` null: closed. */
export function WhoCanWatchDialog({ recordingId, title, onClose }) {
  const { t } = useTranslation();
  const open = Boolean(recordingId);
  const { data, error, refetch } = useGetRecordingDetailsQuery(recordingId, { skip: !open });
  let body = <Skeleton active />;
  if (error) {
    body = (
      <Alert
        type="error"
        showIcon
        message={rpcErrorMessage(error)}
        action={<Button onClick={refetch}>{t("subtitles.tryAgain", "Try again")}</Button>}
      />
    );
  } else if (data && data.recording.id === String(recordingId)) body = <WhoCanWatch key={recordingId} recording={data.recording} />;
  return (
    <AccessibleModal
      open={open}
      onCancel={onClose}
      title={title}
      destroyOnClose
      footer={
        <Button type="primary" size="large" onClick={onClose}>
          {t("subtitles.who.done", "Done")}
        </Button>
      }
    >
      {body}
    </AccessibleModal>
  );
}

WhoCanWatchDialog.propTypes = {
  recordingId: PropTypes.string,
  title: PropTypes.node,
  onClose: PropTypes.func.isRequired,
};
