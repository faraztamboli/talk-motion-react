import React from "react";
import { Button, Modal, QRCode, Typography } from "antd";
import { notices } from "../../../components/accessibility/notices";
import { CopyOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { useFlag } from "../../../hooks/useFlag";

// A QR code is read by a phone camera: dark on white in every theme.
const QR_INK = "#000000";
const QR_PAPER = "#ffffff";

/**
 * Shows the join code big enough to read across a counter, plus a link to send. With the flag
 * `communication_pass` (Deaf-first WP10) the same link is also a QR code to scan: it is this
 * conversation's ordinary code, good for as long as the code is, and opens nothing else.
 */
export default function ShareCodeModal({ open, onClose, code, expiresAt }) {
  const { t } = useTranslation();
  // Deaf-first WP11: only the person who started a conversation opens this dialog, so their own
  // flag says whether it is a group: the code as a QR code too, and what inviting people means.
  const group = useFlag("group_conversation");
  const pass = useFlag("communication_pass");
  const qr = pass || group;
  if (!code) return null;
  const link = `${window.location.origin}/c/${code}`;
  const until = expiresAt ? new Date(expiresAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      notices.success(t("conversation.copied", "Link copied"));
    } catch {
      notices.info(link);
    }
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title={group ? t("group.shareTitle", "Invite people") : t("conversation.shareTitle", "Join on another phone")}
      footer={[
        <Button key="copy" icon={<CopyOutlined />} onClick={copy}>
          {t("conversation.copyLink", "Copy link")}
        </Button>,
        <Button key="done" type="primary" onClick={onClose}>
          {t("conversation.done", "Done")}
        </Button>,
      ]}
    >
      <Typography.Paragraph>
        {t(
          "conversation.shareHelp",
          "Ask the other person to open {{site}}/join and enter this code, or send them the link.",
          { site: window.location.host }
        )}
        {qr && ` ${t("conversation.shareQr", "They can also point their phone camera at the square below.")}`}
      </Typography.Paragraph>
      {qr && (
        <div className="conv-qr">
          <div role="img" aria-label={`${t("conversation.qrIs", "QR code for the link")} ${link}`}>
            <QRCode type="svg" value={link} size={184} color={QR_INK} bgColor={QR_PAPER} bordered={false} errorLevel="M" />
          </div>
        </div>
      )}
      <div className="conv-code" aria-label={t("conversation.codeIs", "Code {{code}}", { code: code.split("").join(" ") })}>
        {code}
      </div>
      <Typography.Paragraph copyable={{ text: link }} style={{ textAlign: "center" }}>
        {link}
      </Typography.Paragraph>
      {until && (
        <Typography.Paragraph type="secondary" style={{ textAlign: "center" }}>
          {t("conversation.codeExpires", "The code works until {{time}}.", { time: until })}
        </Typography.Paragraph>
      )}
      {group && (
        <Typography.Paragraph className="conv-share-group">
          {t(
            "group.shareNote",
            "Several people can join with this code, each on their own phone, without an account. Everyone who joins sees what is said from then on, and can read what was said before they came. You can remove a person under People."
          )}
        </Typography.Paragraph>
      )}
    </Modal>
  );
}
