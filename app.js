import * as C from "./core.js";

// ---------------- Estado (se guarda solo en este navegador) ----------------
const LS = {
  get(k, d) { try { const v = localStorage.getItem("chg." + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("chg." + k, JSON.stringify(v)); } catch {} },
};
const S = {
  profile: LS.get("profile", null),
  plan: LS.get("plan", null),
  checked: new Set(LS.get("checked", [])),
  coto: Object.assign({ mode: "all", sel: {}, extras: [] }, LS.get("coto", {})),
  tab: "semana",
  recipeFilter: { q: "", f: [] },
};
const save = () => {
  LS.set("profile", S.profile); LS.set("plan", S.plan); LS.set("checked", [...S.checked]); LS.set("coto", S.coto);
};

let K, P, DB, BOOKMARKLET = "";
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const chip = (id) => { const s = C.storeById(id); return `<span class="chip" style="background:${s.color}">${esc(s.label)}</span>`; };
const stores = () => C.activeStores(S.profile ?? C.defaultProfile());
const targets = () => C.computeTargets(S.profile);

function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 2600);
}
function openModal(html) { $("#modal-body").innerHTML = html; $("#modal").hidden = false; }
function closeModal() { $("#modal").hidden = true; }
$("#modal").addEventListener("click", (e) => { if (e.target.id === "modal" || e.target.closest("[data-close]")) closeModal(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });

// ---------------- Arranque ----------------
async function boot() {
  const [ings, recs, prices, bm] = await Promise.all([
    fetch("data/ingredients.json").then((r) => r.json()),
    fetch("data/recipes.json").then((r) => r.json()),
    fetch("data/prices.json", { cache: "no-cache" }).then((r) => r.json()),
    fetch("coto-bookmarklet.js").then((r) => r.text()),
  ]);
  DB = new C.PriceDb(prices);
  K = new C.Kitchen(ings, recs, DB);
  P = new C.Planner(K);
  BOOKMARKLET = "javascript:" + encodeURIComponent(bm.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n"));
  if (S.plan && !S.plan.days.every((d) => d.every((m) => K.byId[m.r]))) S.plan = null;
  const h = location.hash.slice(1);
  S.tab = S.profile ? (["semana", "compras", "coto", "recetas", "perfil"].includes(h) ? h : "semana") : "perfil";
  render();
}

function go(tab) { S.tab = tab; history.replaceState(null, "", "#" + tab); render(); window.scrollTo(0, 0); }
$("#tabs").addEventListener("click", (e) => { const b = e.target.closest("button[data-tab]"); if (b) go(b.dataset.tab); });

function render() {
  for (const b of document.querySelectorAll("#tabs button")) b.classList.toggle("on", b.dataset.tab === S.tab);
  const v = $("#view");
  if (!S.profile && S.tab !== "perfil" && S.tab !== "recetas") S.tab = "perfil";
  ({ semana: viewWeek, compras: viewShopping, coto: viewCoto, recetas: viewRecipes, perfil: viewProfile })[S.tab](v);
}

function newPlan() {
  S.plan = P.plan(S.profile, Date.now(), new Date().toISOString().slice(0, 10));
  S.checked = new Set(); S.coto.sel = {};
  save();
}

// ---------------- Semana ----------------
function viewWeek(v) {
  const p = S.profile, t = targets(), w = S.plan, st = stores();
  let h = `<h1>${p.name ? "La semana de " + esc(p.name) : "Tu semana"}</h1>
  <div class="card hero"><div class="small"><b>Objetivo diario</b></div>
  <div class="stats"><div class="stat"><b>${t.kcal}</b><span>kcal</span></div><div class="stat"><b>${t.protein} g</b><span>proteína</span></div><div class="stat"><b>${t.fiber} g</b><span>fibra</span></div></div>`;
  if (w) {
    const cost = P.weekCost(w, st) * p.people, over = cost > p.budget;
    const okDays = w.days.filter((d) => P.check(d, t, st, p).ok).length;
    h += `<div class="${over ? "bad" : ""}">Costo estimado de la semana (${C.fmtPeople(p.people)}): <b>${C.fmtMoney(cost)}</b> de ${C.fmtMoney(p.budget)}</div>`;
    if (over) h += `<div class="small bad">No entra en el presupuesto con estos objetivos. Probá subir el presupuesto o cambiar comidas caras.</div>`;
    h += `<div class="small">${okDays} de 7 días cumplen calorías (±10%), proteína y fibra</div>`;
  }
  h += `</div><button class="btn block" id="newplan">${w ? "Armar semana nueva" : "Armar mi semana"}</button>`;
  if (w) {
    w.days.forEach((d, di) => {
      const c = P.check(d, t, st, p);
      const why = [!c.kcalOk && "kcal", !c.protOk && "proteína", !c.fibOk && "fibra"].filter(Boolean).join(", ");
      h += `<div class="card day"><div class="row"><h3>${C.DAY_NAMES[di]}</h3>${c.ok ? `<span class="good small">✔ Cumple</span>` : `<span class="amber small">⚠ Ajustar ${why}</span>`}</div>`;
      d.forEach((m, mi) => {
        const r = K.byId[m.r], n = C.nMul(K.nutrition(r), m.f);
        h += `<button class="meal ${m.out ? "out" : ""}" data-meal="${di},${mi}"><div class="slot">${C.SLOT_LABEL[m.slot].toUpperCase()}${m.lo ? " · SOBRAS" : ""}</div>
          <div class="name">${esc(r.name)}</div><div class="small muted">${m.out ? "Como afuera" : `${C.portionText(m.f)} · ${C.fmtInt(n.kcal)} kcal · P ${C.fmtInt(n.p)} g · fibra ${C.fmtInt(n.fib)} g`}</div></button>`;
      });
      h += `<div class="total">Total: ${C.fmtInt(c.n.kcal)} kcal · P ${C.fmtInt(c.n.p)} g · fibra ${C.fmtInt(c.n.fib)} g · ${C.fmtMoney(c.cost)} por persona</div></div>`;
    });
    h += `<p class="small muted">Tocá una comida para ver la receta, cambiarla o marcar que comés afuera. Las cantidades son por persona; la lista de compras ya multiplica por ${C.fmtPeople(p.people)}.</p>`;
  }
  v.innerHTML = h;
  $("#newplan").onclick = () => {
    if (w && !confirm("¿Armar una semana nueva? Se reemplaza el plan actual y se reinicia la lista de compras.")) return;
    newPlan(); render();
  };
  v.querySelectorAll("[data-meal]").forEach((b) => (b.onclick = () => mealMenu(...b.dataset.meal.split(",").map(Number))));
}

function mealMenu(di, mi) {
  const m = S.plan.days[di][mi], r = K.byId[m.r];
  openModal(`<h3>${C.DAY_NAMES[di]} · ${C.SLOT_LABEL[m.slot]}</h3><p><b>${esc(r.name)}</b></p>
    ${m.lo ? `<p class="small muted">Son las sobras de la cena del día anterior: no hay que cocinar.</p>` : ""}
    <button class="opt" id="mm-r">📖 Ver receta</button><button class="opt" id="mm-s">🔁 Cambiar por otra</button>
    <button class="opt" id="mm-o">${m.out ? "🏠 Al final como en casa" : "🍽 Como afuera (sacar de la lista)"}</button>
    <p class="right"><button class="btn ghost" data-close>Cerrar</button></p>`);
  $("#mm-r").onclick = () => recipeModal(r, m.f);
  $("#mm-s").onclick = () => swapModal(di, mi);
  $("#mm-o").onclick = () => { m.out = !m.out; save(); closeModal(); render(); };
}

function swapModal(di, mi) {
  const alts = P.alternatives(S.plan, di, mi, S.profile).slice(0, 15);
  openModal(`<h3>Elegí otra opción</h3>${alts.map((m, i) => {
    const r = K.byId[m.r], n = C.nMul(K.nutrition(r), m.f);
    return `<button class="opt" data-alt="${i}"><b>${esc(r.name)}</b><div class="small muted">${C.fmtInt(n.kcal)} kcal · P ${C.fmtInt(n.p)} g · fibra ${C.fmtInt(n.fib)} g · ${r.minutes}′</div></button>`;
  }).join("")}<p class="right"><button class="btn ghost" data-close>Cancelar</button></p>`);
  document.querySelectorAll("[data-alt]").forEach((b) => (b.onclick = () => { replaceMeal(di, mi, alts[+b.dataset.alt]); closeModal(); render(); }));
}

/** Reemplaza una comida; si era una cena cuyas sobras son el almuerzo de mañana, actualiza también ese almuerzo. */
function replaceMeal(di, mi, m) {
  const days = S.plan.days, old = days[di][mi];
  days[di][mi] = { ...m, out: false, lo: false };
  if (old.slot === "cena" && di + 1 < days.length) {
    const li = days[di + 1].findIndex((x) => x.slot === "almuerzo" && x.lo && x.r === old.r);
    if (li >= 0) days[di + 1][li] = { ...m, slot: "almuerzo", lo: true, out: false };
  }
  save();
}

function recipeModal(r, factor = 1) {
  const p = S.profile;
  let portions = Math.max(1, Math.round(p?.people ?? 1));
  const draw = () => {
    const n = C.nMul(K.nutrition(r), factor), cost = K.portionCost(r, stores(), factor);
    openModal(`<h3>${esc(r.name)}</h3><div class="small muted">${r.minutes} minutos · ${r.kind === "desayuno" ? "desayuno / merienda" : "almuerzo / cena"}</div>
      <div class="card hero"><div class="small"><b>Por porción${factor !== 1 ? ` (tu porción: ×${String(factor).replace(".", ",")})` : ""}</b></div>
      <div class="stats"><div class="stat"><b>${C.fmtInt(n.kcal)}</b><span>kcal</span></div><div class="stat"><b>${C.fmtInt(n.p)} g</b><span>proteína</span></div><div class="stat"><b>${C.fmtInt(n.fib)} g</b><span>fibra</span></div></div>
      <div class="stats"><div class="stat"><b>${C.fmtInt(n.c)} g</b><span>carbohidratos</span></div><div class="stat"><b>${C.fmtInt(n.f)} g</b><span>grasas</span></div><div class="stat"><b>${C.fmtMoney(cost)}</b><span>costo aprox.</span></div></div></div>
      <h2>Ingredientes</h2><div class="stepper">Para <button id="pm">−</button><b>${portions}</b><button id="pp">+</button> porciones</div>
      <ul>${r.ingredients.map((ri) => { const ing = K.ingredients[ri.id]; return ing ? `<li>${esc(ing.name)} — <b>${C.fmtAmount(ing, ri.g * factor * portions)}</b></li>` : ""; }).join("")}
      ${r.seasoning ? `<li class="muted">${esc(r.seasoning)} (a gusto)</li>` : ""}</ul>
      <h2>Preparación</h2><ol class="prep">${r.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>
      ${r.tip ? `<div class="card tip">💡 ${esc(r.tip)}</div>` : ""}
      <p class="small muted">Nutrición calculada ingrediente por ingrediente con la base del USDA (FoodData Central). Es una guía, no un consejo médico.</p>
      <p class="right"><button class="btn ghost" data-close>Cerrar</button></p>`);
    $("#pm").onclick = () => { if (portions > 1) { portions--; draw(); } };
    $("#pp").onclick = () => { if (portions < 12) { portions++; draw(); } };
  };
  draw();
}

// ---------------- Compras ----------------
function shopData() {
  const p = S.profile, st = stores();
  const items = C.shoppingList(S.plan, K, p.people);
  return { items, st, per: C.perStore(items, st, DB), split: C.bestSplit(items, st, DB, p.maxStores) };
}

function viewShopping(v) {
  const p = S.profile;
  if (!S.plan) { v.innerHTML = `<p>Primero armá la semana en la pestaña Semana.</p>`; return; }
  const { items, per, split } = shopData();
  let h = `<div class="row"><h1 class="grow">Compras</h1><button class="btn ghost" id="share">Copiar lista</button></div>
    <div class="small muted">${items.length} productos para la semana · ${C.fmtPeople(p.people)} · precios del ${esc(DB.date)}</div>
    <div class="small">Tocá un producto para ver de dónde sale cada precio y abrirlo en la web del súper.</div>`;
  if (split) {
    const bestSingle = per[0];
    h += `<div class="card hero"><div class="small"><b>${split.stores.length === 1 ? "Lo más barato: todo en un súper" : `Lo más barato: dividir entre ${split.stores.length} supers`}</b></div>
      <div class="big">${C.fmtMoney(split.total)}</div>`;
    for (const s of split.stores) {
      const its = Object.values(split.assign).filter((a) => a.store === s);
      h += `<div class="row" style="margin:3px 0">${chip(s)} <span>${its.length} productos · ${C.fmtMoney(its.reduce((a, x) => a + x.cost, 0))}</span></div>`;
    }
    if (split.missing.length) h += `<div class="small bad">No se consiguió online: ${esc(split.missing.join(", "))}</div>`;
    if (bestSingle && bestSingle.complete > split.total + 1 && split.stores.length > 1)
      h += `<div class="small">Ahorrás ${C.fmtMoney(bestSingle.complete - split.total)} contra comprar casi todo en ${C.storeById(bestSingle.store).label}.</div>`;
    const eaten = items.reduce((a, i) => a + (split.assign[i.ing.id] ? split.assign[i.ing.id].offer.up * i.need : 0), 0);
    h += `<div class="small" style="opacity:.8">Precio en envases enteros (lo que pagás en caja). Lo que se consume esta semana ronda ${C.fmtMoney(eaten)}.</div>`;
    if (split.stores.includes("coto")) h += `<p><button class="btn coto" data-go="coto">Armar el carrito de Coto →</button></p>`;
    h += `</div>`;
  }
  h += `<h2>Si comprás casi todo en un solo súper</h2>`;
  for (const s of per) {
    h += `<div class="item ${s.missing.length ? "clickable" : ""}" data-miss="${s.store}"><div style="width:96px">${chip(s.store)}</div>
      <div class="grow"><b>${C.fmtMoney(s.complete)}</b>${s.missing.length ? `<div class="small muted">${C.fmtMoney(s.total)} acá + ${C.fmtMoney(s.complete - s.total)} de lo que falta en otro lado</div>` : ""}</div>
      <div class="small ${s.missing.length ? "muted" : "good"}">${s.missing.length ? `faltan ${s.missing.length} ›` : "tiene todo"}</div></div>`;
  }
  let aisle = "";
  for (const it of items) {
    if (it.ing.aisle !== aisle) { aisle = it.ing.aisle; h += `<h2>${esc(aisle)}</h2>`; }
    const done = S.checked.has(it.ing.id), pk = split?.assign[it.ing.id];
    h += `<div class="item ${done ? "done" : ""}"><input type="checkbox" data-check="${it.ing.id}" ${done ? "checked" : ""} aria-label="Ya lo tengo">
      <div class="grow clickable" data-detail="${it.ing.id}"><div class="iname">${esc(it.ing.name)}</div>
      <div class="small muted">${C.fmtAmount(it.ing, it.grams)}${pk ? " · " + esc(pk.offer.n) + (pk.offer.w ? "" : " ×" + C.packs(pk.offer, it.need)) : ""}</div></div>
      ${pk ? `<div class="right"><b>${C.fmtMoney(pk.cost)}</b><div>${chip(pk.store)}</div></div>` : `<span class="small bad">sin precio</span>`}</div>`;
  }
  h += `<p class="small muted">Tildá lo que ya tenés en casa: no se carga en el carrito de Coto.</p>`;
  v.innerHTML = h;
  v.querySelectorAll("[data-check]").forEach((c) => (c.onchange = () => {
    c.checked ? S.checked.add(c.dataset.check) : S.checked.delete(c.dataset.check); save();
    c.closest(".item").classList.toggle("done", c.checked);
  }));
  v.querySelectorAll("[data-detail]").forEach((d) => (d.onclick = () => offersModal(items.find((i) => i.ing.id === d.dataset.detail))));
  v.querySelectorAll("[data-miss]").forEach((d) => (d.onclick = () => {
    const s = per.find((x) => x.store === d.dataset.miss);
    if (s.missing.length) openModal(`<h3>${C.storeById(s.store).label}: no se encontró online</h3><ul>${s.missing.map((m) => `<li>${esc(m)}</li>`).join("")}</ul><p class="right"><button class="btn ghost" data-close>OK</button></p>`);
  }));
  v.querySelector("[data-go]")?.addEventListener("click", () => { S.coto.mode = "split"; save(); go("coto"); });
  $("#share").onclick = () => copy(shareText(items, split), "Lista copiada: pegala en WhatsApp o donde quieras");
}

function offersModal(item) {
  const unit = { kg: "kg", l: "litro" }[item.ing.shop.base] ?? "unidad";
  const rows = stores().map((s) => C.pick(item, s, DB)).filter(Boolean).sort((a, b) => a.cost - b.cost);
  const missing = stores().filter((s) => !rows.some((r) => r.store === s));
  openModal(`<h3>${esc(item.ing.name)}</h3><p>Hace falta: <b>${C.fmtAmount(item.ing, item.grams)}</b></p>
    ${rows.map((pk) => { const u = C.offerUrl(pk.offer, pk.store); return `<div class="item"><div class="grow">
      <div>${chip(pk.store)} <b>${C.fmtMoney(pk.cost)}</b> <span class="small muted">(${C.fmtMoney(pk.offer.up)} por ${unit})</span></div>
      <div class="small muted">${esc(pk.offer.n)}${pk.offer.w ? " · se vende por peso" : ` · ${C.packs(pk.offer, item.need)} × ${C.fmtMoney(pk.offer.pp)}`}</div>
      ${pk.offer.promo ? `<div class="small good">Promo: ${esc(pk.offer.promo)}</div>` : ""}
      ${u ? `<a class="small" href="${esc(u)}" target="_blank" rel="noopener">Ver en la web de ${C.storeById(pk.store).label} ›</a>` : ""}</div></div>`; }).join("")}
    ${missing.length ? `<p class="small">Sin stock online o sin coincidencia en: ${missing.map((s) => C.storeById(s).label).join(", ")}</p>` : ""}
    <p class="small muted">Datos nutricionales: ${esc(item.ing.fdcDesc)} (USDA).${item.ing.note ? " " + esc(item.ing.note) : ""}</p>
    <p class="right"><button class="btn ghost" data-close>Cerrar</button></p>`);
}

function shareText(items, split) {
  let s = `🛒 Lista de la semana (${C.fmtPeople(S.profile.people)})\n`;
  if (split) {
    for (const st of split.stores) {
      s += `\n*${C.storeById(st).label}*\n`;
      for (const it of items) {
        const pk = split.assign[it.ing.id];
        if (!pk || pk.store !== st) continue;
        s += `☐ ${it.ing.name} — ${C.fmtAmount(it.ing, it.grams)} (${pk.offer.n}${pk.offer.w ? "" : " ×" + C.packs(pk.offer, it.need)}) ${C.fmtMoney(pk.cost)}\n`;
        const u = C.offerUrl(pk.offer, st); if (u) s += `   ${u}\n`;
      }
    }
    if (split.missing.length) s += `\n*Otros*\n${split.missing.map((m) => "☐ " + m).join("\n")}\n`;
    s += `\nTotal estimado: ${C.fmtMoney(split.total)}`;
  } else for (const it of items) s += `☐ ${it.ing.name} — ${C.fmtAmount(it.ing, it.grams)}\n`;
  return s;
}

async function copy(text, ok) {
  try { await navigator.clipboard.writeText(text); toast(ok); }
  catch {
    openModal(`<h3>Copialo a mano</h3><textarea style="width:100%;height:220px">${esc(text)}</textarea><p class="right"><button class="btn ghost" data-close>Listo</button></p>`);
    const ta = $("#modal textarea"); ta.focus(); ta.select();
  }
}

// ---------------- Carrito de Coto ----------------
/** Líneas del carrito: por ingrediente, la oferta de Coto elegida (por defecto la que sale menos para lo que hace falta). */
function cotoLines() {
  if (!S.plan) return [];
  const { items, split } = shopData();
  return items.filter((it) => S.coto.mode === "all" || split?.assign[it.ing.id]?.store === "coto").map((it) => {
    const offers = DB.offers(it.ing.id, "coto").filter((o) => o.sku);
    const ranked = offers.map((o, i) => ({ o, i, cost: C.checkoutCost(o, it.need) })).sort((a, b) => a.cost - b.cost);
    const sel = S.coto.sel[it.ing.id];
    const chosen = sel === -1 ? null : ranked.find((r) => r.i === sel) ?? ranked[0] ?? null;
    const include = sel !== -1 && !S.checked.has(it.ing.id) && !!chosen;
    const q = chosen ? C.cotoQty(chosen.o, it.need) : null;
    return { it, ranked, chosen, include, q, cost: chosen ? (chosen.o.w ? q.qty * chosen.o.up : q.qty * chosen.o.pp) : 0 };
  });
}

function viewCoto(v) {
  const lines = cotoLines();
  const inc = lines.filter((l) => l.include);
  const ex = S.coto.extras;
  const total = inc.reduce((a, l) => a + l.cost, 0) + ex.reduce((a, e) => a + e.q * (e.w ? e.up : e.pp), 0);
  const n = inc.length + ex.length;
  let h = `<h1>Carrito de Coto</h1>
  <p class="small muted">Changuito arma la lista con productos reales de Coto y un favorito del navegador los carga en tu carrito de coto.com.ar. No compra nada: después revisás y pagás vos en Coto. Precios del ${esc(DB.date)}.</p>`;
  if (!S.plan) h += `<p>Armá la semana primero (pestaña Semana) o sumá productos sueltos abajo.</p>`;
  else h += `<div class="chips"><button class="toggle ${S.coto.mode === "all" ? "on" : ""}" data-mode="all">Toda la lista en Coto</button>
    <button class="toggle ${S.coto.mode === "split" ? "on" : ""}" data-mode="split">Solo lo que conviene en Coto</button></div>`;
  h += `<div class="card hero"><div class="row"><div class="grow"><div class="small"><b>${n} productos</b></div><div class="big">${C.fmtMoney(total)}</div>
    <div class="small" style="opacity:.8">estimado; lo pesable se cobra por lo que pese</div></div>
    <button class="btn coto" id="copycart" ${n ? "" : "disabled"}>Copiar carrito</button></div></div>`;
  h += `<details class="card" ${LS.get("bmSeen", false) ? "" : "open"}><summary><b>Cómo cargarlo en Coto</b> (desde la compu)</summary>
    <ol class="steps" style="margin-top:12px">
    <li><b>Una sola vez:</b> arrastrá este botón a la barra de favoritos del navegador (si no la ves: Ctrl+Shift+B, o ⌘+Shift+B en Mac).<br>
      <a class="bm" id="bm" href="#">🛒 Changuito → Coto</a></li>
    <li>Tocá <b>Copiar carrito</b> acá arriba.</li>
    <li>Abrí <a href="https://www.coto.com.ar" target="_blank" rel="noopener">coto.com.ar</a>, iniciá sesión y elegí domicilio de entrega o sucursal.</li>
    <li>Tocá el favorito <b>🛒 Changuito → Coto</b>, pegá (Ctrl+V / ⌘+V) y Enter. Se suma a lo que ya tengas en el carrito.</li>
    </ol><p class="small muted">Lo que tildaste como "ya tengo" en Compras no se carga. La primera vez revisá que las cantidades de los productos por kilo hayan quedado bien.</p></details>`;
  if (lines.length) {
    h += `<h2>De tu semana</h2>`;
    for (const l of lines) {
      const { it } = l;
      h += `<div class="item citem ${l.include ? "" : "done"}"><input type="checkbox" data-inc="${it.ing.id}" ${l.include ? "checked" : ""} ${l.ranked.length && !S.checked.has(it.ing.id) ? "" : "disabled"}>
        <div class="grow"><div class="iname">${esc(it.ing.name)} <span class="small muted">· hace falta ${C.fmtAmount(it.ing, it.grams)}</span></div>
        ${S.checked.has(it.ing.id) ? `<div class="small muted">Lo marcaste como "ya tengo" en Compras</div>` :
          l.ranked.length ? `<select data-sel="${it.ing.id}">${l.ranked.map((r) => `<option value="${r.i}" ${l.chosen?.i === r.i ? "selected" : ""}>${esc(r.o.n)} — ${C.fmtMoney(r.o.pp)}${r.o.w ? "/kg" : ""} → ${C.cotoQty(r.o, it.need).label}</option>`).join("")}</select>`
          : `<div class="small bad">Coto no lo tiene online</div>`}</div>
        ${l.include ? `<div class="right"><b>${l.q.label}</b><div class="small">${C.fmtMoney(l.cost)}</div></div>` : ""}</div>`;
    }
  }
  h += `<h2>Sumar otros productos de Coto</h2>
    <form id="cs" class="row"><input type="search" id="csq" placeholder="Ej: yerba, detergente, papel higiénico" class="grow" value="${esc(S.cs?.q ?? "")}"><button class="btn">Buscar</button></form>
    ${S.cs?.msg ? `<p class="small muted">${esc(S.cs.msg)}</p>` : ""}
    ${(S.cs?.hits ?? []).map((x, i) => `<div class="item"><div class="grow"><div>${esc(x.n)}</div>
      <div class="small muted">${C.fmtMoney(x.pp)}${x.w ? " por kg" : ""}${!x.w && x.up && x.fmt ? ` · ${C.fmtMoney(x.up)} por ${esc(x.fmt.toLowerCase())}` : ""}</div></div>
      <button class="btn ghost" data-add="${i}">Agregar</button></div>`).join("")}`;
  if (ex.length) {
    h += `<h2>Extras</h2>`;
    ex.forEach((e, i) => {
      h += `<div class="item"><div class="grow"><div class="iname">${esc(e.n)}</div><div class="small muted">${C.fmtMoney(e.w ? e.up : e.pp)}${e.w ? " por kg" : ""}</div></div>
        <input class="qty" type="number" min="${e.w ? e.step || 0.25 : 1}" step="${e.w ? e.step || 0.25 : 1}" value="${e.q}" data-exq="${i}"> ${e.w ? "kg" : "u"}
        <button class="link bad" data-exdel="${i}" aria-label="Quitar">✕</button></div>`;
    });
  }
  v.innerHTML = h;

  const bm = $("#bm");
  bm.href = BOOKMARKLET;
  bm.onclick = (e) => { e.preventDefault(); toast("Arrastralo a la barra de favoritos (no hace falta hacer clic acá)"); };
  v.querySelector("details").addEventListener("toggle", () => LS.set("bmSeen", true));
  v.querySelectorAll("[data-mode]").forEach((b) => (b.onclick = () => { S.coto.mode = b.dataset.mode; save(); render(); }));
  v.querySelectorAll("[data-inc]").forEach((c) => (c.onchange = () => {
    const id = c.dataset.inc;
    if (c.checked) delete S.coto.sel[id]; else S.coto.sel[id] = -1;
    save(); render();
  }));
  v.querySelectorAll("[data-sel]").forEach((s) => (s.onchange = () => { S.coto.sel[s.dataset.sel] = +s.value; save(); render(); }));
  v.querySelectorAll("[data-exq]").forEach((inp) => (inp.onchange = () => {
    const e = ex[+inp.dataset.exq], x = parseFloat(String(inp.value).replace(",", "."));
    if (x > 0) e.q = e.w ? Math.round(x * 1000) / 1000 : Math.round(x);
    save(); render();
  }));
  v.querySelectorAll("[data-exdel]").forEach((b) => (b.onclick = () => { ex.splice(+b.dataset.exdel, 1); save(); render(); }));
  $("#cs").onsubmit = (e) => { e.preventDefault(); cotoSearch($("#csq").value.trim()); };
  v.querySelectorAll("[data-add]").forEach((b) => (b.onclick = () => addExtra(S.cs.hits[+b.dataset.add])));
  $("#copycart").onclick = () => {
    const out = inc.map((l) => ({ sku: l.chosen.o.sku, prod: l.chosen.o.prod, q: l.q.qty, n: l.chosen.o.n, lbl: l.q.label }))
      .concat(ex.map((e) => ({ sku: e.sku, prod: e.prod, q: e.q, n: e.n, lbl: e.w ? `${String(e.q).replace(".", ",")} kg` : `${e.q} u` })));
    copy("CHANGUITO:" + JSON.stringify({ v: 1, items: out }), `Carrito copiado (${out.length} productos). Ahora andá a coto.com.ar y tocá el favorito.`);
  };
}

/** Búsqueda en vivo en Coto (su buscador público permite CORS). */
async function cotoSearch(q) {
  if (!q) return;
  S.cs = { q, hits: [], msg: "Buscando en Coto…" }; render();
  try {
    const u = "https://www.coto.com.ar/sitios/cdigi/categoria?_dyncharset=utf-8&Nrpp=20&format=json&Ntt=" + encodeURIComponent(q);
    const d = await (await fetch(u)).json();
    let recs = [];
    for (const c of d.contents?.[0]?.Main ?? []) for (const cc of c.contents ?? []) if (cc.records && !recs.length) recs = cc.records;
    const hits = recs.map((r) => {
      const a = r.records?.[0]?.attributes ?? {}, f = (k) => (a[k] ?? [""])[0];
      const w = f("product.unidades.esPesable") === "1";
      const price = parseFloat(f("sku.activePrice")), ref = parseFloat(f("sku.referencePrice"));
      const min = parseFloat(f("product.cantidadMinima")) / 1000 || null, step = parseFloat(f("product.saltoCantidad")) / 1000 || null;
      return { n: f("product.displayName").trim(), sku: f("sku.repositoryId"), prod: f("product.repositoryId"), pp: price, up: w ? price : ref, w, min, step, fmt: f("product.cFormato").trim() };
    }).filter((h) => h.sku && h.pp > 0);
    S.cs = { q, hits, msg: hits.length ? "" : `No encontré nada para "${q}".` };
  } catch (e) {
    S.cs = { q, hits: [], msg: `Coto no respondió (${e.message}). Probá de nuevo en un rato.` };
  }
  if (S.tab === "coto") render();
}

function addExtra(h) {
  const e = S.coto.extras.find((x) => x.sku === h.sku);
  if (e) e.q = h.w ? Math.round((e.q + (h.step || 0.25)) * 1000) / 1000 : e.q + 1;
  else S.coto.extras.push({ ...h, q: h.w ? Math.max(h.min || 0.25, h.step || 0.25) : 1 });
  save(); toast("Agregado: " + h.n); render();
}

// ---------------- Recetas ----------------
function viewRecipes(v) {
  const F = S.recipeFilter;
  const filters = [["desayuno", "Desayunos y meriendas"], ["principal", "Almuerzos y cenas"], ["veg", "Vegetarianas"], ["fibra", "Mucha fibra"], ["rapida", "Rápidas"], ["mias", "Aptas para mí"]];
  const list = K.recipes.filter((r) => {
    const n = K.nutrition(r), q = C.norm(F.q);
    return (!q || C.norm(r.name).includes(q) || r.ingredients.some((ri) => C.norm(K.ingredients[ri.id]?.name ?? "").includes(q))) &&
      (!F.f.includes("desayuno") || r.kind === "desayuno") && (!F.f.includes("principal") || r.kind === "principal") &&
      (!F.f.includes("veg") || K.isVegetarian(r)) && (!F.f.includes("fibra") || n.fib >= (r.kind === "desayuno" ? 7 : 10)) &&
      (!F.f.includes("rapida") || r.minutes <= 25) && (!F.f.includes("mias") || !S.profile || K.allowed(r, S.profile));
  }).sort((a, b) => a.name.localeCompare(b.name, "es"));
  v.innerHTML = `<h1>Recetas</h1><input type="search" id="rq" placeholder="Buscar receta o ingrediente" value="${esc(F.q)}">
    <div class="chips">${filters.map(([k, l]) => `<button class="toggle ${F.f.includes(k) ? "on" : ""}" data-f="${k}">${l}</button>`).join("")}</div>
    <div class="small muted">${list.length} recetas</div>
    ${list.map((r) => { const n = K.nutrition(r); return `<div class="card clickable" data-r="${r.id}"><b>${esc(r.name)}</b>
      <div class="small muted">${r.minutes}′ · ${C.fmtInt(n.kcal)} kcal · P ${C.fmtInt(n.p)} g · fibra ${C.fmtInt(n.fib)} g · ~${C.fmtMoney(K.portionCost(r, stores()))} la porción</div></div>`; }).join("")}`;
  const rq = $("#rq");
  rq.oninput = () => { F.q = rq.value; const pos = rq.selectionStart; render(); const n = $("#rq"); n.focus(); n.setSelectionRange(pos, pos); };
  v.querySelectorAll("[data-f]").forEach((b) => (b.onclick = () => { const k = b.dataset.f; F.f = F.f.includes(k) ? F.f.filter((x) => x !== k) : [...F.f, k]; render(); }));
  v.querySelectorAll("[data-r]").forEach((c) => (c.onclick = () => recipeModal(K.byId[c.dataset.r], 1)));
}

// ---------------- Perfil ----------------
function viewProfile(v) {
  const onboarding = !S.profile;
  const p = structuredClone(S.profile ?? C.defaultProfile());
  const draw = () => {
    const t = C.computeTargets(p);
    const tog = (on, attrs, label) => `<button type="button" class="toggle ${on ? "on" : ""}" ${attrs}>${label}</button>`;
    v.innerHTML = `<h1>${onboarding ? "¡Hola! Armemos tu plan" : "Perfil"}</h1>
    ${onboarding ? `<p class="muted">Con estos datos calculo cuánto comer por día (calorías, proteína y fibra), armo la semana y comparo precios en 7 supers. Todo queda guardado solo en este navegador.</p>` : ""}
    <h2>Vos</h2>
    <label class="field"><span>Nombre (opcional)</span><input type="text" data-k="name" value="${esc(p.name)}"></label>
    <div class="chips">${tog(p.female, 'data-set="female:1"', "Mujer")}${tog(!p.female, 'data-set="female:0"', "Varón")}</div>
    <div class="grid3"><label class="field"><span>Edad</span><input type="number" data-k="age" data-num value="${p.age}"></label>
      <label class="field"><span>Altura (cm)</span><input type="number" data-k="heightCm" data-num value="${p.heightCm}"></label>
      <label class="field"><span>Peso (kg)</span><input type="number" step="0.1" data-k="weightKg" data-num value="${p.weightKg}"></label></div>
    <h2>Actividad física</h2>${C.ACTIVITY.map(([l], i) => `<label class="radio"><input type="radio" name="act" data-set="activity:${i}" ${p.activity === i ? "checked" : ""}> ${l}</label>`).join("")}
    <h2>Objetivo</h2><div class="chips">${C.GOALS.map(([l], i) => tog(p.goal === i, `data-set="goal:${i}"`, l)).join("")}</div>
    <div class="card hero"><div class="small"><b>Tu objetivo diario</b></div>
      <div class="stats"><div class="stat"><b>${t.kcal}</b><span>kcal</span></div><div class="stat"><b>${t.protein} g</b><span>proteína</span></div><div class="stat"><b>${t.fiber} g</b><span>fibra</span></div></div>
      <div class="small"><b>Cómo lo calculo:</b><ul style="margin:4px 0;padding-left:18px">${t.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>
      Si una nutricionista te dio otros números, ponelos acá y uso esos:</div>
      <div class="grid3"><label class="field"><span>kcal</span><input type="number" data-k="customKcal" data-opt value="${p.customKcal ?? ""}"></label>
      <label class="field"><span>prot. g</span><input type="number" data-k="customProtein" data-opt value="${p.customProtein ?? ""}"></label>
      <label class="field"><span>fibra g</span><input type="number" data-k="customFiber" data-opt value="${p.customFiber ?? ""}"></label></div></div>
    <h2>Comidas que querés planear</h2><div class="chips">${C.SLOTS.map((s) => tog(p.meals.includes(s), `data-arr="meals:${s}"`, C.SLOT_LABEL[s])).join("")}</div>
    <label class="radio"><input type="checkbox" data-bool="leftovers" ${p.leftovers ? "checked" : ""}> Cocinar de más a la noche y almorzar las sobras</label>
    <h2>Cómo comés</h2><div class="chips">${["Como de todo", "Vegetariana", "Pescetariana"].map((l, i) => tog(p.diet === i, `data-set="diet:${i}"`, l)).join("")}</div>
    <div class="small"><b>Sin…</b></div><div class="chips">${[["cerdo", "Cerdo"], ["pescado", "Pescado"], ["lactosa", "Lácteos"], ["gluten", "Gluten (TACC)"], ["huevo", "Huevo"], ["frutos_secos", "Maní y nueces"]].map(([k, l]) => tog(p.exclude.includes(k), `data-arr="exclude:${k}"`, l)).join("")}</div>
    <h2>Compras</h2><div>¿Para cuántas personas se cocina?</div>
    <div class="stepper" style="margin:6px 0"><button type="button" id="pm">−</button><b>${C.fmtPeople(p.people)}</b><button type="button" id="pp">+</button></div>
    <div class="small muted">Contá un chico como media porción.</div>
    <label class="field"><span>Presupuesto semanal para comida ($)</span><input type="number" data-k="budget" data-num value="${p.budget}"></label>
    <div class="small"><b>Supers donde comprás</b></div><div class="chips">${C.STORES.map((s) => tog(p.stores.includes(s.id), `data-arr="stores:${s.id}"`, s.label)).join("")}</div>
    <div class="small"><b>¿En cuántos supers como máximo estás dispuesta a comprar?</b></div><div class="chips">${[1, 2, 3].map((n) => tog(p.maxStores === n, `data-set="maxStores:${n}"`, n === 1 ? "1 solo" : n)).join("")}</div>
    <p><button class="btn block" id="saveprof">${onboarding ? "Armar mi semana" : "Guardar"}</button></p>
    ${onboarding ? "" : `<p class="small muted">Si cambiás datos que afectan el plan (cuerpo, objetivo, dieta, comidas) se arma una semana nueva.</p>`}
    <p class="small muted">Changuito es una guía para organizarse, no reemplaza a una nutricionista. Precios: webs públicas de cada súper, actualizados automáticamente; pueden variar por sucursal.</p>`;

    v.querySelectorAll("[data-k]").forEach((inp) => (inp.onchange = () => {
      const k = inp.dataset.k, raw = inp.value.trim().replace(",", ".");
      if (inp.hasAttribute("data-opt")) {
        const x = parseInt(raw, 10);
        const ok = { customKcal: [1000, 5000], customProtein: [20, 300], customFiber: [5, 80] }[k];
        p[k] = x >= ok[0] && x <= ok[1] ? x : null;
      } else if (inp.hasAttribute("data-num")) {
        const x = parseFloat(raw);
        const lim = { age: [12, 100], heightCm: [120, 220], weightKg: [30, 250], budget: [1000, 10000000] }[k];
        if (!isNaN(x)) p[k] = k === "weightKg" ? Math.min(lim[1], Math.max(lim[0], x)) : Math.round(Math.min(lim[1], Math.max(lim[0], x)));
      } else p[k] = inp.value.trim();
      draw();
    }));
    v.querySelectorAll("[data-set]").forEach((b) => (b.onclick = () => {
      const [k, val] = b.dataset.set.split(":"); p[k] = k === "female" ? val === "1" : +val; draw();
    }));
    v.querySelectorAll("[data-arr]").forEach((b) => (b.onclick = () => {
      const [k, val] = b.dataset.arr.split(":"); p[k] = p[k].includes(val) ? p[k].filter((x) => x !== val) : [...p[k], val]; draw();
    }));
    v.querySelectorAll("[data-bool]").forEach((c) => (c.onchange = () => { p[c.dataset.bool] = c.checked; }));
    $("#pm").onclick = () => { if (p.people > 1) { p.people -= 0.5; draw(); } };
    $("#pp").onclick = () => { if (p.people < 10) { p.people += 0.5; draw(); } };
    $("#saveprof").onclick = () => {
      if (!p.meals.length) p.meals = ["almuerzo", "cena"];
      if (!p.stores.length) p.stores = C.STORES.map((s) => s.id);
      const key = (x) => JSON.stringify({ ...x, name: "", people: 0, budget: 0, stores: [], maxStores: 0 });
      const regen = onboarding || !S.plan || key(S.profile) !== key(p);
      S.profile = p;
      if (regen) newPlan(); else save();
      go("semana");
    };
  };
  draw();
}

boot().catch((e) => { $("#view").innerHTML = `<p class="bad">No pude cargar los datos: ${esc(e.message)}</p>`; });
