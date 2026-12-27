/** Small line icons. They are decorative: the button or text beside them carries the meaning. */
const PATHS = {
  cart: "M3 4h2l2.5 11h10l2-8H6M9 20h.01M16 20h.01",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 20c1-3.5 4-5 8-5s7 1.5 8 5",
  mic: "M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM5 11a7 7 0 0 0 14 0M12 18v3",
  stop: "M7 7h10v10H7Z",
  send: "M12 19V5M6 11l6-6 6 6",
  close: "M6 6l12 12M18 6 6 18",
  back: "M19 12H5M11 6l-6 6 6 6",
  friends: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20c.7-3.5 3-5 6.5-5s5.8 1.5 6.5 5M16 4.300a3.5 3.5 0 0 1 0 6.400M18 15.300c2 .7 3.1 2.2 3.5 4.7",
  check: "M5 12.500l4.5 4.500L19 7.5",
};

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

/** The name with its mark: a bowl with a genie's curl of steam. */
export function Brand() {
  return (
    <p className="brand">
      <svg viewBox="4 3 24 27" width="26" height="28" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
        <path d="M6 17h20a10 9 0 0 1-20 0Z" fill="currentColor" stroke="none" /><path d="M13 27h6M16 14c-4-2.5 3.5-4.5 0-8.5" />
      </svg>
      Twiggy Genie
    </p>
  );
}

/** The green, brown or yellow mark Indian menus use, always with its word. */
export function VegMark({ type }: { type: string }) {
  const label = { veg: "Veg", egg: "Egg", nonveg: "Non-veg" }[type] ?? type;
  return <span className={`veg ${type}`}>{label}</span>;
}
