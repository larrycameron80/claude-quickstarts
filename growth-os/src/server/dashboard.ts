/**
 * The dashboard — a single self-contained HTML page served by our own HTTP
 * server (no CDNs, no build step). It fetches the JSON APIs and renders the
 * verified report, attribution, economics, SLOs and identity resolution. Unlike
 * an agency dashboard, every KPI here shows the count of source events and the
 * ledger integrity status behind it.
 */
export function dashboardHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Quantus Growth OS</title>
<style>
  :root { color-scheme: light dark; --bg:#0b0e14; --panel:#141a24; --line:#232c3b; --fg:#e6edf3; --muted:#8b98a9; --ok:#3fb950; --bad:#f85149; --accent:#58a6ff; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--fg); font:14px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif; }
  header { padding:20px 24px; border-bottom:1px solid var(--line); display:flex; align-items:baseline; gap:12px; flex-wrap:wrap; }
  header h1 { font-size:18px; margin:0; }
  header .tag { color:var(--muted); font-size:13px; }
  main { padding:24px; max-width:1100px; margin:0 auto; }
  .banner { padding:12px 16px; border-radius:8px; margin-bottom:20px; border:1px solid var(--line); background:var(--panel); }
  .banner.ok { border-color:var(--ok); }
  .banner.bad { border-color:var(--bad); }
  .grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(220px,1fr)); gap:14px; margin-bottom:28px; }
  .card { background:var(--panel); border:1px solid var(--line); border-radius:10px; padding:16px; }
  .card .label { color:var(--muted); font-size:12px; text-transform:uppercase; letter-spacing:.04em; }
  .card .value { font-size:26px; font-weight:600; margin:6px 0; }
  .card .meta { color:var(--muted); font-size:12px; }
  h2 { font-size:15px; border-bottom:1px solid var(--line); padding-bottom:8px; margin:28px 0 14px; }
  table { width:100%; border-collapse:collapse; font-size:13px; }
  th,td { text-align:left; padding:8px 10px; border-bottom:1px solid var(--line); }
  th { color:var(--muted); font-weight:600; }
  code { background:rgba(255,255,255,.06); padding:1px 5px; border-radius:4px; font-size:12px; }
  .pill { font-size:11px; padding:2px 8px; border-radius:999px; border:1px solid var(--line); }
  .pill.ok { color:var(--ok); border-color:var(--ok); } .pill.bad { color:var(--bad); border-color:var(--bad); }
  .mono { font-family:ui-monospace,SFMono-Regular,Menlo,monospace; }
  footer { color:var(--muted); font-size:12px; padding:24px; text-align:center; }
  .err { color:var(--bad); }
</style>
</head>
<body>
<header>
  <h1>Quantus Growth OS</h1>
  <span class="tag">verified performance — every number traces to source events</span>
</header>
<main>
  <div id="integrity" class="banner">Loading ledger…</div>
  <div id="kpis" class="grid"></div>

  <h2>Multi-touch attribution</h2>
  <table id="attribution"><thead><tr><th>Model</th><th>Channel split (credited revenue)</th></tr></thead><tbody></tbody></table>

  <h2>Unit economics</h2>
  <div id="economics" class="grid"></div>

  <h2>SLOs &amp; error budgets</h2>
  <table id="slo"><thead><tr><th>Objective</th><th>Actual</th><th>Met</th><th>Budget</th><th>n</th></tr></thead><tbody></tbody></table>

  <h2>Identity resolution</h2>
  <div id="identity" class="card"></div>
</main>
<footer>Served by Growth OS — no CDNs, no tracking. Signed checkpoint at <code>/api/checkpoint</code>.</footer>
<script>
const $ = (id) => document.getElementById(id);
const money = (m) => "$" + (m/100).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
async function j(u){ const r = await fetch(u); if(!r.ok) throw new Error(u+" -> "+r.status); return r.json(); }

async function load(){
  try {
    const report = await j("/api/report");
    const b = $("integrity");
    b.className = "banner " + (report.integrity.ok ? "ok" : "bad");
    b.innerHTML = (report.integrity.ok ? "✅ Ledger VERIFIED" : "❌ TAMPER DETECTED") +
      " — " + report.integrity.eventsChecked + " events, " + report.totals.contacts + " contacts · head <code class=mono>" +
      report.headHash.slice(0,24) + "…</code>";
    $("kpis").innerHTML = report.metrics.map(m =>
      '<div class="card"><div class="label">'+m.label+'</div><div class="value">'+m.display+
      '</div><div class="meta"><code>'+m.formula+'</code><br>'+m.sourceEventIds.length+' source events '+
      (m.integrityVerified?'✅':'❌')+'</div></div>').join("");
  } catch(e){ $("integrity").innerHTML = '<span class=err>'+e.message+'</span>'; }

  try {
    const attribution = await j("/api/attribution");
    $("attribution").querySelector("tbody").innerHTML = attribution.map(a =>
      "<tr><td><code>"+a.model+"</code></td><td>"+
      (a.byChannel.map(c=>c.channel+" "+c.display).join(", ")||"—")+"</td></tr>").join("");
  } catch(e){}

  try {
    const econ = await j("/api/economics");
    const cards = [["ARPU",econ.display.arpu],["LTV",econ.display.ltv],["CAC",econ.display.cac],
      ["LTV:CAC",econ.display.ltvCac],["Gross profit",econ.display.grossProfit],["Sales cycle",econ.display.salesCycle]];
    $("economics").innerHTML = cards.map(([k,v]) =>
      '<div class="card"><div class="label">'+k+'</div><div class="value">'+v+'</div></div>').join("");
  } catch(e){}

  try {
    const slo = await j("/api/slo");
    $("slo").querySelector("tbody").innerHTML = slo.map(s =>
      "<tr><td>"+s.objective+"</td><td>"+s.actualDisplay+"</td><td><span class='pill "+
      (s.met?"ok":"bad")+"'>"+(s.met?"met":"missed")+"</span></td><td>"+s.errorBudgetDisplay+"</td><td>"+s.sampleSize+"</td></tr>").join("");
  } catch(e){}

  try {
    const id = await j("/api/identity");
    const merged = id.clusters.filter(c=>c.contactIds.length>1);
    $("identity").innerHTML = id.clusters.length+" resolved identities from "+
      (id.clusters.length+id.duplicatesRemoved)+" raw contacts ("+id.duplicatesRemoved+" merged)."+
      (merged.length? "<br>"+merged.map(c=>"<code>"+c.contactIds.join(" + ")+"</code>").join("<br>") : "");
  } catch(e){}
}
load();
</script>
</body>
</html>`;
}
