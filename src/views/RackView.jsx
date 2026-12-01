// The rack: search, filter, size-fit, sortable table, and every role's actions.
// mode="rack" shows live pieces (Programmed - Not Cut, Available, Reserved); mode="history" shows Used and Removed.
import { useEffect, useMemo, useState } from "react";
import { logRemnant, updateRemnant, deleteRemnant, fetchHistory } from "../supabase.js";
import { P, PL, DG, DL, SG, SL, WG, WL, GR, GL, BDR, BDRS, RAD, RADL, Pill, Inp, Sel, LF, TH, TD, Modal, btn } from "../ui.jsx";

export const STATUS_COLOR = {
  "Programmed - Not Cut": [P, PL],
  "Available": [SG, SL],
  "Reserved": [WG, WL],
  "Used": [GR, GL],
  "Removed": [DG, DL],
};
const LIVE = ["Programmed - Not Cut", "Available", "Reserved"];

const FRAC = { 0.25: '1/4"', 0.5: '1/2"', 0.75: '3/4"', 1.125: '1 1/8"' };
export const fthk = t => FRAC[Number(t)] || `${t}"`;
const fmtTs = ts => ts ? new Date(ts).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";

// What each role may do (the database triggers enforce the same rules)
export function perms(role) {
  const programmer = ["Programmer", "Production Lead", "Admin"].includes(role);
  return {
    log: programmer, edit: programmer, reserve: programmer, markAvailable: programmer,
    use: role === "CNC Operator" || programmer,
    label: role === "CNC Operator" || programmer,
    remove: ["Production Lead", "Admin"].includes(role),
    del: role === "Admin",
    notes: role !== "View Only" && !!role,
  };
}

const ALL_STATUSES = ["Programmed - Not Cut", "Available", "Reserved", "Used", "Removed"];

// Which statuses a user may move this remnant to (mirrors the rem_remnants_before_update trigger).
// The current status is always listed so the dropdown shows it; picking it again does nothing.
export function statusChoices(r, can) {
  if (can.edit) return ALL_STATUSES.filter(s => s !== "Removed" || can.remove || s === r.status);
  if (can.use) {                                    // CNC Operator
    if (["Available", "Reserved"].includes(r.status)) return [r.status, "Used"];
    if (r.status === "Used") return ["Available", "Used"];
  }
  return [r.status];
}

function StatusSelect({ r, choices, disabled, fg, bg, onPick }) {
  const locked = choices.length <= 1;
  if (locked) return <Pill label={r.status} color={fg} bg={bg} title={r.status_by ? `${r.status_by} · ${fmtTs(r.status_at)}` : ""} />;
  return (
    <select value={r.status} disabled={disabled} onChange={e => onPick(e.target.value)}
      title={r.status_by ? `${r.status_by} · ${fmtTs(r.status_at)}` : "Change status"}
      style={{ fontSize: 12, fontWeight: 600, color: fg, background: bg, border: `1px solid ${bg}`, borderRadius: 999, padding: "2px 22px 2px 10px", cursor: "pointer", appearance: "auto" }}>
      {choices.map(s => <option key={s} value={s}>{s}</option>)}
    </select>
  );
}

