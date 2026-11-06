// Design constants and shared primitives — copied from the Shipping Dashboard (which copies Stanley),
// so all three apps look alike. Shipping-specific helpers at the bottom are unused here but kept in step.
/* eslint-disable react-refresh/only-export-components */

export const P = "#185FA5", PL = "#E6F1FB", DG = "#E24B4A", DL = "#FCEBEB", SG = "#3B6D11", SL = "#EAF3DE", WG = "#BA7517", WL = "#FAEEDA";
export const GR = "#5F6368", GL = "#EEEFF1";
export const BDR = "1px solid #ebebeb";
export const BDRS = "1px solid #d8d8d8";
export const RAD = "var(--border-radius-md)";
export const RADL = "var(--border-radius-lg)";

export const Pill = ({ label, color, bg, title }) => (
  <span title={title} style={{ display: "inline-block", background: bg, color, fontSize: 12, fontWeight: 600, padding: "2px 8px", borderRadius: 99, whiteSpace: "nowrap" }}>{label}</span>
);

export function Inp({ value, onChange, type = "text", disabled = false, style = {}, placeholder, min, autoFocus, list }) {
  return <input type={type} value={value ?? ""} onChange={e => onChange(e.target.value)} disabled={disabled}
    placeholder={placeholder} min={min} autoFocus={autoFocus} list={list} autoComplete={list ? "off" : undefined}
    style={{ width: "100%", fontSize: 13, boxSizing: "border-box", ...style }} />;
}

export function Sel({ value, onChange, options, disabled = false, style = {} }) {
  return <select value={value ?? ""} onChange={e => onChange(e.target.value)} disabled={disabled}
    style={{ width: "100%", fontSize: 13, boxSizing: "border-box", ...style }}>
    {options.map(o => <option key={o.value ?? o} value={o.value ?? o}>{o.label ?? o}</option>)}
  </select>;
}

export const LF = ({ label, children }) => (
  <div>
    <div style={{ fontSize: 11, color: "var(--color-text-secondary)", marginBottom: 2 }}>{label}</div>
    {children}
  </div>
);

export const TH = ({ children, w, onClick, sorted }) => (
  <th onClick={onClick} style={{ padding: "9px 10px", fontSize: 13, fontWeight: 600, textAlign: "left", color: "var(--color-text-secondary)", borderBottom: "2px solid var(--color-border-tertiary)", whiteSpace: "nowrap", width: w, cursor: onClick ? "pointer" : "default", userSelect: "none", position: "sticky", top: 0, background: "var(--color-background-secondary)", zIndex: 1 }}>
    {children}{sorted ? (sorted === "asc" ? " ▲" : " ▼") : ""}
  </th>
);

// Table cells: 14px, medium weight for readability on the shipping floor
export const TD = ({ children, style = {} }) => (
  <td style={{ padding: "8px 10px", fontSize: 14, fontWeight: 500, verticalAlign: "middle", borderBottom: BDR, color: "var(--color-text-primary)", ...style }}>{children}</td>
);

// Row tint class for a board row (see .grid rules in index.css):
// shipped → green, late → red, on hold → amber; otherwise the every-other-row shading
export const rowTint = (o) =>
  ["Shipped", "Split Ship"].includes(o.status) ? "t-good"
  : o.on_hold ? "t-warn"
  : o.days_late > 0 ? "t-bad"
  : "";

// Days late, escalating like the scheduling app's severity colors: 1 day amber, 2–4 orange, 5+ red
const SER = "#B4471C", SERL = "#FDEEE6";
export function LateBadge({ days }) {
  if (!(days > 0)) return null;
  const [fg, bg] = days >= 5 ? [DG, DL] : days >= 2 ? [SER, SERL] : [WG, WL];
  return <Pill label={`${days} day${days > 1 ? "s" : ""} late`} color={fg} bg={bg} />;
}

export function Modal({ onClose, children, width = 400 }) {
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.35)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 400 }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div style={{ background: "var(--color-background-primary)", borderRadius: RADL, padding: "1.5rem", width, maxWidth: "calc(100vw - 32px)", border: BDRS, maxHeight: "85vh", overflowY: "auto" }}>{children}</div>
    </div>
  );
}

export const btn = (primary = false, extra = {}) => ({
  fontSize: 13, padding: "6px 14px", cursor: "pointer", borderRadius: RAD,
  border: primary ? "none" : BDRS, background: primary ? P : "transparent", color: primary ? "#fff" : "var(--color-text-primary)",
  ...extra,
});

export const centered = { display: "flex", alignItems: "center", justifyContent: "center", height: "100vh", fontFamily: "var(--font-sans)", background: "var(--color-background-secondary)" };
export const card = { width: 340, maxWidth: "calc(100vw - 32px)", boxSizing: "border-box", border: BDRS, borderRadius: RADL, padding: "2rem", background: "var(--color-background-primary)" };

// Status dropdown colors (stakeholder notes): Shipped / Split Ship green, Backorder / Production Delay red,
// Redate amber, Complete/Not Shipped and Not Started grey
export const STATUSES = ["Not Started", "Shipped", "Split Ship", "Backorder", "Production Delay", "Redate", "Complete/Not Shipped"];
export const STATUS_COLOR = {
  "Shipped": [SG, SL], "Split Ship": [SG, SL],
  "Backorder": [DG, DL], "Production Delay": [DG, DL],
  "Redate": [WG, WL],
  "Complete/Not Shipped": [GR, GL], "Not Started": [GR, GL],
};

// Production / upholstery light: red, green, or nothing at all (no production on the order)
export function Light({ value, title }) {
  if (value !== "red" && value !== "green") return <span aria-label="no production" style={{ display: "inline-block", width: 14 }} />;
  return <span title={title} aria-label={value} style={{ display: "inline-block", width: 14, height: 14, borderRadius: 99, background: value === "green" ? "#3FA34D" : DG, boxShadow: "0 0 0 2px var(--color-background-primary)" }} />;
}

// The plant's time zone — keep in step with ship_settings.time_zone in the database
export const TZ = "America/Los_Angeles";
// YYYY-MM-DD of a timestamp in the plant's time zone (for "was this done before today?")
export const pacificDate = (ts) => (ts ? new Date(ts).toLocaleDateString("en-CA", { timeZone: TZ }) : null);

// Read-only green check (e.g. production staged on an earlier day)
export const CheckMark = ({ title }) => (
  <span title={title} aria-label="done" style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 20, height: 20, borderRadius: 4, background: SG, color: "#fff", fontSize: 13, fontWeight: 700 }}>✓</span>
);

// "Oct 7" from YYYY-MM-DD without time-zone shifts
export const fmtDate = (iso) => {
  if (!iso) return "";
  const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
};
