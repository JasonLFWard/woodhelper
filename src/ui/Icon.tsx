import type { ReactNode } from 'react';

/** Line drawings on a 20 by 20 grid. They carry no text, so every button still needs its own name. */
const ICONS = {
  logo: <path d="M3 5.5 10 2l7 3.5v9L10 18l-7-3.5zM3 5.5 10 9l7-3.5M10 9v9M6.5 3.8l7 3.5" />,
  new: <path d="M5 2.5h6.5L15.5 6.5v11H5zM11.5 2.5v4h4M10.2 9.5v5M7.7 12h5" />,
  open: <path d="M2.5 15.5v-11h5l1.5 2h7v2.5M2.5 15.5 5 9h13l-2.5 6.5z" />,
  save: <path d="M10 3v9M6.5 8.8 10 12.3l3.5-3.5M3.5 13v3.5h13V13" />,
  undo: <path d="M7 4 3.5 7.5 7 11M3.5 7.5H12a4.3 4.3 0 0 1 0 8.6H8" />,
  redo: <path d="M13 4l3.5 3.5L13 11M16.5 7.5H8a4.3 4.3 0 0 0 0 8.6h4" />,
  print: <path d="M6 7V2.8h8V7M6 14.5H3.2V7h13.6v7.5H14M6 11.5h8v5.7H6z" />,
  select: <path d="M5 2.8v12.7l3.3-3 2.3 4.7 2.1-1-2.3-4.6 4.5-.4z" />,
  box: <path d="M3.5 6.5 10 3.3l6.5 3.2v7.2L10 17l-6.5-3.3zM3.5 6.5 10 9.8l6.5-3.3M10 9.8V17" />,
  cylinder: <path d="M4.5 5.5c0-3.3 11-3.3 11 0s-11 3.3-11 0v9c0 3.3 11 3.3 11 0v-9" />,
  joints: <path d="M2.5 4.5h6v3.7h3.5v3.6H8.5v3.7h-6zM17.5 4.5h-5.6M17.5 15.5h-5.6M17.5 4.5v11M14.5 8.2h-2.5M14.5 11.8h-2.5M14.5 8.2v3.6" />,
  addBox: <path d="M10.5 17 3.5 13.7V6.5L10 3.3l6.5 3.2v3M3.5 6.5 10 9.8l6.5-3.3M10 9.8v3M15 12v6M12 15h6" />,
  panel: <path d="M2.5 10.5 11 6l6.5 3.3L9 14zM2.5 10.5v2L9 16l8.5-4.7v-2M9 14v2" />,
  board: <path d="M2.5 12.5 14 5l3.5 1.8L6 14.5zM2.5 12.5v2.2L6 16.7l11.5-7.6V6.8M6 14.5v2.2" />,
  table: <path d="M2.5 6.5 7 4h10.5L13 6.5zM2.5 6.5v2H13v-2M13 8.5 17.5 6V4M4 8.5V17M11.5 8.5V17M16 7v6.5" />,
  assembly: <path d="M7 3h6v5H7zM2.5 12h6v5h-6zM11.5 12h6v5h-6zM10 8v2M5.5 12v-2h9v2" />,
  full: <path d="M3 6.5h6V17H3zM11 3h6v14h-6z" fill="currentColor" fillOpacity=".25" />,
  faded: (
    <>
      <path d="M3 6.5h6V17H3z" fill="currentColor" fillOpacity=".25" />
      <path d="M11 3h6v14h-6z" strokeDasharray="1.5 2" />
    </>
  ),
  alone: <path d="M7 5.5h6v9H7zM2.5 6V3h3M14.5 3h3v3M17.5 14v3h-3M5.5 17h-3v-3" />,
  exploded: <path d="M7.5 7.5h5v5h-5zM5.5 5.5l-3-3M2.5 5V2.5H5M14.5 5.5l3-3M15 2.5h2.5V5M5.5 14.5l-3 3M2.5 15v2.5H5M14.5 14.5l3 3M17.5 15v2.5H15" />,
  minus: <path d="M5 10h10" />,
  plus: <path d="M5 10h10M10 5v10" />,
  fit: <path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4M7 7.5h6v5H7z" />,
  chevron: <path d="m8 6 4 4-4 4" />,
  close: <path d="m5.5 5.5 9 9M14.5 5.5l-9 9" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" viewBox="0 0 20 20" width={size} height={size} aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}
