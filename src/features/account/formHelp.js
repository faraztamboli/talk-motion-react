/**
 * Form helpers for the account pages.
 *
 * `forgiveOnEdit(form)`: as soon as someone edits a field that shows an error, the error goes
 * away (it is checked again when they leave the field or submit). Fixing a mistake feels
 * instant, and the page doesn't jump at the moment they tap the button.
 *
 * `keepFocus`: pressing a submit button doesn't take focus from the field first, so the
 * field's on-leave check can't move the button out from under the finger or pointer.
 */
export function forgiveOnEdit(form) {
  return (changed) => {
    const fixes = Object.keys(changed || {})
      .filter((name) => form.getFieldError(name).length > 0)
      .map((name) => ({ name, errors: [] }));
    if (fixes.length) form.setFields(fixes);
  };
}

export const keepFocus = { onMouseDown: (e) => e.preventDefault() };
