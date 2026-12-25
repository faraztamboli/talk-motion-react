import React, { useEffect, useId, useRef, useState } from "react";
import { Button } from "antd";
import { DownOutlined, QuestionCircleOutlined, UpOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";


/**
 * Quick requests (Deaf-first WP9, TM-COMM-008, flag phrase_board): what a person asks for when
 * they could not follow. Say it again, slower, face me, write it down, one moment, I want to
 * answer, interpreter, and any request the person added themselves.
 *
 * One tap says the request, as with the person's phrases; every request shows the words that
 * will be said, on every screen. On a wide screen the requests are a row that is always there.
 * On a phone the captions need the room, so one button opens them, and saying one closes them
 * again.
 *
 * @param {object} props
 * @param {Array<{id: string, text: string, label?: string|null}>} props.phrases  the 'repair' set
 * @param {(phrase: object) => void} props.onSpeak
 * @param {boolean} props.disabled  while the conversation is not connected
 * @param {boolean} props.small     the phone layout: one button that opens the requests
 */
export default function QuickRequests({ phrases = [], onSpeak, disabled = false, small = false }) {
  const { t } = useTranslation();
  const listId = useId();
  const toggle = useRef(null);
  const group = useRef(null);
  const [open, setOpen] = useState(false);

  // On a phone the requests open inside the scrolling area under the captions: bring their
  // button to its top, so as many requests as fit are in view.
  useEffect(() => {
    if (!small || !open) return;
    const el = group.current;
    const dock = el?.closest?.(".conv-dock");
    if (!dock || typeof el.getBoundingClientRect !== "function") return;
    dock.scrollTop += el.getBoundingClientRect().top - dock.getBoundingClientRect().top;
  }, [small, open]);

  if (phrases.length === 0) return null;

  const name = t("conversation.quickRequests", "Quick requests");
  const close = () => {
    setOpen(false);
    // the tile that was pressed is gone: the focus goes back to the button that opened it
    toggle.current?.focus?.();
  };
  const say = (phrase) => {
    onSpeak?.(phrase);
    if (small) close();
  };

  return (
    <div
      ref={group}
      className={`conv-requests${small ? " conv-requests--small" : ""}${small && open ? " conv-requests--open" : ""}`}
      role="group"
      aria-label={name}
      onKeyDown={(event) => {
        if (event.key === "Escape" && small && open) {
          event.stopPropagation();
          close();
        }
      }}
    >
      {small && (
        <Button
          ref={toggle}
          className="conv-requests__toggle"
          icon={<QuestionCircleOutlined aria-hidden />}
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          onClick={() => setOpen((was) => !was)}
        >
          {name} {open ? <UpOutlined aria-hidden /> : <DownOutlined aria-hidden />}
        </Button>
      )}
      {(!small || open) && (
        <div id={listId} className="conv-requests__list">
          {phrases.map((p) => (
            <Button
              key={p.id}
              className="conv-requests__item"
              disabled={disabled}
              onClick={() => say(p)}
            >
              {p.label ? (
                <span>
                  <span className="conv-requests__label">{p.label}</span>
                  <span className="tm-visually-hidden">. </span>
                  {/* The words that will be said are written on the request on every screen: a
                      person must be able to read them before the tap, also where there is no
                      pointer to hover with (R48-W1). */}
                  <span className="conv-requests__words">
                    {t("speaking.say", "Say")}: {p.text}
                  </span>
                </span>
              ) : (
                <span>
                  <span className="tm-visually-hidden">{t("speaking.say", "Say")}: </span>
                  {p.text}
                </span>
              )}
            </Button>
          ))}
        </div>
      )}
      {disabled && (!small || open) && (
        <p className="conv-requests__note" role="status">
          {t("conversation.requestsWait", "You can ask again when you are connected.")}
        </p>
      )}
    </div>
  );
}
