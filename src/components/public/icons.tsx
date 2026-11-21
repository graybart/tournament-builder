// Small inline icons (no icon font or library to download). All take className and are aria-hidden.
type P = { className?: string; filled?: boolean };
const base = "shrink-0";
const svg = (className: string | undefined, children: React.ReactNode, fill = "none") => (
  <svg
    viewBox="0 0 24 24"
    fill={fill}
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
    className={`${base} ${className ?? "size-5"}`}
  >
    {children}
  </svg>
);

export const StarIcon = ({ className, filled }: P) =>
  svg(className, <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z" />, filled ? "currentColor" : "none");
export const TeamsIcon = ({ className }: P) =>
  svg(
    className,
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5" />
      <path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c2 .7 3.2 2.4 3.5 5.2" />
    </>,
  );
export const LayersIcon = ({ className }: P) =>
  svg(
    className,
    <>
      <path d="m12 3 9 5-9 5-9-5z" />
      <path d="m3 13 9 5 9-5" />
    </>,
  );
export const GridIcon = ({ className }: P) =>
  svg(
    className,
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 10h18M3 15h18M9 4v16" />
    </>,
  );
export const MoreIcon = ({ className }: P) =>
  svg(
    className,
    <>
      <circle cx="5" cy="12" r="1.2" fill="currentColor" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" />
      <circle cx="19" cy="12" r="1.2" fill="currentColor" />
    </>,
  );
export const DotsVIcon = ({ className }: P) =>
  svg(
    className,
    <>
      <circle cx="12" cy="5" r="1.2" fill="currentColor" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" />
      <circle cx="12" cy="19" r="1.2" fill="currentColor" />
    </>,
  );
export const ChevronRight = ({ className }: P) => svg(className, <path d="m9 5 7 7-7 7" />);
export const ChevronLeft = ({ className }: P) => svg(className, <path d="m15 5-7 7 7 7" />);
export const ChevronDown = ({ className }: P) => svg(className, <path d="m5 9 7 7 7-7" />);
export const VolleyballIcon = ({ className }: P) =>
  svg(
    className,
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 3c-1 4 0 7 3 9M21 12c-4-1-7 0-9 3M7 19.5c2-3.5 2.5-6.5 1-10" />
    </>,
  );
export const WhistleIcon = ({ className }: P) =>
  svg(
    className,
    <>
      <path d="M3 10h9l6-3v3a5 5 0 1 1-9.6 2" />
      <circle cx="13" cy="15" r="1" fill="currentColor" />
    </>,
  );
export const TvIcon = ({ className }: P) =>
  svg(
    className,
    <>
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <path d="m8 3 4 3 4-3M10 10v4l3.5-2z" />
    </>,
  );
export const InfoIcon = ({ className }: P) =>
  svg(
    className,
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6M12 7.5v.5" />
    </>,
  );
export const SearchIcon = ({ className }: P) =>
  svg(
    className,
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-4.2-4.2" />
    </>,
  );
export const ExpandIcon = ({ className }: P) => svg(className, <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />);
export const CloseIcon = ({ className }: P) => svg(className, <path d="M6 6l12 12M18 6 6 18" />);
export const ClockIcon = ({ className }: P) =>
  svg(
    className,
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>,
  );
export const LockIcon = ({ className }: P) =>
  svg(
    className,
    <>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>,
  );