export default function RackView({ mode, remnants, settings, access, onChanged, onError }) {
  const can = perms(access.rem_role);
  const [q, setQ] = useState("");
  const [fMat, setFMat] = useState(""); const [fFin, setFFin] = useState(""); const [fThk, setFThk] = useState("");
  const [fLoc, setFLoc] = useState(""); const [fStat, setFStat] = useState("");
  const [needL, setNeedL] = useState(""); const [needW, setNeedW] = useState("");
  const [sort, setSort] = useState({ k: "created_at", dir: "desc" });
  const [editing, setEditing] = useState(null);      // null | "new" | remnant
  const [reserving, setReserving] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [showing, setShowing] = useState(null);      // history popover
  const [busy, setBusy] = useState(false);

  const base = remnants.filter(r => mode === "rack" ? LIVE.includes(r.status) : !LIVE.includes(r.status));
  const finishes = useMemo(() => [...new Set([...(settings.finishes || []), ...remnants.map(r => r.finish)])], [settings, remnants]);

  const sizing = Number(needL) > 0 || Number(needW) > 0;
  const fits = r => {
    if (!sizing) return true;
    const a = Number(needL) || 0, b = Number(needW) || 0;
    const L = Number(r.length_in), W = Number(r.width_in);
    return (L >= a && W >= b) || (L >= b && W >= a);
  };

  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    const rows = base.filter(r =>
      (!fMat || r.material === fMat) && (!fFin || r.finish === fFin) && (!fThk || String(Number(r.thickness)) === fThk)
      && (!fLoc || r.location === fLoc) && (!fStat || r.status === fStat)
      && (!t || [r.tag, r.finish, r.material, r.source_program, r.reserved_for, r.notes, r.location].join(" ").toLowerCase().includes(t))
      && fits(r));
    const { k, dir } = sort; const d = dir === "asc" ? 1 : -1;
    rows.sort((a, b) => {
      let x = a[k], y = b[k];
      if (["thickness", "length_in", "width_in", "sq_ft", "days_on_hand"].includes(k)) { x = Number(x); y = Number(y); return d * (x - y); }
      return d * String(x ?? "").localeCompare(String(y ?? ""));
    });
    return rows;
  }, [base, q, fMat, fFin, fThk, fLoc, fStat, needL, needW, sort]);   // eslint-disable-line react-hooks/exhaustive-deps

  const th = (k, label, w) => <TH w={w} onClick={() => setSort(s => s.k === k ? { k, dir: s.dir === "asc" ? "desc" : "asc" } : { k, dir: k === "created_at" ? "desc" : "asc" })} sorted={sort.k === k ? sort.dir : null}>{label}</TH>;

  const act = async (fn, okMsg) => {
    setBusy(true);
    const r = await fn();
    setBusy(false);
    if (r?.error) onError(r.error); else onChanged();
    return !r?.error;
  };
  const setStatus = (r, status, extra = {}) => act(() => updateRemnant(r.id, { status, ...extra }));

  const avail = remnants.filter(r => r.status === "Available");
  const stats = mode === "rack" ? [
    [avail.length, "Available"],
    [avail.reduce((s, r) => s + Number(r.sq_ft), 0).toFixed(1), "Sq ft available"],
    [remnants.filter(r => r.status === "Reserved").length, "Reserved"],
    [remnants.filter(r => r.status === "Programmed - Not Cut").length, "Waiting on a program"],
    [avail.filter(r => r.aging).length, `Sitting > ${settings.aging_days} days`],
  ] : [
    [base.filter(r => r.status === "Used").length, "Used"],
    [base.filter(r => r.status === "Removed").length, "Removed"],
  ];

  const sel = (v, set, opts, all = "All") => <Sel value={v} onChange={set} options={[{ value: "", label: all }, ...opts]} />;
  const statuses = mode === "rack" ? LIVE : ["Used", "Removed"];

  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column", minHeight: 0 }}>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${stats.length}, minmax(120px, 1fr))`, gap: 1, background: "var(--color-border-tertiary)", border: BDR, borderRadius: RADL, overflow: "hidden", marginBottom: 12, maxWidth: 820 }}>
        {stats.map(([n, l]) => <div key={l} style={{ background: "var(--color-background-primary)", padding: "8px 12px" }}>
          <div style={{ fontSize: 22, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{n}</div>
          <div style={{ fontSize: 11, color: "var(--color-text-secondary)", textTransform: "uppercase", letterSpacing: ".06em" }}>{l}</div>
        </div>)}
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "end", marginBottom: 10 }}>
        <div style={{ flex: "2 1 220px" }}><LF label="Search"><Inp value={q} onChange={setQ} placeholder="tag, finish, program, notes…" /></LF></div>
        <div style={{ flex: "0 1 130px" }}><LF label="Material">{sel(fMat, setFMat, settings.materials)}</LF></div>
        <div style={{ flex: "0 1 190px" }}><LF label="Finish">{sel(fFin, setFFin, finishes)}</LF></div>
        <div style={{ flex: "0 1 100px" }}><LF label="Thickness">{sel(fThk, setFThk, settings.thicknesses.map(t => ({ value: String(Number(t)), label: fthk(t) })))}</LF></div>
        <div style={{ flex: "0 1 110px" }}><LF label="Location">{sel(fLoc, setFLoc, settings.locations)}</LF></div>
        <div style={{ flex: "0 1 170px" }}><LF label="Status">{sel(fStat, setFStat, statuses)}</LF></div>
        {mode === "rack" && <div style={{ display: "flex", gap: 4, alignItems: "end", flex: "0 1 170px" }}>
          <LF label="Need (in)"><Inp type="number" min={0} value={needL} onChange={setNeedL} placeholder="L" /></LF>
          <span style={{ paddingBottom: 6, color: "var(--color-text-secondary)" }}>×</span>
          <LF label="&nbsp;"><Inp type="number" min={0} value={needW} onChange={setNeedW} placeholder="W" /></LF>
        </div>}
        <button onClick={() => { setQ(""); setFMat(""); setFFin(""); setFThk(""); setFLoc(""); setFStat(""); setNeedL(""); setNeedW(""); }} style={btn(false)}>Clear</button>
        {mode === "rack" && can.log && <button onClick={() => setEditing("new")} style={btn(true)}>+ Log remnant</button>}
      </div>

      <div style={{ fontSize: 12, color: "var(--color-text-secondary)", marginBottom: 6 }}>
        {list.length} of {base.length} pieces{sizing ? " fit the size you need (either orientation)" : ""}
      </div>

      <div style={{ flex: 1, minHeight: 0, overflow: "auto", border: BDR, borderRadius: RADL }}>
        <table className="grid" style={{ width: "100%", borderCollapse: "collapse", minWidth: 980 }}>
          <thead><tr>
            {th("tag", "Tag", 72)}{th("material", "Material")}{th("finish", "Finish")}{th("thickness", "Thk", 60)}
            {th("length_in", "L × W", 90)}{th("sq_ft", "Sq ft", 60)}{th("location", "Bin", 70)}{th("source_program", "Source program")}
            {th("status", "Status")}{th("created_at", mode === "rack" ? "Logged" : "Logged / closed", 120)}<TH>Notes</TH><TH>Label</TH><TH />
          </tr></thead>
          <tbody>
            {list.length === 0 && <tr><td colSpan={13} style={{ padding: 32, textAlign: "center", color: "var(--color-text-secondary)", fontSize: 13 }}>
              {base.length === 0 ? (mode === "rack" ? "Nothing on the rack yet. Programmers log a remnant when they program it." : "No used or removed remnants yet.") : "Nothing matches these filters."}
            </td></tr>}
            {list.map(r => {
              const [fg, bg] = STATUS_COLOR[r.status] || [GR, GL];
              const tint = sizing && r.status !== "Programmed - Not Cut" ? "t-good" : r.aging ? "t-warn" : "";
              return (
                <tr key={r.id} className={tint}>
                  <TD style={{ fontFamily: "var(--mono)", fontSize: 13, whiteSpace: "nowrap" }}>{r.tag}</TD>
                  <TD style={{ whiteSpace: "nowrap" }}>{r.material}</TD>
                  <TD><b>{r.finish}</b></TD>
                  <TD style={{ fontFamily: "var(--mono)", fontSize: 13, whiteSpace: "nowrap" }}>{fthk(r.thickness)}</TD>
                  <TD style={{ fontFamily: "var(--mono)", fontSize: 13, whiteSpace: "nowrap" }}>{Number(r.length_in)} × {Number(r.width_in)}</TD>
                  <TD style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{Number(r.sq_ft).toFixed(1)}</TD>
                  <TD style={{ whiteSpace: "nowrap" }}>{r.location}</TD>
                  <TD style={{ fontSize: 13 }}>{r.source_program || <span style={{ color: "var(--color-text-secondary)" }}>—</span>}</TD>
                  <TD>
                    <StatusSelect r={r} choices={statusChoices(r, can)} disabled={busy} fg={fg} bg={bg}
                      onPick={next => {
                        if (next === r.status) return;
                        if (next === "Reserved") setReserving(r);
                        else if (next === "Removed") setRemoving(r);
                        else setStatus(r, next);
                      }} />
                    {r.status === "Reserved" && r.reserved_for && <div style={{ fontSize: 11, color: "var(--color-text-secondary)" }}>for {r.reserved_for}</div>}
                    {r.status === "Removed" && r.removal_reason && <div style={{ fontSize: 11, color: "var(--color-text-secondary)" }}>{r.removal_reason}</div>}
                    {r.status === "Available" && r.cut_detected_at && <div style={{ fontSize: 11, color: "var(--color-text-secondary)" }}>cut detected {fmtTs(r.cut_detected_at)}</div>}
                  </TD>
                  <TD style={{ fontSize: 12, whiteSpace: "nowrap" }}>
                    <div>{fmtTs(r.created_at)}</div>
                    {mode === "rack"
                      ? <div style={{ fontSize: 11, color: r.aging ? DG : "var(--color-text-secondary)", fontWeight: r.aging ? 600 : 400 }}>{r.days_on_hand}d on hand{r.aging ? " · use or remove" : ""}</div>
                      : <div style={{ fontSize: 11, color: "var(--color-text-secondary)" }}>{r.status.toLowerCase()} {fmtTs(r.status_at)} by {r.status_by}</div>}
                  </TD>
                  <TD style={{ fontSize: 12, maxWidth: 220, whiteSpace: "normal" }}>{r.notes}</TD>
                  <TD>
                    <input type="checkbox" checked={r.labeled} disabled={!can.label || busy || !LIVE.includes(r.status)}
                      title={r.labeled ? `Labeled and binned by ${r.labeled_by} · ${fmtTs(r.labeled_at)}` : "Labeled and placed in the bin (CNC Operator)"}
                      onChange={e => act(() => updateRemnant(r.id, { labeled: e.target.checked }))} />
                  </TD>
                  <TD style={{ whiteSpace: "nowrap" }}>
                    <div style={{ display: "flex", gap: 4, justifyContent: "flex-end" }}>
                      {can.edit && <button disabled={busy} onClick={() => setEditing(r)} style={btn(false, small)}>Edit</button>}
                      <button onClick={() => setShowing(r)} style={btn(false, small)} title="Change history">⋯</button>
                    </div>
                  </TD>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {editing && <EditModal remnant={editing === "new" ? null : editing} settings={settings} finishes={finishes} canDelete={can.del}
        onClose={() => setEditing(null)}
        onSave={async row => { const ok = await act(() => editing === "new" ? logRemnant(row) : updateRemnant(editing.id, row)); if (ok) setEditing(null); }}
        onDelete={async () => { const ok = await act(() => deleteRemnant(editing.id)); if (ok) setEditing(null); }} />}
      {reserving && <ReserveModal remnant={reserving} onClose={() => setReserving(null)}
        onSave={async prog => { const ok = await setStatus(reserving, "Reserved", { reserved_for: prog }); if (ok) setReserving(null); }} />}
      {removing && <RemoveModal remnant={removing} onClose={() => setRemoving(null)}
        onSave={async reason => { const ok = await setStatus(removing, "Removed", { removal_reason: reason }); if (ok) setRemoving(null); }} />}
      {showing && <HistoryModal remnant={showing} onClose={() => setShowing(null)} />}
    </div>
  );
}
const small = { fontSize: 12, padding: "3px 8px" };

function EditModal({ remnant, settings, finishes, canDelete, onClose, onSave, onDelete }) {
  const r = remnant;
  const [f, setF] = useState({
    material: r?.material || settings.materials[0], finish: r?.finish || "", thickness: r ? String(Number(r.thickness)) : "0.75",
    length_in: r?.length_in ?? "", width_in: r?.width_in ?? "", location: r?.location || settings.locations[0],
    source_program: r?.source_program || "", notes: r?.notes || "", status: r?.status || "Programmed - Not Cut",
  });
  const [msg, setMsg] = useState("");
  const [arm, setArm] = useState(false);
  const set = k => v => setF(x => ({ ...x, [k]: v }));
  const submit = () => {
    if (!f.finish.trim()) return setMsg("Enter the color / finish.");
    if (!(Number(f.length_in) > 0) || !(Number(f.width_in) > 0)) return setMsg("Enter the length and width in inches.");
    if (!r && f.status === "Programmed - Not Cut" && !f.source_program.trim()) return setMsg("Enter the source program (the cutlist FILE NAME) so the rack knows when it's been cut, or set the status to Available if the piece already exists.");
    const row = { material: f.material, finish: f.finish.trim(), thickness: Number(f.thickness), length_in: Number(f.length_in), width_in: Number(f.width_in),
      location: f.location, source_program: f.source_program.trim() || null, notes: f.notes.trim() || null };
    if (!r) row.status = f.status;
    onSave(row);
  };
  return (
    <Modal onClose={onClose} width={560}>
      <h2 style={{ margin: "0 0 12px", fontSize: 16, fontWeight: 600 }}>{r ? `Edit ${r.tag}` : "Log a remnant"}</h2>
      {!r && <p style={{ fontSize: 12, color: "var(--color-text-secondary)", marginBottom: 12, lineHeight: 1.5 }}>
        It starts as <b>Programmed – Not Cut</b>. When its source program shows a Qty Ran on the cutlist, the 10-minute check moves it to Available.
        Give the CNC Operator the tag, size and bin for the label.
      </p>}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <LF label="Material"><Sel value={f.material} onChange={set("material")} options={settings.materials} /></LF>
        <LF label="Color / finish">
          <Inp value={f.finish} onChange={set("finish")} placeholder="pick a standard or type your own" list="rem-finishes" autoFocus={!r} />
          <datalist id="rem-finishes">{finishes.map(x => <option key={x} value={x} />)}</datalist>
        </LF>
        <LF label="Thickness"><Sel value={f.thickness} onChange={set("thickness")} options={settings.thicknesses.map(t => ({ value: String(Number(t)), label: fthk(t) }))} /></LF>
        <LF label="Bin / location"><Sel value={f.location} onChange={set("location")} options={settings.locations} /></LF>
        <LF label="Length (in)"><Inp type="number" min={0.125} value={f.length_in} onChange={set("length_in")} /></LF>
        <LF label="Width (in)"><Inp type="number" min={0.125} value={f.width_in} onChange={set("width_in")} /></LF>
        <LF label="Source program (cutlist FILE NAME)"><Inp value={f.source_program} onChange={set("source_program")} placeholder="e.g. 43409 A2" /></LF>
        {!r && <LF label="Status"><Sel value={f.status} onChange={set("status")} options={["Programmed - Not Cut", "Available"]} /></LF>}
        <div style={{ gridColumn: "1 / -1" }}><LF label="Notes"><Inp value={f.notes} onChange={set("notes")} placeholder="condition, what it came off of…" /></LF></div>
      </div>
      {msg && <div style={{ fontSize: 12, color: DG, marginTop: 10 }}>{msg}</div>}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 16 }}>
        {r && canDelete && <button onClick={() => arm ? onDelete() : setArm(true)} style={btn(false, { color: DG, marginRight: "auto" })}>{arm ? "Really delete?" : "Delete"}</button>}
        <button onClick={onClose} style={btn(false)}>Cancel</button>
        <button onClick={submit} style={btn(true)}>{r ? "Save" : "Log remnant"}</button>
      </div>
    </Modal>
  );
}

