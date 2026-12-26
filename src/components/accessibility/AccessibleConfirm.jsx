import React, { cloneElement, isValidElement, useCallback, useEffect, useId, useRef, useState } from "react";
import PropTypes from "prop-types";
import { Button, Popover, theme } from "antd";
import { ExclamationCircleFilled } from "@ant-design/icons";
import { useTranslation } from "react-i18next";

/**
 * A short "are you sure?" question next to the button that asks it, in place of antd's Popconfirm
 * (Deaf-first closure, reviewer finding N-1, 2026-12-16).
 *
 * antd's Popconfirm opened as a tooltip and left focus on its button. Its buttons sit in a portal at
 * the end of the page, so Tab never reached them inside a dialog (the dialog keeps focus in) and only
 * at the very end of the page elsewhere; Escape inside a dialog closed the whole dialog. A keyboard
 * user could not confirm at all.
 *
 * Here the question is an alertdialog named by its title and described by its description. When it
 * opens, focus goes to Cancel (the safe choice); Tab and Shift+Tab stay on its two buttons; Escape
 * closes only the question; Cancel and Escape return focus to the button that asked. After the
 * action, focus returns to that button, or, when the action removed it or switched it off, to the
 * first control of the dialog it was in. On a page (no dialog) there is no such place to guess:
 * the caller names one with `focusAfter`, else focus is left to the browser (the top of the page).
 *
 * Same props as Popconfirm where used: title, description, okText, cancelText, okButtonProps,
 * cancelButtonProps, onConfirm (may return a promise: the button shows loading until it settles),
 * onCancel, disabled, placement. And focusAfter: () => element, see above.
 */

const TABBABLE = ["button:not([disabled])", "[href]", "input:not([disabled])", "select:not([disabled])", "textarea:not([disabled])", "[tabindex]:not([tabindex='-1'])"]
  .map((s) => `${s}:not([aria-hidden=true])`)
  .join(", ");

