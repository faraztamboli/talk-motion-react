import React, { useId, useState } from "react";
import { Button, Input, Skeleton } from "antd";
import { ExpandOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import NotFound from "../../pages/Errors/404Error";
import { useFlag, useFlagsReady } from "../../hooks/useFlag";
// Not loaded on demand: the page must work after the connection is gone.
import ShowText from "./ShowText";
import { SHOW_TEXT_MAX_LENGTH } from "./fit";
import "./showText.css";

/**
 * /show (Deaf-first WP8, TM-COMM-007, flag `show_text`): type words and show them large on this
 * screen to the person in front of you. No account, no conversation and no connection is needed
 * once the page is open: it calls nothing. The words live in this page only and are gone when it
 * is closed or reloaded.
 */
export default function ShowTextPage() {
  const { t } = useTranslation();
  const id = useId();
  const enabled = useFlag("show_text");
  const ready = useFlagsReady();
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);

  if (!ready) return <Skeleton active style={{ padding: "24px", height: "90vh" }} />;
  if (!enabled) return <NotFound />;

  const hasWords = Boolean(text.trim());
  const show = () => {
    if (hasWords) setOpen(true);
  };

  return (
    <div className="tm-show-page">
      <h1>{t("showText.title", "Show text")}</h1>
      <p className="tm-show-page__lead">
        {t(
          "showText.lead",
          "Type what you want to say, then show it large to the person in front of you. It stays on this screen: nothing is sent, saved or spoken."
        )}
      </p>
      <div className="tm-show-page__form">
        <label className="tm-show__label" htmlFor={id}>
          {t("showText.label", "What do you want to show?")}
        </label>
        <Input.TextArea
          id={id}
          className="tm-show__input"
          value={text}
          maxLength={SHOW_TEXT_MAX_LENGTH}
          autoSize={{ minRows: 3, maxRows: 10 }}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            // Enter is a new line here; Ctrl or Cmd with Enter shows the words.
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              show();
            }
          }}
        />
        <Button
          type="primary"
          size="large"
          icon={<ExpandOutlined aria-hidden />}
          disabled={!hasWords}
          // the focus stays in the box while the button is pressed: on a phone the tab bar would
          // otherwise come back under the finger and the press would be lost
          onMouseDown={(event) => event.preventDefault()}
          onClick={show}
        >
          {t("showText.show", "Show it large")}
        </Button>
      </div>
      {open && <ShowText text={text} onTextChange={setText} onClose={() => setOpen(false)} closeLabel={t("showText.back", "Back")} />}
    </div>
  );
}