function ReserveModal({ remnant, onClose, onSave }) {
  const [prog, setProg] = useState("");
  return (
    <Modal onClose={onClose}>
      <h2 style={{ margin: "0 0 6px", fontSize: 16, fontWeight: 600 }}>Reserve {remnant.tag}</h2>
      <p style={{ fontSize: 12, color: "var(--color-text-secondary)", marginBottom: 12, lineHeight: 1.5 }}>
        {remnant.finish} · {fthk(remnant.thickness)} · {Number(remnant.length_in)} × {Number(remnant.width_in)} in {remnant.location}.
        Put the size and bin in the cutlist's Description column so the operator can find it.
      </p>
      <LF label="Reserved for program (cutlist FILE NAME)"><Inp value={prog} onChange={setProg} placeholder="e.g. 43572 Top" autoFocus /></LF>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 16 }}>
        <button onClick={onClose} style={btn(false)}>Cancel</button>
        <button onClick={() => prog.trim() && onSave(prog.trim())} disabled={!prog.trim()} style={btn(true)}>Reserve</button>
      </div>
    </Modal>
  );
}

function RemoveModal({ remnant, onClose, onSave }) {
  const [reason, setReason] = useState("");
  return (
    <Modal onClose={onClose}>
      <h2 style={{ margin: "0 0 6px", fontSize: 16, fontWeight: 600 }}>Remove {remnant.tag}</h2>
      <p style={{ fontSize: 12, color: "var(--color-text-secondary)", marginBottom: 12, lineHeight: 1.5 }}>
        For the monthly audit: pieces that can't be used within the current backlog. The piece moves to Used &amp; Removed with the reason.
      </p>
      <LF label="Reason"><Inp value={reason} onChange={setReason} placeholder="e.g. no backlog in this finish; damaged" autoFocus /></LF>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 16 }}>
        <button onClick={onClose} style={btn(false)}>Cancel</button>
        <button onClick={() => reason.trim() && onSave(reason.trim())} disabled={!reason.trim()} style={btn(true, { background: DG })}>Remove</button>
      </div>
    </Modal>
  );
}

