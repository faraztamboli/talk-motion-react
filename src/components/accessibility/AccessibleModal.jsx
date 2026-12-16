import React, { useCallback, useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import { Modal } from "antd";
import { useTranslation } from "react-i18next";

/**
 * A dialog (Deaf-first WP2, shared accessible components; closure work 2026-12-16).
 *
 * antd's Modal already gives role="dialog" named by its title, keeps focus inside while open
 * (nested dialogs included), closes on Escape and returns focus to the control that opened it.
 * This wrapper adds what a dialog that holds typed information needs:
 *
 * - First focus on the first field (an element with autoFocus or data-autofocus, else the first
 *   text field, select or checkbox), not on the dialog box: antd moves focus to the box after
 *   opening, so typing went nowhere ("Make a course", independent review).
 * - Unsaved information is never lost by accident. Once something was typed or changed in the
 *   dialog (or `dirty` is true), a click outside does nothing, and Escape, the X and Cancel ask
 *   "Discard what you entered?" in a second dialog whose first focus is "Keep editing". Keep
 *   editing puts focus back on the field the person was in (antd left it on the dialog box, so
 *   the next key typed went nowhere: browser check 2026-12-16).
 * - A dialog with nothing typed into it (read-only, or untouched) closes as before: Escape, the X,
 *   Cancel, and a click outside unless `maskClosable` is false.
 *
 * `dirty`: true or false when the screen knows; left out, the dialog notices typing (input and
 * change events inside it) and a choice made in an antd select or date picker (their option lists
 * are portals, but React passes their clicks up through the dialog; Enter on an open select picks
 * an option), and forgets it when it closes. A select alone fires no input or change event: the
 * Move dialog's choice was lost on Escape (independent review, 2026-12-16). Contents stay mounted when closed, as
 * antd's default, unless the screen passes destroyOnClose.
 */

const FIELD = [
  "[data-autofocus]",
  "[autofocus]",
  "input:not([type=hidden]):not([disabled]):not([readonly])",
  "textarea:not([disabled]):not([readonly])",
  "select:not([disabled])",
  ".ant-select:not(.ant-select-disabled) input",
].join(",");

/** Items of antd option lists (rendered in portals); a click on one is a choice made in the dialog. */
const OPTION = ".ant-select-item-option, .ant-picker-cell, .ant-cascader-menu-item";

/** The field a dialog should start in, or null. */
export function firstField(root) {
  if (!root) return null;
  for (const selector of ["[data-autofocus]", "[autofocus]"]) {
    const el = root.querySelector(selector);
    if (el) return el;
  }
  return root.querySelector(FIELD);
}

export default function AccessibleModal({
  open,
  onClose,
  onCancel,
  onOk,
  title,
  children,
  dirty,
  maskClosable = true,
  discardTitle,
  discardText,
  afterOpenChange,
  ...props
}) {
  const { t } = useTranslation();
  const bodyRef = useRef(null);
  const [touched, setTouched] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // Set by Discard: the dialog closes once the question has closed and handed focus back, so the
  // dialog then returns focus to the control that opened it (not to a field being hidden).
  const discarded = useRef(null);
  // The field focus was in when the question opened; Keep editing returns there.
  const returnTo = useRef(null);
  const unsaved = dirty ?? touched;
  const close = onCancel || onClose;

  // Forget typing when the dialog closes, so the next opening starts clean.
  useEffect(() => {
    if (!open) {
      setTouched(false);
      setConfirming(false);
    }
  }, [open]);

  const focusFirstField = useCallback(() => {
    const root = bodyRef.current;
    if (!root) return;
    // Leave focus alone if it is already in a field of this dialog.
    if (root.contains(document.activeElement) && document.activeElement.matches?.(FIELD)) return;
    firstField(root)?.focus();
  }, []);

  // antd focuses the dialog box when it opens; move on to the first field just after.
  useEffect(() => {
    if (!open) return undefined;
    const timer = setTimeout(focusFirstField, 0);
    return () => clearTimeout(timer);
  }, [open, focusFirstField]);

  const requestClose = useCallback(
    (event) => {
      if (unsaved) {
        const active = document.activeElement;
        returnTo.current = bodyRef.current?.contains(active) ? active : null;
        setConfirming(true);
      } else close?.(event);
    },
    [unsaved, close]
  );

  const markTouched = useCallback((event) => {
    // Typing in the discard question itself does not count; neither does a read-only field.
    if (event.target?.readOnly) return;
    setTouched(true);
  }, []);

  // A choice from an antd select, picker or cascader list (clicked, or Enter on an open select).
  const markChosen = useCallback((event) => {
    const target = event.target;
    if (!target?.closest) return;
    if (event.type === "click" && target.closest(OPTION)) setTouched(true);
    if (event.type === "keydown" && event.key === "Enter" && target.closest(".ant-select") && target.getAttribute("aria-expanded") === "true") {
      setTouched(true);
    }
  }, []);

  return (
    <>
      <Modal
        {...props}
        open={open}
        title={title}
        maskClosable={maskClosable && !unsaved}
        onCancel={requestClose}
        onOk={onOk}
        afterOpenChange={(isOpen) => {
          if (isOpen) focusFirstField();
          afterOpenChange?.(isOpen);
        }}
      >
        <div ref={bodyRef} className="tm-dialog-body" onInput={markTouched} onChange={markTouched} onClick={markChosen} onKeyDown={markChosen}>
          {children}
        </div>
      </Modal>
      <Modal
        open={open && confirming}
        title={discardTitle || t("dialog.discardTitle", "Discard what you entered?")}
        okText={t("dialog.discard", "Discard")}
        okButtonProps={{ danger: true }}
        cancelText={t("dialog.keepEditing", "Keep editing")}
        cancelButtonProps={{ autoFocus: true, "data-autofocus": true }}
        maskClosable={false}
        onOk={(event) => {
          discarded.current = { event };
          setConfirming(false);
        }}
        onCancel={() => setConfirming(false)}
        afterClose={() => {
          if (!discarded.current) {
            // Keep editing: back to the field (antd hands focus to the dialog box first).
            const target = returnTo.current?.isConnected ? returnTo.current : firstField(bodyRef.current);
            returnTo.current = null;
            setTimeout(() => target?.focus(), 0);
            return;
          }
          returnTo.current = null;
          const { event } = discarded.current;
          discarded.current = null;
          setTouched(false);
          close?.(event);
        }}
        afterOpenChange={(isOpen) => {
          // Start on the safe choice.
          if (isOpen) document.querySelector(".tm-dialog-discard [data-autofocus]")?.focus();
        }}
        wrapClassName="tm-dialog-discard"
        width={420}
      >
        <p style={{ margin: 0 }}>
          {discardText || t("dialog.discardText", "What you typed or changed in this window has not been saved.")}
        </p>
      </Modal>
    </>
  );
}

AccessibleModal.propTypes = {
  open: PropTypes.bool,
  onClose: PropTypes.func,
  onCancel: PropTypes.func,
  onOk: PropTypes.func,
  title: PropTypes.node,
  children: PropTypes.node,
  dirty: PropTypes.bool,
  maskClosable: PropTypes.bool,
  discardTitle: PropTypes.node,
  discardText: PropTypes.node,
  afterOpenChange: PropTypes.func,
};
