// Users (Admin): give Remnant Rack roles to existing accounts. Accounts are shared with Stanley and
// Shipping; creating accounts, resetting passwords and disabling are done by Stanley Managers.
import { useEffect, useState } from "react";
import { listUsers, setUserRole, loginName } from "../supabase.js";
import { P, PL, DG, DL, BDR, RADL, Pill, Sel, TH, TD } from "../ui.jsx";

export const ROLES = ["Admin", "Programmer", "CNC Operator", "Production Lead", "View Only"];
const WHAT = {
  "Admin": "everything, plus roles, lists and running the cutlist check",
  "Programmer": "log remnants, edit, reserve and release",
  "CNC Operator": "mark labeled & binned, mark used, add notes",
  "Production Lead": "everything a Programmer can, plus remove (monthly audit)",
  "View Only": "search and read",
};

export default function UsersView({ access, onError }) {
  const [users, setUsers] = useState([]);
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [gen, setGen] = useState(0);

  useEffect(() => {
    let live = true;
    listUsers().then(r => { if (!live) return; if (r.error) onError(r.error); else setUsers(r.data); });
    return () => { live = false; };
  }, [gen, onError]);

  const change = async (u, role) => {
    setBusy(true);
    const r = await setUserRole(u.user_id, role || null);
    setBusy(false);
    if (r.error) onError(r.error);
    setGen(g => g + 1);
  };

  const visible = showAll ? users : users.filter(u => u.role || u.user_id === access.user_id);
  const hidden = users.length - visible.length;

  return (
    <div style={{ height: "100%", overflowY: "auto" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem", gap: 8, flexWrap: "wrap" }}>
        <div>
          <div style={{ fontSize: 15, fontWeight: 500 }}>Remnant Rack access</div>
          <div style={{ fontSize: 12, color: "var(--color-text-secondary)", marginTop: 2, maxWidth: 640, lineHeight: 1.5 }}>
            Accounts are shared with Stanley and the Shipping Dashboard. To add a person, reset a password or disable an account, ask a Stanley Manager. Then give them a role here.
          </div>
          <ul style={{ fontSize: 12, color: "var(--color-text-secondary)", margin: "6px 0 0", paddingLeft: 18, lineHeight: 1.6 }}>
            {ROLES.map(r => <li key={r}><b>{r}</b> — {WHAT[r]}</li>)}
          </ul>
        </div>
        <label style={{ fontSize: 12, color: "var(--color-text-secondary)", display: "flex", gap: 4, alignItems: "center" }}>
          <input type="checkbox" checked={showAll} onChange={e => setShowAll(e.target.checked)} />
          Show accounts without access{hidden > 0 && !showAll ? ` (${hidden})` : ""}
        </label>
      </div>
      <div style={{ border: BDR, borderRadius: RADL, overflow: "hidden" }}>
        <table className="grid" style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead><tr><TH>Name</TH><TH>Sign-in</TH><TH w={200}>Remnant Rack role</TH><TH w={170}>Status</TH></tr></thead>
          <tbody>
            {visible.map(u => {
              const me = u.user_id === access.user_id;
              return (
                <tr key={u.user_id} style={{ opacity: u.disabled ? 0.6 : 1 }}>
                  <TD><span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>{u.display_name}{me && <Pill label="You" color={P} bg={PL} />}</span></TD>
                  <TD style={{ color: "var(--color-text-secondary)" }}>{loginName(u.email, u.username)}</TD>
                  <TD><Sel value={u.role || ""} onChange={v => change(u, v)} disabled={busy || me} options={[{ value: "", label: "No access" }, ...ROLES]} /></TD>
                  <TD>{u.disabled ? <Pill label="Disabled" color={DG} bg={DL} /> : <span style={{ fontSize: 12, color: "var(--color-text-secondary)" }}>{u.last_sign_in_at ? `signed in ${new Date(u.last_sign_in_at).toLocaleDateString()}` : "never signed in"}</span>}</TD>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