function HistoryModal({ remnant, onClose }) {
  const [rows, setRows] = useState(null);
  useEffect(() => { let live = true; fetchHistory(remnant.id).then(h => live && setRows(h)); return () => { live = false; }; }, [remnant.id]);
  return (
    <Modal onClose={onClose} width={560}>
      <h2 style={{ margin: "0 0 4px", fontSize: 16, fontWeight: 600 }}>{remnant.tag} history</h2>
      <div style={{ fontSize: 12, color: "var(--color-text-secondary)", marginBottom: 12 }}>Logged by {remnant.created_by} · {fmtTs(remnant.created_at)}</div>
      {!rows ? <div style={{ fontSize: 13 }}>Loading…</div> : rows.length === 0 ? <div style={{ fontSize: 13 }}>No changes yet.</div> :
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
          <tbody>{rows.map(h => <tr key={h.id} style={{ borderBottom: BDR }}>
            <td style={{ padding: "5px 6px", whiteSpace: "nowrap", color: "var(--color-text-secondary)" }}>{fmtTs(h.changed_at)}</td>
            <td style={{ padding: "5px 6px" }}><b>{h.field_name}</b>: {h.old_value ?? "—"} → {h.new_value ?? "—"}</td>
            <td style={{ padding: "5px 6px", whiteSpace: "nowrap", color: "var(--color-text-secondary)" }}>{h.changed_by}{h.source === "cutlist_sync" ? " (cutlist check)" : ""}</td>
          </tr>)}</tbody>
        </table>}
      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 12 }}><button onClick={onClose} style={btn(false)}>Close</button></div>
    </Modal>
  );
}
