import React, { useId, useRef, useState } from "react";
import { Alert, Button, Checkbox, Input } from "antd";
import { DeleteOutlined, PlusOutlined } from "@ant-design/icons";
import { useTranslation } from "react-i18next";
import { LIMITS, METHODS, REQUESTS, cleanCard, isEmptyCard } from "./passText";

const toggle = (list, id, on) => (on ? [...list.filter((x) => x !== id), id] : list.filter((x) => x !== id));

/**
 * The form for a Communication Pass. Everything is optional. What is typed stays in the form
 * until it is saved, also when saving fails.
 *
 * @param {object} props
 * @param {object} props.card       the card to start from
 * @param {(card) => Promise} props.onSave  rejects when it could not be saved
 * @param {() => void} [props.onCancel]     shown when there is a saved card to go back to
 */
export default function PassEditor({ card, onSave, onCancel = null }) {
  const { t } = useTranslation();
  const id = useId();
  const [name, setName] = useState(card.name || "");
  const [methods, setMethods] = useState(card.methods || []);
  const [requests, setRequests] = useState(card.requests || []);
  const [lines, setLines] = useState(() => (card.lines?.length ? [...card.lines] : [""]));
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(null);
  const lineRefs = useRef([]);
  const addRef = useRef(null);

  const draft = { name, methods, requests, lines };
  const nothing = isEmptyCard(draft);

  const setLine = (index, value) => setLines((was) => was.map((line, i) => (i === index ? value : line)));
  const addLine = () => {
    setLines((was) => (was.length < LIMITS.lines ? [...was, ""] : was));
    // the new box gets the focus once it exists
    setTimeout(() => lineRefs.current[lines.length]?.focus(), 0);
  };
  const removeLine = (index) => {
    setLines((was) => (was.length > 1 ? was.filter((_, i) => i !== index) : [""]));
    // the button under the focus is gone: the focus goes to a neighbour, not to the page
    setTimeout(() => (lineRefs.current[Math.max(0, index - 1)] || addRef.current)?.focus(), 0);
  };

  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setFailed(null);
    try {
      await onSave(cleanCard(draft));
    } catch (err) {
      setFailed(err?.message || "error");
      setSaving(false);
    }
  };

  return (
    <form className="tm-pass-form" onSubmit={submit} noValidate>
      <p className="tm-pass-form__note">
        {t(
          "pass.form.note",
          "This card is for showing to other people. Put on it only what you are happy for them to read. Everything is optional, and nothing here asks about your health or your hearing."
        )}
      </p>

      <div className="tm-pass-form__field">
        <label htmlFor={`${id}-name`}>{t("pass.form.name", "Your name, if you want it on the card")}</label>
        <Input
          id={`${id}-name`}
          size="large"
          value={name}
          maxLength={LIMITS.name}
          autoComplete="off"
          onChange={(event) => setName(event.target.value)}
        />
      </div>

      <fieldset className="tm-pass-form__group">
        <legend>{t("pass.form.methods", "How I communicate")}</legend>
        {METHODS.map((m) => (
          <Checkbox
            key={m.id}
            checked={methods.includes(m.id)}
            onChange={(event) => setMethods((was) => toggle(was, m.id, event.target.checked))}
          >
            {t(`pass.method.${m.id}`, m.text)}
          </Checkbox>
        ))}
      </fieldset>

      <fieldset className="tm-pass-form__group">
        <legend>{t("pass.form.requests", "What helps me")}</legend>
        {REQUESTS.map((r) => (
          <Checkbox
            key={r.id}
            checked={requests.includes(r.id)}
            onChange={(event) => setRequests((was) => toggle(was, r.id, event.target.checked))}
          >
            {t(`pass.request.${r.id}`, r.text)}
          </Checkbox>
        ))}
      </fieldset>

      <fieldset className="tm-pass-form__group">
        <legend>{t("pass.form.lines", "In my own words")}</legend>
        <p className="tm-pass-form__hint" id={`${id}-hint`}>
          {t("pass.form.linesHint", "Up to six short lines, one sentence each.")}
        </p>
        {lines.map((line, index) => (
          // eslint-disable-next-line react/no-array-index-key
          <div className="tm-pass-form__line" key={index}>
            <Input
              size="large"
              ref={(el) => {
                lineRefs.current[index] = el;
              }}
              value={line}
              maxLength={LIMITS.line}
              autoComplete="off"
              aria-label={`${t("pass.form.line", "Line")} ${index + 1}`}
              aria-describedby={`${id}-hint`}
              onChange={(event) => setLine(index, event.target.value)}
            />
            <Button
              size="large"
              icon={<DeleteOutlined aria-hidden />}
              aria-label={`${t("pass.form.removeLine", "Remove line")} ${index + 1}`}
              onClick={() => removeLine(index)}
            />
          </div>
        ))}
        {lines.length < LIMITS.lines && (
          <Button size="large" ref={addRef} icon={<PlusOutlined aria-hidden />} onClick={addLine}>
            {t("pass.form.addLine", "Add a line")}
          </Button>
        )}
      </fieldset>

      {failed && (
        <Alert
          type="error"
          showIcon
          role="alert"
          message={t("pass.form.notSaved", "Your card could not be saved.")}
          description={t("pass.form.notSavedMore", "What you typed is still here. Check your connection and try again.")}
        />
      )}

      <div className="tm-pass-form__actions">
        <Button type="primary" size="large" htmlType="submit" loading={saving} disabled={nothing && !onCancel}>
          {t("pass.form.save", "Save my card")}
        </Button>
        {onCancel && (
          <Button size="large" onClick={onCancel} disabled={saving}>
            {t("pass.form.cancel", "Cancel")}
          </Button>
        )}
      </div>
    </form>
  );
}