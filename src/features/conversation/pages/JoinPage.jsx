import React, { useState } from "react";
import { Alert, Button, Card, Form, Input, Radio } from "antd";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { joinConversation } from "../api";
import { saveGuestSession } from "../guestSession";
import { roleWording } from "../roleWording";
import { useFlag } from "../../../hooks/useFlag";
import useStillHere from "../../../hooks/useStillHere";
import "../conversation.css";

const REFUSALS_BEFORE_CODES = {
  "This conversation is full": "group_full",
  "You were removed from this conversation": "removed",
};

const REFUSAL_WORDS = new Set(["group_full", "group_member_limit", "removed"]);

/**
 * Why a right code was refused, or null when the server did not say:
 * - "group_full": every place is taken now; it changes when someone leaves;
 * - "group_member_limit": too many new people joined in a short time; it passes by itself (R56-A1);
 * - "removed": the host removed this person.
 */
export function refusalReason(err) {
  const code = err?.body?.code;
  if (REFUSAL_WORDS.has(code)) return code;
  return REFUSALS_BEFORE_CODES[err?.message] || null;
}

/**
 * /join and /c/:code. Public: the person joining (a pharmacist, a bank clerk) needs no
 * account, only the code shown on the other phone.
 */
export default function JoinPage() {
  const { t } = useTranslation();
  const { code } = useParams();
  const navigate = useNavigate();
  const stillHere = useStillHere();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  // Deaf-first WP7. A guest has no account, so here the flag is the build's own setting.
  const workspace = useFlag("workspace");
  const words = roleWording(t, workspace);

  const onFinish = async (values) => {
    setBusy(true);
    setError(null);
    try {
      const res = await joinConversation({
        joinCode: values.code,
        displayName: values.name.trim(),
        role: values.role,
      });
      if (!stillHere()) return;
      saveGuestSession(res.conversation_id, {
        participant_token: res.participant_token,
        participant_id: res.participant_id,
        role: res.role,
      });
      navigate(`/join/live/${res.conversation_id}`, { replace: true });
    } catch (err) {
      setBusy(false);
      if (err.status === 404) setError(t("conversation.badCode", "That code is not valid or has expired."));
      else if (err.status === 429) setError(t("conversation.tooManyTries", "Too many tries. Wait a minute and try again."));
      // WP11: the code is right and this person may still not come in. The server says why as
      // a word (R53-W2), so the sentence can change or be translated; a server from before that
      // word sends one of two sentences. Any other refusal is not called a removal.
      else if (err.status === 403) {
        const reason = refusalReason(err);
        // Two different things (R56-A1): no place now, and too many new people lately. Neither is
        // for ever, and each says what changes it.
        if (reason === "group_full") {
          setError(t("group.fullNow", "This conversation is full right now. Try again when someone has left, or ask the person who invited you."));
        } else if (reason === "group_member_limit") {
          setError(t("group.tooManyJoined", "Too many people have joined this conversation in a short time. Wait a few minutes and try again."));
        } else if (reason === "removed") {
          setError(t("group.removedCannotJoin", "The host removed you from this conversation, so you cannot join it again."));
        } else setError(t("group.cannotJoin", "You cannot join this conversation. Ask the person who invited you."));
      }
      else setError(err.message);
    }
  };

  return (
    <div className="conv-root conv-guest" style={{ height: "auto", maxWidth: 560 }}>
      <Card title={<h1 className="tm-card-title">{t("conversation.joinTitle", "Join a conversation")}</h1>}>
        <Form
          layout="vertical"
          size="large"
          initialValues={{ code: code || "", name: "", role: "partner" }}
          onFinish={onFinish}
          requiredMark={false}
        >
          <Form.Item
            label={t("conversation.code", "Code from the other phone")}
            name="code"
            rules={[{ required: true, message: t("conversation.codeRequired", "Enter the code") }]}
          >
            <Input
              autoCapitalize="characters"
              autoComplete="off"
              maxLength={12}
              style={{ letterSpacing: "0.2em", fontSize: "1.5rem", textTransform: "uppercase" }}
            />
          </Form.Item>
          <Form.Item
            label={t("conversation.yourName", "Your name")}
            name="name"
            rules={[{ required: true, whitespace: true, message: t("conversation.nameRequired", "Enter your name") }]}
          >
            <Input maxLength={80} autoComplete="name" />
          </Form.Item>
          <Form.Item name="role" label={words.question}>
            <Radio.Group className="conv-choice">
              <Radio value="partner">
                <strong>{words.partner.label}</strong>
                {workspace && <div>{words.partner.help}</div>}
              </Radio>
              <Radio value="primary">
                <strong>{words.primary.label}</strong>
                {workspace && <div>{words.primary.help}</div>}
              </Radio>
            </Radio.Group>
          </Form.Item>
          {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
          <Button type="primary" htmlType="submit" block className="conv-speak-btn" loading={busy}>
            {t("conversation.join", "Join")}
          </Button>
        </Form>
      </Card>
    </div>
  );
}
