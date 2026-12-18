import React, { useId, useState } from "react";
import PropTypes from "prop-types";
import { Button, Checkbox, Radio, Space } from "antd";
import useNavFlags from "../registry/useNavFlags";
import { THEIR_WORDS, USES, startChoices } from "./onboarding";
import "./home.css";

function Choice({ label, help }) {
  return (
    <span className="tm-onb__choice">
      <strong>{label}</strong>
      <span className="tm-onb__help">{help}</span>
    </span>
  );
}

Choice.propTypes = { label: PropTypes.string.isRequired, help: PropTypes.string.isRequired };

/**
 * The three onboarding questions (WP5-5), used on Home the first time and on /me/start to change
 * the answers. Every question has an answer already chosen, so saving is always possible; nothing
 * is required.
 */
export default function OnboardingForm({ initial, onSave, onCancel, saveLabel, cancelLabel }) {
  const flags = useNavFlags();
  const id = useId().replace(/:/g, "");
  const starts = startChoices(flags);
  const [uses, setUses] = useState(initial.uses);
  const [theirWords, setTheirWords] = useState(initial.theirWords);
  const [startWith, setStartWith] = useState(
    starts.some((c) => c.value === initial.startWith) ? initial.startWith : "captions"
  );

  const submit = (event) => {
    event.preventDefault();
    onSave({ uses, theirWords, startWith });
  };

  return (
    <form className="tm-onb" onSubmit={submit} aria-label="Questions about how you use TalkMotion">
      <fieldset className="tm-onb__q">
        <legend id={`${id}-uses`}>1. What would you like to use TalkMotion for? Choose any.</legend>
        <Checkbox.Group value={uses} onChange={setUses} className="tm-onb__options" aria-labelledby={`${id}-uses`}>
          {USES.map((u) => (
            <Checkbox key={u.value} value={u.value}>
              <Choice label={u.label} help={u.help} />
            </Checkbox>
          ))}
        </Checkbox.Group>
      </fieldset>

      <fieldset className="tm-onb__q">
        <legend id={`${id}-words`}>2. In a conversation, how do you want to see what the other person says?</legend>
        <Radio.Group
          value={theirWords}
          onChange={(e) => setTheirWords(e.target.value)}
          className="tm-onb__options"
          aria-labelledby={`${id}-words`}
        >
          {THEIR_WORDS.map((c) => (
            <Radio key={c.value} value={c.value}>
              <Choice label={c.label} help={c.help} />
            </Radio>
          ))}
        </Radio.Group>
      </fieldset>

      <fieldset className="tm-onb__q">
        <legend id={`${id}-start`}>3. When a conversation opens, what should it start with?</legend>
        <Radio.Group
          value={startWith}
          onChange={(e) => setStartWith(e.target.value)}
          className="tm-onb__options"
          aria-labelledby={`${id}-start`}
        >
          {starts.map((c) => (
            <Radio key={c.value} value={c.value}>
              <Choice label={c.label} help={c.help} />
            </Radio>
          ))}
        </Radio.Group>
      </fieldset>

      <Space wrap>
        <Button type="primary" htmlType="submit" size="large">
          {saveLabel}
        </Button>
        {onCancel && (
          <Button size="large" onClick={onCancel}>
            {cancelLabel}
          </Button>
        )}
      </Space>
    </form>
  );
}

OnboardingForm.propTypes = {
  initial: PropTypes.shape({
    uses: PropTypes.arrayOf(PropTypes.string).isRequired,
    theirWords: PropTypes.string.isRequired,
    startWith: PropTypes.string.isRequired,
  }).isRequired,
  onSave: PropTypes.func.isRequired,
  onCancel: PropTypes.func,
  saveLabel: PropTypes.string,
  cancelLabel: PropTypes.string,
};

OnboardingForm.defaultProps = {
  onCancel: null,
  saveLabel: "Save",
  cancelLabel: "Cancel",
};
