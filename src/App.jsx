import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";

const load = () => { try { return JSON.parse(sessionStorage.getItem("session")); } catch { return null; } };

const ROLES = { employee: "Radnik", admin: "Administrator", superadmin: "Glavni administrator" };
const amount = (n) => n.toLocaleString("sr-Latn-RS", { maximumFractionDigits: 3 });
const toNumber = (v) => Number(v.replace(",", "."));

// Set in .env.production; empty in development, where Vite proxies /api to localhost.
const API_URL = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

async function request(path, { method = "GET", body, token } = {}) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  if (body && !(body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(body);
  }
  let res;
  try { res = await fetch(API_URL + "/api" + path, { method, headers, body }); }
  catch { throw new Error("Nema veze sa serverom."); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(typeof data.detail === "string" ? data.detail : "Zahtev nije uspeo. Proverite unos.");
    error.status = res.status;
    throw error;
  }
  return data;
}

function Login({ onLogin }) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  async function submit(e) {
    e.preventDefault();
    try { onLogin(await request("/login", { method: "POST", body: { pin } })); }
    catch (err) { setError(err.message); setPin(""); }
  }
  const type = (d) => setPin((p) => (p + d).slice(0, 10));
  return (
    <form className="login" onSubmit={submit}>
      <h1>Unesite PIN</h1>
      <input type="password" inputMode="numeric" aria-label="PIN" value={pin}
        onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 10))} />
      <div className="pad">
        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => <button type="button" key={d} onClick={() => type(d)}>{d}</button>)}
        <button type="button" onClick={() => setPin("")}>Obriši</button>
        <button type="button" onClick={() => type(0)}>0</button>
        <button className="primary" disabled={pin.length < 4}>Prijava</button>
      </div>
      <p role="alert">{error}</p>
    </form>
  );
}

