import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { TX_TYPE_LABELS } from "../ui/format.ts";
import { useNarrow } from "../ui/useNarrow.ts";
import { type TxType, TYPE_GROUPS } from "./txTypes.ts";

// "Add transaction" in the menu frame (docs/ui.md). On a computer a split button: the main part opens the form (Buy),
// ▾ a menu of every type, grouped as the form's Type dropdown. On a phone "+" opens a sheet from the bottom with the
// types as large buttons. Picking a type opens the form with it chosen.

export function AddTransactionButton({ onAdd }: { onAdd: (type?: TxType) => void }) {
  const narrow = useNarrow();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  };
  const pick = (t: TxType) => {
    close(false);
    onAdd(t);
  };
  // Phone ↔ computer (rotation, a resized window): the open menu or sheet would belong to the other layout.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on the layout's change only
  useEffect(() => setOpen(false), [narrow]);

  if (narrow)
    return (
      <>
        <button
          ref={trigger}
          type="button"
          className="primary add-tx"
          onClick={() => setOpen(true)}
          aria-label="Add transaction"
          aria-haspopup="dialog"
          data-testid="tx-add"
        >
          <span aria-hidden>+</span>
        </button>
        {open && <TypeSheet onPick={pick} onClose={() => close()} />}
      </>
    );
  return (
    <div className="add-tx-split">
      <button type="button" className="primary add-tx-main" onClick={() => onAdd()} data-testid="tx-add">
        Add transaction
      </button>
      <button
        ref={trigger}
        type="button"
        className="primary add-tx-more"
        onClick={() => setOpen((o) => !o)}
        aria-label="Add a transaction of type…"
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid="tx-add-menu"
      >
        <span aria-hidden>▾</span>
      </button>
      {open && trigger.current && <TypeMenu anchor={trigger.current} onPick={pick} onClose={close} />}
    </div>
  );
}

/** The computer's menu, under ▾ (in <body>, fixed: the sidebar scrolls and would cut it off). */
function TypeMenu({
  anchor,
  onPick,
  onClose,
}: {
  anchor: HTMLElement;
  onPick: (t: TxType) => void;
  onClose: (refocus?: boolean) => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    const r = anchor.closest(".add-tx-split")?.getBoundingClientRect() ?? anchor.getBoundingClientRect();
    setPos({ top: r.bottom + 4, left: r.left });
  }, [anchor]);
  // The first type gets the focus, so the arrow keys and Escape work at once.
  useEffect(() => {
    if (pos) menu.current?.querySelector<HTMLButtonElement>("[role=menuitem]")?.focus();
  }, [pos]);
  // A click outside closes it (not on ▾ itself, which toggles it).
  useEffect(() => {
    const down = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !anchor.contains(t)) onClose(false);
    };
    document.addEventListener("mousedown", down);
    return () => document.removeEventListener("mousedown", down);
  }, [anchor, onClose]);
  const onKeyDown = (e: KeyboardEvent) => {
    const items = [...(menu.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? [])];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    const go = (j: number) => items[(j + items.length) % items.length]?.focus();
    if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      go(i + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      go(i - 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      go(0);
    } else if (e.key === "End") {
      e.preventDefault();
      go(-1);
    }
  };
  if (!pos) return null;
  return createPortal(
    <div
      ref={menu}
      className="add-tx-menu"
      role="menu"
      aria-label="Transaction type"
      style={{ top: pos.top, left: pos.left }}
      onKeyDown={onKeyDown}
      data-testid="tx-type-menu"
    >
      {TYPE_GROUPS.map((g) => (
        // biome-ignore lint/a11y/useSemanticElements: a group of menu items, not a form fieldset
        <div key={g.label} role="group" aria-label={g.label}>
          <div className="add-tx-menu-group" aria-hidden>
            {g.label}
          </div>
          {g.types.map((t) => (
            <button
              key={t}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => onPick(t)}
              data-testid={`tx-add-type-${t}`}
            >
              {TX_TYPE_LABELS[t] ?? t}
            </button>
          ))}
        </div>
      ))}
    </div>,
    document.body,
  );
}

/** The phone's sheet: a heading per group, its types as large buttons in a grid. */
function TypeSheet({ onPick, onClose }: { onPick: (t: TxType) => void; onClose: () => void }) {
  const sheet = useRef<HTMLDivElement>(null);
  // Focus in the sheet, so Escape reaches it.
  useEffect(() => sheet.current?.focus(), []);
  return createPortal(
    // biome-ignore lint/a11y/noStaticElementInteractions: a tap outside the sheet closes it; Escape does the same
    <div
      className="sheet-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div
        ref={sheet}
        tabIndex={-1}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Add a transaction"
        data-testid="tx-type-sheet"
      >
        <header className="sheet-header">
          <h3>Add a transaction</h3>
          <button type="button" className="chart-panel-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>
        <div className="sheet-list type-sheet-list">
          {TYPE_GROUPS.map((g) => (
            <section key={g.label} aria-label={g.label}>
              <h4 className="sheet-group">{g.label}</h4>
              <div className="type-grid">
                {g.types.map((t) => (
                  <button
                    key={t}
                    type="button"
                    className="type-tile"
                    onClick={() => onPick(t)}
                    data-testid={`tx-add-type-${t}`}
                  >
                    {TX_TYPE_LABELS[t] ?? t}
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
