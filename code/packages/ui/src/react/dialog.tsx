import { Dialog as RDialog } from "radix-ui";
import { isValidElement, useId, useRef, type HTMLAttributes, type ReactNode } from "react";
import { IconButton } from "./controls";
import { cx, Icon } from "./shared";

/* The one dialog: tinted icon tile, title and subtitle, body in a grey well, optional hint under the body, and an action-row-only footer. Behaviour (focus, Escape, scrim) comes from Radix; Modal adds the scrim. */

export interface DialogProps extends Omit<HTMLAttributes<HTMLDivElement>, "title"> {
  title: string;
  /** Action buttons only (32 px high); the footer supplies the 16 px padding, fill and divider. */
  footer?: ReactNode;
  /** Small line under the body text; never goes in the footer. */
  hint?: ReactNode;
  /** Line under the title. A body that is plain text or one paragraph is drawn here too. */
  sub?: ReactNode;
  /** Glyph for the 36 px tile before the title. */
  icon?: ReactNode;
  /** Tile colour: accent by default, orange for cautions, red for failures and removals. */
  iconTone?: "accent" | "info" | "purple" | "orange" | "red" | undefined;
  width?: number;
  onClose?: () => void;
  titleId?: string;
}

function Parts({
  title,
  sub,
  hint,
  icon,
  iconTone,
  footer,
  titleId,
  close,
  children,
}: Pick<DialogProps, "title" | "sub" | "hint" | "icon" | "iconTone" | "footer" | "children"> & { titleId?: string | undefined; close: ReactNode }) {
  const text = typeof children === "string" || (isValidElement(children) && children.type === "p");
  return (
    <>
      <div className="lm-dialog__head">
        <span className={cx("lm-dialog__icon", iconTone && `lm-dialog__icon--${iconTone}`)}>{icon ?? <Icon name="info-circle" size={18} />}</span>
        <div className="lm-dialog__text">
          {titleId === undefined ? (
            <RDialog.Title className="lm-dialog__title">{title}</RDialog.Title>
          ) : (
            <h2 id={titleId} className="lm-dialog__title">
              {title}
            </h2>
          )}
          {sub ? <div className="lm-dialog__body">{sub}</div> : null}
          {text ? <div className="lm-dialog__body">{children}</div> : null}
          {hint ? <p className="lm-dialog__hint">{hint}</p> : null}
        </div>
        {close}
      </div>
      {text || !children ? null : <div className="lm-dialog__well">{children}</div>}
      {footer ? <div className="lm-dialog__foot">{footer}</div> : null}
    </>
  );
}

/** The dialog surface (no scrim, no focus handling); Modal adds those. */
export function Dialog({ title, sub, footer, hint, icon, iconTone, width, onClose, titleId, children, className, style, ...rest }: DialogProps) {
  const autoId = useId();
  const id = titleId ?? autoId;
  const close = onClose ? <IconButton name="x" label="Close" size={24} onClick={onClose} /> : null;
  return (
    <div className={cx("lm-dialog", className)} style={{ width, ...style }} role="dialog" aria-modal="true" aria-labelledby={id} {...rest}>
      <Parts title={title} sub={sub} hint={hint} icon={icon} iconTone={iconTone} footer={footer} titleId={id} close={close}>
        {children}
      </Parts>
    </div>
  );
}

export interface ModalProps extends Omit<DialogProps, "titleId" | "onClose"> {
  open: boolean;
  onClose: () => void;
}

/** The control to give focus back to. A menu item is gone once its menu closes, so the menu's own trigger stands in for it. */
export function openerOf(active: Element | null): HTMLElement | null {
  const menu = active?.closest('[role="menu"]');
  const by = menu?.getAttribute("aria-labelledby");
  return (by ? document.getElementById(by) : (active as HTMLElement | null)) ?? null;
}

/** Scrim + dialog on Radix Dialog: focus moves in (to the element marked data-autofocus, else the first control), Tab is trapped, Escape and scrim click close, focus returns to the opener. */
export function Modal({ open, onClose, title, sub, footer, hint, icon, iconTone, width, children, className, style }: ModalProps) {
  // Radix returns focus only to a Dialog.Trigger; this modal is opened from state, so remember the opener.
  const opener = useRef<HTMLElement | null>(null);
  // Read during render: an autoFocus field inside the dialog takes focus before any effect of this component runs.
  const wasOpen = useRef(false);
  if (open !== wasOpen.current) {
    wasOpen.current = open;
    if (open && typeof document !== "undefined") opener.current = openerOf(document.activeElement);
  }
  return (
    <RDialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <RDialog.Overlay className="lm-scrim">
        <RDialog.Content
          aria-describedby={undefined}
          // The safe action carries data-autofocus and takes the initial focus instead of the close button; the ring still shows for keyboard focus only.
          onOpenAutoFocus={(e) => {
            const safe = e.currentTarget instanceof HTMLElement ? e.currentTarget.querySelector<HTMLElement>("[data-autofocus]") : null;
            if (!safe) return;
            e.preventDefault();
            // the ring is for keyboard focus only: keep it off when the dialog was opened with the mouse
            safe.focus({ focusVisible: opener.current?.matches(":focus-visible") ?? false } as FocusOptions);
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            opener.current?.focus?.();
          }}
          className={cx("lm-dialog", className)}
          style={{ width, ...style }}
        >
          <Parts
            title={title}
            sub={sub}
            hint={hint}
            icon={icon}
            iconTone={iconTone}
            footer={footer}
            close={
              <RDialog.Close asChild>
                <IconButton name="x" label="Close" size={24} />
              </RDialog.Close>
            }
          >
            {children}
          </Parts>
        </RDialog.Content>
      </RDialog.Overlay>
    </RDialog.Root>
  );
}