function Accounts({ api, run }) {
  const empty = { name: "", pin: "", role: "employee" };
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState(empty);
  const refresh = useCallback(() => api("/users").then(setUsers), [api]);
  useEffect(() => { run(refresh); }, [run, refresh]);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  return (
    <section>
      <h2>Nalozi</h2>
      <form className="row" onSubmit={(e) => { e.preventDefault(); run(async () => { await api("/users", { method: "POST", body: form }); setForm(empty); await refresh(); }, "Nalog je napravljen."); }}>
        <input placeholder="Ime" required value={form.name} onChange={set("name")} />
        <input placeholder="PIN (4 do 10 cifara)" required inputMode="numeric" value={form.pin} onChange={set("pin")} />
        <select value={form.role} onChange={set("role")}>{Object.entries(ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <button className="primary">Napravi nalog</button>
      </form>
      <ul className="users">{users.map((u) => (
        <li key={u.id}>
          <span><b>{u.name}</b> ({ROLES[u.role]})</span>
          <button onClick={() => { const pin = prompt(`Novi PIN za: ${u.name}`); if (pin) run(() => api(`/users/${u.id}/pin`, { method: "PUT", body: { pin } }), "PIN je promenjen."); }}>Promeni PIN</button>
          <button className="danger" onClick={() => confirm(`Obrisati nalog ${u.name}?`) && run(async () => { await api(`/users/${u.id}`, { method: "DELETE" }); await refresh(); }, "Nalog je obrisan.")}>Obriši</button>
        </li>))}</ul>
    </section>
  );
}

function Logs({ api, run }) {
  const [entries, setEntries] = useState([]);
  const [search, setSearch] = useState("");
  const [more, setMore] = useState(false);
  const fetchPage = useCallback(async (offset) => {
    const page = await api(`/logs?q=${encodeURIComponent(search)}&offset=${offset}`);
    setEntries((old) => (offset ? [...old, ...page] : page));
    setMore(page.length === 50);
  }, [api, search]);
  useEffect(() => { run(() => fetchPage(0)); }, [run, fetchPage]);
  return (
    <section>
      <h2>Evidencija</h2>
      <input type="search" placeholder="Pretraga po korisniku, radnji, lokaciji ili artiklu" value={search} onChange={(e) => setSearch(e.target.value)} />
      <button onClick={() => run(() => fetchPage(0))}>Osveži</button>
      <table>
        <thead><tr><th>Vreme</th><th>Korisnik</th><th>Radnja</th><th>Lokacija</th><th>Detalji</th></tr></thead>
        <tbody>{entries.map((e) => (
          <tr key={e.id}>
            <td data-label="Vreme">{new Date(e.at).toLocaleString("sr-Latn-RS", { timeZone: "Europe/Belgrade" })}</td>
            <td data-label="Korisnik">{e.user} ({ROLES[e.role]})</td>
            <td data-label="Radnja">{e.action}</td>
            <td data-label="Lokacija">{e.locations}</td>
            <td data-label="Detalji" className="details">{e.details}</td>
          </tr>))}</tbody>
      </table>
      {!entries.length && <p>Nema zapisa.</p>}
      {more && <button onClick={() => run(() => fetchPage(entries.length))}>Učitaj još</button>}
    </section>
  );
}

function Upload({ label, onFile }) {
  return (
    <label className="upload">{label}
      <input type="file" accept=".xlsx" onChange={(e) => { const file = e.target.files[0]; e.target.value = ""; if (file) onFile(file); }} />
    </label>
  );
}

function LocationView({ api, run, location, locations, isAdmin }) {
  const [items, setItems] = useState([]);
  const [search, setSearch] = useState("");
  const [sheet, setSheet] = useState(null); // { id, mode: "add" | "move" }
  const [qty, setQty] = useState("");
  const [to, setTo] = useState("");
  const [report, setReport] = useState(null);
  const [tab, setTab] = useState(""); // catalog group, "" = all
  const [reason, setReason] = useState("");
  const refresh = useCallback(() => api(`/locations/${location.id}/items`).then(setItems), [api, location.id]);
  useEffect(() => {
    run(refresh);
    const timer = setInterval(() => refresh().catch(() => {}), 15000);
    return () => clearInterval(timer);
  }, [run, refresh]);

  const q = search.toLowerCase();
  const shown = items.filter((i) => `${i.code} ${i.name} ${i.group}`.toLowerCase().includes(q));
  const ledger = shown.filter((i) => i.qty !== null);
  const groupOf = (i) => i.group || "Ostalo";
  const groups = [...new Set(items.map(groupOf))];
  const activeTab = groups.includes(tab) ? tab : "";
  // A search looks through every group.
  const catalog = q || !activeTab ? shown : shown.filter((i) => groupOf(i) === activeTab);
  const item = items.find((i) => i.id === sheet?.id);
  const moving = sheet?.mode === "move";
  const writingOff = sheet?.mode === "writeoff";
  const title = moving ? "Premesti" : writingOff ? "Otpiši artikal" : "Dodaj";
  const n = toNumber(qty);
  const open = (id, mode) => { setSheet({ id, mode }); setQty(""); setTo(""); setReason(""); };
  const act = (path, options, done) => run(async () => { await api(path, options); setSheet(null); await refresh(); }, done);

  const form = (file) => { const body = new FormData(); body.append("file", file); return body; };
  const importCatalog = (file) => run(async () => {
    const r = await api(`/locations/${location.id}/import`, { method: "POST", body: form(file) });
    await refresh();
    return `Uvezeno artikala: ${r.imported}.` + (r.skipped_rows.length ? ` Preskočeni redovi: ${r.skipped_rows.join(", ")}.` : "");
  });
  const sell = (file, skip = false) => run(async () => {
    setReport(null);
    const r = await api(`/locations/${location.id}/sales?skip_unknown=${skip}`, { method: "POST", body: form(file) });
    await refresh();
    if (r.applied) {
      if (r.unknown.length) setReport({ title: "Skinuto sa stanja, osim ovih artikala kojih nema u katalogu", lines: r.unknown });
      return `Prodaja proknjižena. Ažurirano artikala: ${r.count}.`;
    }
    const lines = [...r.short, ...r.bad, ...r.unknown.map((u) => `Nije u katalogu: ${u}`)];
    const canSkip = !r.short.length && !r.bad.length && lines.length;
    setReport({ title: "Upozorenje: ništa nije skinuto sa stanja", lines: lines.length ? lines : ["Fajl nema prodatih artikala."], file: canSkip ? file : null });
    return "Prodaja nije proknjižena.";
  });

  return (
    <section>
      <h2>{location.name}</h2>
      {isAdmin && <div className="row">
        <Upload label="Prodati artikli" onFile={(f) => sell(f)} />
        <Upload label="Uvezi artikle" onFile={importCatalog} />
      </div>}
      {report && <div className="report" role="alert">
        <strong>{report.title}</strong>
        <ul>{report.lines.map((line, k) => <li key={k}>{line}</li>)}</ul>
        <div className="row">
          {report.file && <button className="primary" onClick={() => confirm("Preskočiti artikle kojih nema u katalogu i skinuti ostale?") && sell(report.file, true)}>Preskoči njih i skini ostale</button>}
          <button onClick={() => setReport(null)}>Zatvori</button>
        </div>
      </div>}
      <input type="search" placeholder="Pretraga po nazivu, grupi ili šifri" value={search} onChange={(e) => setSearch(e.target.value)} />

      <h3>Dodaj artikal</h3>
      {!q && groups.length > 1 && <div className="tabs">
        {["", ...groups].map((g) => (
          <button key={g} className={g === activeTab ? "on" : ""} aria-pressed={g === activeTab} onClick={() => setTab(g)}>
            {g ? g.split(">").pop().trim() : "Sve"}
          </button>))}
      </div>}
      <div className="picker">
        {catalog.map((i) => (
          <button key={i.id} className="chip" onClick={() => open(i.id, "add")}>
            <b>{i.name}</b><small>{i.unit}</small>
          </button>))}
        {!catalog.length && <p>{items.length ? "Nema rezultata pretrage." : "Nema artikala. Administrator treba da uveze artikle."}</p>}
      </div>

      <h3>Stanje</h3>
      <table>
        <thead><tr><th>Naziv artikla</th><th>Grupa</th><th>Količina</th><th>J.M.</th><th>Radnje</th></tr></thead>
        <tbody>{ledger.map((i) => (
          <tr key={i.id}>
            <td className="name">{i.name}</td>
            <td data-label="Grupa">{i.group}</td>
            <td data-label="Količina">{amount(i.qty)}</td>
            <td data-label="J.M.">{i.unit}</td>
            <td className="actions">
              <button disabled={!i.qty || locations.length < 2} onClick={() => open(i.id, "move")}>Premesti</button>
              {i.qty > 0 && <button className="danger" onClick={() => open(i.id, "writeoff")}>Otpiši artikal</button>}
              {isAdmin && !i.qty && <button className="danger" onClick={() => confirm(`Ukloniti ${i.name} sa stanja?`) && act(`/items/${i.id}/ledger`, { method: "DELETE" }, "Uklonjeno sa stanja.")}>Ukloni sa stanja</button>}
            </td>
          </tr>))}</tbody>
      </table>

      {isAdmin && items.length > 0 && (
        <div className="bottom-action">
          <button className="danger" onClick={() => confirm(`Ukloniti sve iz kataloga za lokaciju ${location.name}? Artikli koji imaju količinu na stanju ostaju.`) && run(async () => {
            const r = await api(`/locations/${location.id}/catalog`, { method: "DELETE" });
            setSheet(null);
            await refresh();
            return `Uklonjeno artikala: ${r.removed}.` + (r.kept ? ` Zadržano jer su na stanju: ${r.kept}.` : "");
          })}>Ukloni sve iz kataloga</button>
        </div>)}

      {item && (
        <div className="panel">
          <strong>{title}: {item.name}</strong>
          <span> (na stanju: {amount(item.qty ?? 0)} {item.unit})</span>
          <form className="row" onSubmit={(e) => {
            e.preventDefault();
            act(`/items/${item.id}/${sheet.mode}`, { method: "POST", body: { qty: n, ...(moving && { to_location_id: +to }), ...(writingOff && { reason }) } }, moving ? "Premešteno." : writingOff ? "Otpisano." : "Dodato.");
          }}>
            <input inputMode={item.unit === "KG" ? "decimal" : "numeric"} placeholder={`Količina (${item.unit})`} value={qty} onChange={(e) => setQty(e.target.value)} />
            {moving && <select value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="">Izaberite lokaciju</option>
              {locations.filter((l) => l.id !== location.id).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>}
            {writingOff && <input maxLength={300} placeholder={isAdmin ? "Razlog (nije obavezno)" : "Razlog (obavezno)"} value={reason} onChange={(e) => setReason(e.target.value)} />}
            <button className="primary" disabled={!(n > 0) || (moving && (!to || n > item.qty)) || (writingOff && (n > item.qty || (!isAdmin && !reason.trim())))}>{writingOff ? "Otpiši" : title}</button>
            <button type="button" onClick={() => setSheet(null)}>Otkaži</button>
            {isAdmin && sheet.mode === "add" && !item.qty && <button type="button" className="danger" onClick={() => confirm(`Ukloniti ${item.name} iz kataloga?`) && act(`/items/${item.id}`, { method: "DELETE" }, "Uklonjeno iz kataloga.")}>Ukloni iz kataloga</button>}
          </form>
        </div>)}
    </section>
  );
}

function App() {
  const [session, setSession] = useState(load);
  const [locations, setLocations] = useState([]);
  const [view, setView] = useState(null); // location id or "accounts"
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");

  const save = (s) => {
    s ? sessionStorage.setItem("session", JSON.stringify(s)) : sessionStorage.removeItem("session");
    setSession(s); setView(null); setMessage("");
  };
  const api = useCallback((path, options) => request(path, { ...options, token: session?.token }), [session]);
  const run = useCallback(async (task, done) => {
    try { const result = await task(); setMessage(typeof result === "string" ? result : done || ""); }
    catch (err) { if (err.status === 401) save(null); else setMessage(err.message); }
  }, []);
  const refresh = useCallback(() => api("/locations").then(setLocations), [api]);
  useEffect(() => { if (session) run(refresh); }, [session, run, refresh]);

  if (!session) return <Login onLogin={save} />;
  const isAdmin = session.role !== "employee";
  const location = locations.find((l) => l.id === view);
  const open = (v) => { setView(v); setMessage(""); };

  return (
    <>
      <header><span>{session.name} ({ROLES[session.role]})</span><button onClick={() => save(null)}>Odjava</button></header>
      <nav>
        {locations.map((l) => <button key={l.id} className={view === l.id ? "on" : ""} onClick={() => open(l.id)}>{l.name}</button>)}
        {session.role === "superadmin" && <button className={view === "accounts" ? "on" : ""} onClick={() => open("accounts")}>Nalozi</button>}
        {session.role === "superadmin" && <button className={view === "logs" ? "on" : ""} onClick={() => open("logs")}>Evidencija</button>}
        {isAdmin && <form onSubmit={(e) => { e.preventDefault(); run(async () => { await api("/locations", { method: "POST", body: { name } }); setName(""); await refresh(); }, "Lokacija je napravljena."); }}>
          <input placeholder="Nova lokacija" required value={name} onChange={(e) => setName(e.target.value)} />
          <button>Napravi</button>
        </form>}
      </nav>
      <main>
        {message && <p className="toast" role="status" onClick={() => setMessage("")}>{message}</p>}
        {view === "accounts" ? <Accounts api={api} run={run} />
          : view === "logs" && session.role === "superadmin" ? <Logs api={api} run={run} />
          : location ? <LocationView key={location.id} api={api} run={run} location={location} locations={locations} isAdmin={isAdmin} />
          : <p>Izaberite lokaciju.</p>}
      </main>
    </>
  );
}

createRoot(document.getElementById("root")).render(<App />);
