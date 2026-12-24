import React, { useRef, useState } from "react";
import { Alert, Button, Card, Collapse, Input, List, Space, Spin, Tag, Typography } from "antd";
import { CameraOutlined, DownloadOutlined, FileTextOutlined, QuestionCircleOutlined, ReloadOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { askAboutDocument, explainPhoto, explainText } from "./api";
import shrinkImage from "./shrinkImage";
import { TappableText } from "../conversation/components/CaptionStream";
import "../conversation/conversation.css";
import "./explain.css";

/** The explanation as plain text, to save on the phone. */
export function explanationToText(result, answers = []) {
  const lines = [result.title, "", result.summary, ""];
  if (result.actions?.length) {
    lines.push("What to do:");
    result.actions.forEach((a) => lines.push(`- ${a.what}${a.when ? ` (${a.when})` : ""}`));
    lines.push("");
  }
  if (result.key_facts?.length) {
    lines.push("Key facts:");
    result.key_facts.forEach((f) => lines.push(`- ${f}`));
    lines.push("");
  }
  if (result.hard_words?.length) {
    lines.push("Words:");
    result.hard_words.forEach((w) => lines.push(`- ${w.word}: ${w.meaning}`));
    lines.push("");
  }
  answers.forEach((qa) => lines.push(`Q: ${qa.question}`, `A: ${qa.answer}`, ""));
  lines.push("Explained by TalkMotion. Check anything important with the sender.");
  return lines.join("\n");
}

function Result({ result, onReset }) {
  const { t } = useTranslation();
  const [question, setQuestion] = useState("");
  const [answers, setAnswers] = useState([]);
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState(null);

  const ask = async () => {
    const q = question.trim();
    if (!q || !result.text) return;
    setAsking(true);
    setAskError(null);
    try {
      const res = await askAboutDocument(result.text, q);
      setAnswers((list) => [...list, { question: q, answer: res.answer }]);
      setQuestion("");
    } catch (err) {
      setAskError(err.message);
    } finally {
      setAsking(false);
    }
  };

  const save = () => {
    const blob = new Blob([explanationToText(result, answers)], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `explained-${new Date().toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Space direction="vertical" size="middle" style={{ width: "100%" }}>
      <Card
        title={
          <span className="ex-title">
            {result.title || t("explain.resultTitle", "What it says")}
            {result.important && (
              <Tag color="red" className="ex-important">
                {t("explain.important", "Important")}
              </Tag>
            )}
          </span>
        }
        extra={
          <Space>
            <Button icon={<DownloadOutlined />} onClick={save}>{t("explain.save", "Save")}</Button>
            <Button icon={<ReloadOutlined />} onClick={onReset}>{t("explain.another", "Another one")}</Button>
          </Space>
        }
      >
        {result.important && (
          <Alert
            type="warning"
            showIcon
            className="ex-gap"
            message={t(
              "explain.importantNote",
              "This looks important (a deadline, money, or a health or legal matter). Check it with the sender, or ask for a qualified interpreter."
            )}
          />
        )}
        {result.unreadable && (
          <Alert type="info" showIcon className="ex-gap" message={t("explain.unreadable", "Some parts could not be read")} description={result.unreadable} />
        )}
        <div className="ex-summary">
          <TappableText text={result.summary} />
        </div>
        <Typography.Text type="secondary" className="ex-tap-hint">
          {t("explain.tapHint", "Tap a word to see its sign, where we have one.")}
        </Typography.Text>
      </Card>

      {result.actions?.length > 0 && (
        <Card title={t("explain.todo", "What to do")}>
          <List
            dataSource={result.actions}
            renderItem={(a) => (
              <List.Item>
                <span className="ex-action">{a.what}</span>
                {a.when && <Tag color="blue">{a.when}</Tag>}
              </List.Item>
            )}
          />
        </Card>
      )}

      {result.key_facts?.length > 0 && (
        <Card title={t("explain.facts", "Key facts")}>
          <List dataSource={result.key_facts} renderItem={(f) => <List.Item>{f}</List.Item>} />
        </Card>
      )}

      {result.hard_words?.length > 0 && (
        <Card title={t("explain.words", "Words")}>
          <List
            dataSource={result.hard_words}
            renderItem={(w) => (
              <List.Item>
                <span>
                  <strong><TappableText text={w.word} /></strong>: {w.meaning}
                </span>
              </List.Item>
            )}
          />
        </Card>
      )}

      {result.text && (
        <Card title={<><QuestionCircleOutlined /> {t("explain.askTitle", "Ask about it")}</>}>
          {answers.map((qa, i) => (
            <div key={i} className="ex-qa">
              <Typography.Text strong>{qa.question}</Typography.Text>
              <div className="ex-answer"><TappableText text={qa.answer} /></div>
            </div>
          ))}
          {askError && <Alert type="warning" showIcon className="ex-gap" message={askError} />}
          <div className="ex-row">
            <Input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onPressEnter={ask}
              maxLength={500}
              placeholder={t("explain.askPlaceholder", "For example: How much do I have to pay?")}
              aria-label={t("explain.askLabel", "Your question")}
            />
            <Button type="primary" onClick={ask} loading={asking} disabled={!question.trim()}>
              {t("explain.ask", "Ask")}
            </Button>
          </div>
          <Collapse
            ghost
            className="ex-gap"
            items={[
              {
                key: "text",
                label: t("explain.showText", "Show the text we read"),
                children: <pre className="ex-source">{result.text}</pre>,
              },
            ]}
          />
        </Card>
      )}
    </Space>
  );
}

/** /explain: photograph or paste a letter, form or notice, and read it in plain English. */
export default function ExplainPage() {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const fileRef = useRef(null);

  const run = async (work) => {
    setBusy(true);
    setError(null);
    try {
      setResult(await work());
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const onPhoto = (event) => {
    const file = event.target.files?.[0];
    event.target.value = ""; // the same photo can be chosen again
    if (!file) return;
    run(async () => explainPhoto(await shrinkImage(file)));
  };

  const reset = () => {
    setResult(null);
    setText("");
    setError(null);
  };

  return (
    <div className="ex-page">
      <Typography.Title level={1} className="tm-page-title">
        <FileTextOutlined /> {t("explain.title", "Understand a letter or form")}
      </Typography.Title>
      {!result && (
        <Card>
          <Space direction="vertical" size="large" style={{ width: "100%" }}>
            <Typography.Paragraph style={{ margin: 0 }}>
              {t(
                "explain.intro",
                "Take a photo of a letter, bill, form, notice or medicine label, or paste its text. You get it back in plain English: what it says, what to do and by when, and the hard words explained."
              )}
            </Typography.Paragraph>
            <div>
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={onPhoto} data-testid="ex-photo" />
              <Button type="primary" size="large" icon={<CameraOutlined />} onClick={() => fileRef.current?.click()} disabled={busy}>
                {t("explain.photo", "Take or choose a photo")}
              </Button>
              <Typography.Paragraph type="secondary" className="ex-tip">
                {t("explain.photoTip", "One page at a time, flat, in good light, with all the edges in the picture.")}
              </Typography.Paragraph>
            </div>
            <div>
              <Typography.Text strong>{t("explain.orPaste", "Or paste the text")}</Typography.Text>
              <Input.TextArea
                value={text}
                onChange={(e) => setText(e.target.value)}
                autoSize={{ minRows: 4, maxRows: 12 }}
                maxLength={20000}
                aria-label={t("explain.pasteLabel", "Text of the document")}
                placeholder={t("explain.pastePlaceholder", "Paste an email, a letter or a web page here")}
                disabled={busy}
              />
              <Button className="ex-gap" onClick={() => run(() => explainText(text.trim()))} disabled={busy || !text.trim()}>
                {t("explain.explain", "Explain")}
              </Button>
            </div>
            {busy && (
              <Space>
                <Spin /> {t("explain.working", "Reading it. This can take up to half a minute.")}
              </Space>
            )}
            {error && <Alert type="error" showIcon message={error} />}
            <Typography.Paragraph type="secondary" style={{ margin: 0 }}>
              {t(
                "explain.privacy",
                "The photo or text is sent to an outside language service (OpenAI) to explain it. TalkMotion does not keep it. The explanation can be wrong: for health, legal or money matters, check with the sender or ask for a qualified interpreter."
              )}
            </Typography.Paragraph>
          </Space>
        </Card>
      )}
      {result && <Result result={result} onReset={reset} />}
    </div>
  );
}
