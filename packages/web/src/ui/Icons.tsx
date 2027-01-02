import type { View } from "../app/route.ts";

// Line icons (24 × 24, currentColor) for the menu and buttons.

const paths: Record<
  | View
  | "menu"
  | "close"
  | "logout"
  | "filter"
  | "clear-filters"
  | "update-prices"
  | "back"
  | "edit"
  | "save"
  | "save-as"
  | "check"
  | "trash"
  | "plus"
  | "eye-off"
  | "flag"
  | "undo"
  | "chevron-down",
  string
> = {
  dashboard:
    "M4 3h6a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM15 3h5a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM15 12h5a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1zM4 17h6a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-2a1 1 0 0 1 1-1z",
  // bars per year with a rising line: performance
  performance: "M4 20h16M6 16v-3M11 16v-6M16 16v-4M5 9l5-4 4 3 6-5",
  holdings: "M4 6h16M4 12h16M4 18h10",
  prices: "M3 17l6-6 4 4 8-8M15 7h6v6",
  indicators: "M5 20V10M12 20V4M19 20v-7",
  // scales: hold or sell
  holdsell: "M12 3v18M8 21h8M5 7h14M5 7l-3 7a3 3 0 0 0 6 0zM19 7l-3 7a3 3 0 0 0 6 0z",
  // a receipt: sales
  sales: "M6 3v18l2-1.5 2 1.5 2-1.5 2 1.5 2-1.5 2 1.5V3l-2 1.5L14 3l-2 1.5L10 3 8 4.5zM9 9h6M9 13h6",
  // a form with a percent sign: tax
  tax: "M6 3h12v18H6zM9 15l6-6M9.5 9.5h.01M14.5 14.5h.01",
  // arrows in and out of a box: cash flows
  cashflows: "M4 14v6h16v-6M12 3v11M8 10l4 4 4-4",
  transactions: "M7 4v16M4 17l3 3 3-3M17 20V4M14 7l3-3 3 3",
  notes: "M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h7",
  wiki: "M4 5.5C6.5 4 9.5 4 12 6c2.5-2 5.5-2 8-.5V19c-2.5-1.5-5.5-1.5-8 .5-2.5-2-5.5-2-8-.5zM12 6v13.5",
  // a scatter of bonds over axes: the Catalyst market (yield against maturity)
  catalyst: "M4 4v16h16M8 15h.01M11 11h.01M14 13h.01M17 8h.01M19 11h.01",
  catalystIssuers: "M4 4v16h16M8 15h.01M11 11h.01M14 13h.01M17 8h.01M19 11h.01",
  // a cog (Feather "settings"): the instrument's settings
  instrument:
    "M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z",
  // a pulse line: the jobs' status
  status: "M3 12h4l3-7 4 14 3-7h4",
  menu: "M4 7h16M4 12h16M4 17h16",
  close: "M6 6l12 12M18 6L6 18",
  back: "M19 12H5M11 6l-6 6 6 6",
  logout: "M9 4H5v16h4M16 16l4-4-4-4M20 12H10",
  filter: "M22 3H2l8 9.46V19l4 2v-8.54z",
  "clear-filters": "M13 3H2l8 9.46V19l4 2v-8.54l.9-1.06M22 3l-5 5M17 3l5 5",
  "update-prices": "M12 13v8M8 17l4 4 4-4M20 16.6A5 5 0 0 0 18 7h-1.3A8 8 0 1 0 4 15.3",
  // a pencil: rename
  edit: "M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z",
  // a floppy disk: save into this
  save: "M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2zM17 21v-8H7v8M7 3v5h8",
  // a page with a plus: save as a new one
  "save-as": "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M12 18v-6M9 15h6",
  flag: "M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z M4 22v-7",
  undo: "M9 14 4 9l5-5 M4 9h10.5a5.5 5.5 0 0 1 0 11H11",
  "chevron-down": "m6 9 6 6 6-6",
  check: "M20 6L9 17l-5-5",
  trash: "M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6",
  plus: "M12 5v14M5 12h14",
  // a struck-out eye (Feather "eye-off"): hide
  "eye-off":
    "M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19M14.12 14.12a3 3 0 1 1-4.24-4.24M1 1l22 22",
};

export function Icon({ name, size = 20, className }: { name: keyof typeof paths; size?: number; className?: string }) {
  return (
    <svg
      className={className ? `icon ${className}` : "icon"}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={paths[name]} />
    </svg>
  );
}