export default function AccessibleConfirm({
  title,
  description,
  okText,
  cancelText,
  okButtonProps,
  cancelButtonProps,
  onConfirm,
  onCancel,
  disabled,
  placement = "top",
  focusAfter,
  children,
}) {
  const { t } = useTranslation();
  const { token } = theme.useToken();
  const id = useId();
  const titleId = `tm-confirm-title-${id}`;
  const descId = `tm-confirm-desc-${id}`;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const triggerRef = useRef(null);
  const boxRef = useRef(null);
  // The dialog (or drawer) the asking button is in, for when the action removes the button.
  const container = useRef(null);
  // Read when the action is over; by then this question itself may be gone with its button.
  const after = useRef(focusAfter);
  after.current = focusAfter;

  // Back to the asking button. The action may remove that button a moment later (a list
  // refreshed from the server: browser check 2026-12-16), which drops focus to the page; for a
  // few seconds, if that happens, focus moves to the first control of the dialog it was in.
  const returnFocus = useCallback(() => {
    setTimeout(() => {
      const trigger = triggerRef.current;
      if (trigger?.isConnected) trigger.focus();
      const root = container.current;
      if (!root && !after.current) return;
      const fallback = () => {
        if (!root) {
          const place = after.current?.();
          if (place?.isConnected) place.focus();
          return;
        }
        if (!root.isConnected) return;
        const body = root.querySelector(".ant-modal-body, .ant-drawer-body") || root;
        (body.querySelector(TABBABLE) || root.querySelector(TABBABLE))?.focus();
      };
      let checks = 0;
      const watch = () => {
        // A button that is switched off is as gone as one that was removed: it cannot take focus.
        const usable = Boolean(trigger?.isConnected && !trigger.disabled);
        const lost = !usable && (!document.activeElement || document.activeElement === document.body);
        if (lost) return fallback();
        if (usable && document.activeElement !== trigger) return; // the person moved on
        if (checks++ < 30) setTimeout(watch, 100);
      };
      watch();
    }, 0);
  }, []);

  // Focus the safe choice once the question is on screen (the popover renders a moment later).
  useEffect(() => {
    if (!open) return undefined;
    let tries = 0;
    let timer;
    const focusCancel = () => {
      const cancel = boxRef.current?.querySelector("[data-confirm-cancel]");
      if (cancel) {
        // The popover's own wrapper says role="tooltip"; the question inside it is the dialog.
        cancel.closest("[role=tooltip]")?.removeAttribute("role");
        cancel.focus();
      } else if (tries++ < 10) timer = setTimeout(focusCancel, 30);
    };
    timer = setTimeout(focusCancel, 0);
    return () => clearTimeout(timer);
  }, [open]);

  const close = useCallback(
    (refocus) => {
      setOpen(false);
      if (refocus) returnFocus();
    },
    [returnFocus]
  );

  const cancel = (event) => {
    close(true);
    onCancel?.(event);
  };

  const confirm = async (event) => {
    const result = onConfirm?.(event);
    if (result && typeof result.then === "function") {
      setBusy(true);
      try {
        await result;
      } finally {
        setBusy(false);
      }
    }
    close(true);
  };

  const onKeyDown = (event) => {
    if (event.key === "Escape") {
      // Only the question closes, not the dialog it was asked in.
      event.stopPropagation();
      event.preventDefault();
      cancel(event);
      return;
    }
    if (event.key === "Tab") {
      const buttons = [...(boxRef.current?.querySelectorAll(TABBABLE) || [])];
      if (!buttons.length) return;
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      }
      event.stopPropagation();
    }
  };

  if (disabled || !isValidElement(children)) return children ?? null;

  const trigger = cloneElement(children, {
    ref: (node) => {
      triggerRef.current = node;
      const { ref } = children;
      if (typeof ref === "function") ref(node);
      else if (ref && typeof ref === "object") ref.current = node;
    },
    "aria-haspopup": "dialog",
    "aria-expanded": open,
  });

  const content = (
    <div
      ref={boxRef}
      role="alertdialog"
      aria-modal="false"
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      className="tm-confirm"
      style={{ maxWidth: 320 }}
      onKeyDown={onKeyDown}
    >
      <div className="tm-confirm__message" style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
        <ExclamationCircleFilled className="tm-confirm__icon" aria-hidden style={{ color: token.colorWarning, marginTop: 4 }} />
        <div>
          <div id={titleId} className="tm-confirm__title" style={{ fontWeight: 600 }}>{title}</div>
          {description ? <div id={descId} className="tm-confirm__description" style={{ marginTop: 4 }}>{description}</div> : null}
        </div>
      </div>
      <div className="tm-confirm__buttons" style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 12 }}>
        <Button size="small" data-confirm-cancel="" {...cancelButtonProps} onClick={cancel}>
          {cancelText || t("common.cancel", "Cancel")}
        </Button>
        <Button size="small" type="primary" loading={busy} {...okButtonProps} onClick={confirm}>
          {okText || t("common.ok", "OK")}
        </Button>
      </div>
    </div>
  );

  return (
    <Popover
      open={open}
      trigger="click"
      placement={placement}
      content={content}
      // Inside the dialog or drawer it was asked in (E-1): a dialog that finishes opening moves
      // focus back into itself unless focus is already inside it, so a question shown in a
      // body-level layer lost focus to the dialog and Escape no longer reached it.
      getPopupContainer={(node) => node?.closest?.(".ant-modal-wrap, .ant-drawer-content-wrapper") || document.body}
      onOpenChange={(next) => {
        if (next) container.current = triggerRef.current?.closest("[role=dialog], .ant-drawer-content") || null;
        // A click outside closes the question and leaves focus where the click put it.
        setOpen(next);
      }}
    >
      {trigger}
    </Popover>
  );
}

AccessibleConfirm.propTypes = {
  title: PropTypes.node.isRequired,
  description: PropTypes.node,
  okText: PropTypes.node,
  cancelText: PropTypes.node,
  okButtonProps: PropTypes.object,
  cancelButtonProps: PropTypes.object,
  onConfirm: PropTypes.func,
  onCancel: PropTypes.func,
  disabled: PropTypes.bool,
  placement: PropTypes.string,
  focusAfter: PropTypes.func,
  children: PropTypes.node,
};
