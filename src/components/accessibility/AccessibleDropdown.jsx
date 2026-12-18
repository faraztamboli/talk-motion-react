import React, { cloneElement, useCallback, useEffect, useId, useRef, useState } from "react";
import PropTypes from "prop-types";
import { Dropdown } from "antd";

/**
 * A menu button (Deaf-first closure, 2026-12-16): antd's Dropdown with what a keyboard needs.
 *
 * antd 5.6 opens a menu with Enter or Space on its button but leaves focus on the button, so
 * ArrowDown does nothing and Tab closes the menu: Rename, Move and Delete on a course page needed
 * a mouse (independent review, also on main). This wrapper:
 * - names the button as a menu button: aria-haspopup="menu", aria-expanded, aria-controls;
 * - moves focus to the first item when the menu opens, so arrow keys, Home/End, Enter and Escape
 *   work (antd's menu handles them; Escape and Tab return to the button);
 * - puts focus back on the button before an item's action runs, so a dialog the item opens
 *   returns focus to the button when it closes (the item itself is gone by then);
 * - closes the menu when an item is chosen. The menu's `open` is always controlled here, and
 *   antd 5.6 closes a menu after a mouse click only through its own state, without calling
 *   onOpenChange: the menu stayed open above the dialog the item opened (reviewer, D-3).
 *   An item chosen with Enter does not reopen it: focus is on the button by then, and Chrome
 *   would click whatever has focus when the key's default action runs (browser check on 1a345d9).
 *
 * Use it like antd's Dropdown with a `menu`. Other props pass through.
 */
export default function AccessibleDropdown({ children, menu, open: openProp, onOpenChange, ...props }) {
  const [openState, setOpenState] = useState(false);
  const open = openProp ?? openState;
  const menuId = `tm-menu-${useId().replace(/:/g, "")}`;
  const triggerRef = useRef(null);
  // An item with its own onClick also reaches the menu's onClick: close once per choice.
  const closedRef = useRef(false);
  // Set for the moment an item is chosen: a request to open in that moment is the same key or
  // click reaching the button, not the person asking again.
  const choosingRef = useRef(false);

  const change = useCallback(
    (next, info) => {
      if (next && choosingRef.current) return;
      if (openProp === undefined) setOpenState(next);
      onOpenChange?.(next, info);
    },
    [openProp, onOpenChange]
  );

  // First item once the menu is on the page (antd renders it on the next frames).
  useEffect(() => {
    if (!open) return undefined;
    closedRef.current = false;
    let tries = 0;
    let timer;
    const focusFirst = () => {
      const list = document.getElementById(menuId);
      const item = list?.querySelector('[role="menuitem"]:not([aria-disabled="true"])');
      if (item) item.focus();
      else if (tries++ < 10) timer = setTimeout(focusFirst, 30);
    };
    timer = setTimeout(focusFirst, 0);
    return () => clearTimeout(timer);
  }, [open, menuId]);

  // An item's own onClick runs before the menu's: wrap both, so focus is on the button first.
  // Close first, then focus the button, then run the action (which may open a dialog).
  const back = (info) => {
    const event = info?.domEvent;
    if (event?.type?.startsWith("key")) event.preventDefault();
    choosingRef.current = true;
    setTimeout(() => {
      choosingRef.current = false;
    }, 0);
    if (!closedRef.current) {
      closedRef.current = true;
      change(false, { source: "menu" });
    }
    triggerRef.current?.focus();
  };
  const wrapItems = (items) =>
    items?.map((item) => {
      if (!item || typeof item !== "object") return item;
      const next = { ...item };
      if (item.onClick) next.onClick = (info) => { back(info); item.onClick(info); };
      if (item.children) next.children = wrapItems(item.children);
      return next;
    });
  const onClick = (info) => {
    back(info);
    menu?.onClick?.(info);
  };

  const child = React.Children.only(children);
  const trigger = cloneElement(child, {
    ref: (node) => {
      triggerRef.current = node;
      const { ref } = child;
      if (typeof ref === "function") ref(node);
      else if (ref) ref.current = node;
    },
    "aria-haspopup": "menu",
    "aria-expanded": open,
    "aria-controls": open ? menuId : undefined,
  });

  return (
    <Dropdown {...props} open={open} onOpenChange={change} menu={{ ...menu, items: wrapItems(menu?.items), id: menuId, onClick }}>
      {trigger}
    </Dropdown>
  );
}

AccessibleDropdown.propTypes = {
  children: PropTypes.element.isRequired,
  menu: PropTypes.object.isRequired,
  open: PropTypes.bool,
  onOpenChange: PropTypes.func,
};
