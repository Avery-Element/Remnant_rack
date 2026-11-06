// Remnant Rack shell: auth routing (same flow as Stanley / Shipping), brand bar, tabs, live data.
import { useState, useEffect, useRef, useCallback } from "react";
import { supabase, loginName, fetchMyAccess, fetchSettings, fetchRemnants, fetchSync, subscribeToRack, checkCutlistNow } from "./supabase.js";
import { LoginPage, SetPasswordForm, NoAccessPage, useIdleSignOut } from "./auth.jsx";
import { P, PL, DG, BDRS, RAD, Pill, btn } from "./ui.jsx";
import RackView from "./views/RackView.jsx";
import UsersView from "./views/UsersView.jsx";
import ListsView from "./views/ListsView.jsx";

const loadingScreen = (
  <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100vh", fontFamily: "var(--font-sans)", color: "var(--color-text-secondary)", fontSize: 14 }}>
    Loading…
  </div>
);

const TABS = [
  { id: "rack", label: "Rack" },
  { id: "history", label: "Used & Removed" },
  { id: "lists", label: "Lists", admin: true },
  { id: "users", label: "Users", admin: true },
];

export default function App() {
  const [user, setUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [access, setAccess] = useState(null);
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [idleSignedOut, setIdleSignedOut] = useState(false);
  const [tab, setTab] = useState("rack");
  const [data, setData] = useState(null);         // { settings, remnants, sync }
  const [error, setError] = useState(null);
  const [checking, setChecking] = useState(false);
  const userRef = useRef(null);
  const intentionalLogoutRef = useRef(false);
  const reloadGenRef = useRef(0);

  const role = access?.rem_role || null;
  const isAdmin = role === "Admin";

  // ── auth ──
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) { userRef.current = session.user; setUser(session.user); }
      setAuthChecked(true);
    }).catch(err => { console.error("getSession error:", err); setAuthChecked(true); });
    const { data: { subscription } } = supabase.auth.onAuthStateChange(event => {
      if (event === "SIGNED_OUT") {
        if (userRef.current && !intentionalLogoutRef.current) setSessionExpired(true);
        intentionalLogoutRef.current = false;
        userRef.current = null;
        setUser(null); setAccess(null); setData(null); setPasswordRecovery(false);
      }
      if (event === "PASSWORD_RECOVERY") setPasswordRecovery(true);
    });
    return () => subscription.unsubscribe();
  }, []);

  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    let live = true;
    fetchMyAccess().then(a => { if (live) setAccess(a || { error: true }); });
    return () => { live = false; };
  }, [userId]);
  const retryAccess = async () => { setAccess(null); setAccess((await fetchMyAccess()) || { error: true }); };

  const handleLogout = async () => { intentionalLogoutRef.current = true; setIdleSignedOut(false); await supabase.auth.signOut(); };
  // Admins aren't signed out for inactivity; everyone else after 30 idle minutes (shared shop PCs)
  const idleWarning = useIdleSignOut(!!user && !isAdmin, async () => {
    intentionalLogoutRef.current = true;
    setIdleSignedOut(true);
    await supabase.auth.signOut();
  });

  // ── data ──
  const reload = useCallback(async () => {
    const gen = ++reloadGenRef.current;
    try {
      const [settings, remnants, sync] = await Promise.all([fetchSettings(), fetchRemnants(), fetchSync()]);
      if (gen !== reloadGenRef.current) return;
      setData({ settings, remnants, sync });
    } catch {
      if (gen === reloadGenRef.current) setError("Couldn't load the rack. Check your connection and try again.");
    }
  }, []);

  const ready = !!role && !access?.disabled && !access?.must_change_password;
  useEffect(() => {
    if (!ready) return;
    reload();
    return subscribeToRack(reload);
  }, [ready, reload]);

  const runCheck = async () => {
    setChecking(true);
    const r = await checkCutlistNow();
    setChecking(false);
    if (r?.error) setError(`Cutlist check failed: ${r.error}`);
    else reload();
  };

  // ── routing ──
  if (!authChecked) return loadingScreen;
  if (passwordRecovery) return <SetPasswordForm onDone={() => { setPasswordRecovery(false); setUser(null); }} />;
  if (!user) return <LoginPage sessionExpired={sessionExpired} idleSignedOut={idleSignedOut}
    onLogin={u => { setSessionExpired(false); setIdleSignedOut(false); userRef.current = u; setUser(u); }} />;
  if (!access) return loadingScreen;
  if (access.error || access.disabled || !role) return <NoAccessPage access={access} onLogout={handleLogout} onRetry={retryAccess} />;
  if (access.must_change_password) return <SetPasswordForm forced onLogout={handleLogout}
    onDone={() => setAccess(a => ({ ...a, must_change_password: false }))} />;
  if (!data) return loadingScreen;

  const tabs = TABS.filter(t => !t.admin || isAdmin);
  const syncAge = data.sync?.last_synced_at ? Math.round((Date.now() - new Date(data.sync.last_synced_at)) / 60000) : null;
  const waiting = data.remnants.filter(r => r.status === "Programmed - Not Cut").length;

  return (
    <div style={{ fontFamily: "var(--font-sans)", boxSizing: "border-box", height: "100vh", display: "flex", flexDirection: "column", overflow: "hidden" }}>
      <div className="brandbar" style={{ flexShrink: 0 }}>
        <div className="brandbar-inner" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <span className="brand-mark" role="img" aria-label="Element" />
            <span className="brand-divider" />
            <div>
              <div className="brand-name">Remnant <em>Rack</em></div>
              <div style={{ fontSize: 12, color: "var(--color-text-secondary)" }}>
                cutlist checked {syncAge === null ? "never" : syncAge < 1 ? "just now" : `${syncAge} min ago`}
                {waiting > 0 && ` · ${waiting} waiting on a program`}
                {data.sync?.last_error && <span style={{ color: DG }} title={data.sync.last_error}> · last check failed</span>}
                {isAdmin && <button onClick={runCheck} disabled={checking} style={{ ...btn(false, { fontSize: 11, padding: "1px 8px", marginLeft: 8 }) }}>{checking ? "Checking…" : "Check cutlist now"}</button>}
              </div>
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <Pill label={role} color={P} bg={PL} />
            <span style={{ fontSize: 13, fontWeight: 500 }} title={loginName(access.email, access.username)}>{access.display_name}</span>
            <button onClick={handleLogout} style={{ fontSize: 12, padding: "4px 10px", cursor: "pointer", border: BDRS, borderRadius: RAD, background: "transparent" }}>Log out</button>
          </div>
        </div>
      </div>

      <div style={{ flex: 1, minHeight: 0, padding: "1rem 1.25rem 1.25rem", display: "flex", flexDirection: "column" }}>
        <div style={{ flexShrink: 0 }}>
          {idleWarning && (
            <div style={{ marginBottom: "0.75rem", padding: "8px 12px", background: "#fff8e1", border: "1px solid #f0c040", borderRadius: RAD, fontSize: 12, color: "#7a5c00" }}>
              You'll be signed out in less than a minute because of inactivity. Move the mouse or press a key to stay signed in.
            </div>
          )}
          {error && (
            <div style={{ marginBottom: "0.75rem", padding: "8px 12px", background: "#fff0f0", border: "1px solid #f0a0a0", borderRadius: RAD, display: "flex", justifyContent: "space-between", gap: 8 }}>
              <span style={{ fontSize: 12, color: "#7a0000" }}>{error}</span>
              <button onClick={() => setError(null)} style={{ background: "none", border: "none", cursor: "pointer", color: "#7a0000", fontSize: 16, lineHeight: 1 }}>✕</button>
            </div>
          )}
          <div style={{ display: "flex", gap: 2, marginBottom: "1rem", background: "var(--color-background-secondary)", padding: 3, borderRadius: RAD, width: "fit-content", maxWidth: "100%", overflowX: "auto" }}>
            {tabs.map(t => (
              <button key={t.id} onClick={() => setTab(t.id)} style={{ padding: "7px 16px", fontSize: 14, border: "none", borderRadius: RAD, cursor: "pointer", whiteSpace: "nowrap",
                background: tab === t.id ? P : "transparent", color: tab === t.id ? "#fff" : "var(--color-text-secondary)", fontWeight: tab === t.id ? 600 : 500 }}>
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ flex: 1, minHeight: 0 }}>
          {tab === "rack" && <RackView mode="rack" remnants={data.remnants} settings={data.settings} access={access} onChanged={reload} onError={setError} />}
          {tab === "history" && <RackView mode="history" remnants={data.remnants} settings={data.settings} access={access} onChanged={reload} onError={setError} />}
          {tab === "lists" && isAdmin && <ListsView settings={data.settings} onChanged={reload} onError={setError} />}
          {tab === "users" && isAdmin && <UsersView access={access} onError={setError} />}
        </div>
      </div>
    </div>
  );
}
