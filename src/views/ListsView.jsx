// Lists (Admin): the dropdown choices and the aging threshold. One value per line.
import { useState } from "react";
import { updateSettings } from "../supabase.js";
import { DG, BDRS, RAD, LF, btn } from "../ui.jsx";
import { fthk } from "./RackView.jsx";

const TA = ({ value, onChange, rows = 8 }) => (
  <textarea value={value} onChange={e => onChange(e.target.value)} rows={rows}
    style={{ width: "100%", boxSizing: "border-box", fontSize: 13, fontFamily: "var(--mono)", border: BDRS, borderRadius: RAD, padding: 6, background: "var(--color-background-primary)", color: "var(--color-text-primary)" }} />
);
const lines = s => s.split("\n").map(x => x.trim()).filter(Boolean);

export default function ListsView({ settings, onChanged, onError }) {
  const [materials, setMaterials] = useState(settings.materials.join("\n"));
  const [finishes, setFinishes] = useState(settings.finishes.join("\n"));
  const [locations, setLocations] = useState(settings.locations.join("\n"));
  const [thicknesses, setThicknesses] = useState(settings.thicknesses.map(Number).join("\n"));
  const [aging, setAging] = useState(String(settings.aging_days));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const save = async () => {
    const th = lines(thicknesses).map(Number);
    if (th.some(n => !(n > 0))) return setMsg("Thicknesses must be decimal inches, e.g. 0.75 for 3/4\".");
    if (!lines(materials).length || !lines(locations).length) return setMsg("Materials and locations can't be empty.");
    setBusy(true); setMsg("");
    const r = await updateSettings({ materials: lines(materials), finishes: lines(finishes), locations: lines(locations), thicknesses: th, aging_days: Number(aging) || settings.aging_days });
    setBusy(false);
    if (r.error) onError(r.error); else { setMsg("Saved."); onChanged(); }
  };

  return (
    <div style={{ height: "100%", overflowY: "auto", maxWidth: 900 }}>
      <div style={{ fontSize: 15, fontWeight: 500 }}>Dropdown lists</div>
      <div style={{ fontSize: 12, color: "var(--color-text-secondary)", margin: "2px 0 14px", lineHeight: 1.5 }}>
        One value per line. Existing remnants keep whatever value they have, even if you remove it from a list.
        Standard finishes are suggestions; any typed finish is accepted when logging.
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 14 }}>
        <LF label="Materials"><TA value={materials} onChange={setMaterials} /></LF>
        <LF label="Standard finishes"><TA value={finishes} onChange={setFinishes} rows={12} /></LF>
        <LF label="Bins / locations"><TA value={locations} onChange={setLocations} /></LF>
        <div>
          <LF label={`Thicknesses (decimal inches → ${lines(thicknesses).map(x => fthk(Number(x))).join(", ") || "…"})`}><TA value={thicknesses} onChange={setThicknesses} rows={5} /></LF>
          <div style={{ marginTop: 10 }}><LF label="Flag Available pieces sitting more than (days)"><input type="number" min={1} value={aging} onChange={e => setAging(e.target.value)} style={{ width: 100, fontSize: 13 }} /></LF></div>
        </div>
      </div>
      {msg && <div style={{ fontSize: 12, color: msg === "Saved." ? "var(--accent-text)" : DG, marginTop: 10 }}>{msg}</div>}
      <div style={{ marginTop: 14 }}><button onClick={save} disabled={busy} style={btn(true)}>{busy ? "Saving…" : "Save lists"}</button></div>
    </div>
  );
}
