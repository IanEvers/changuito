// Núcleo de Changuito: port 1:1 de app/src/main/java/ar/changuito/core (Model, Planner, Basket).
// Sin dependencias, corre en el navegador y en node (para tests).

export const STORES = [
  { id: "coto", label: "Coto", host: "https://www.coto.com.ar", color: "#D32F2F" },
  { id: "carrefour", label: "Carrefour", host: "https://www.carrefour.com.ar", color: "#1565C0" },
  { id: "jumbo", label: "Jumbo", host: "https://www.jumbo.com.ar", color: "#2E7D32" },
  { id: "disco", label: "Disco", host: "https://www.disco.com.ar", color: "#C62828" },
  { id: "vea", label: "Vea", host: "https://www.vea.com.ar", color: "#00897B" },
  { id: "dia", label: "Día", host: "https://diaonline.supermercadosdia.com.ar", color: "#E53935" },
  { id: "changomas", label: "ChangoMás", host: "https://www.masonline.com.ar", color: "#6A1B9A" },
];
export const storeById = (id) => STORES.find((s) => s.id === id);

// ---------------- Nutrición ----------------
export const N0 = () => ({ kcal: 0, p: 0, c: 0, f: 0, fib: 0 });
const nAdd = (a, b) => ({ kcal: a.kcal + b.kcal, p: a.p + b.p, c: a.c + b.c, f: a.f + b.f, fib: a.fib + b.fib });
export const nMul = (a, k) => ({ kcal: a.kcal * k, p: a.p * k, c: a.c * k, f: a.f * k, fib: a.fib * k });

// ---------------- Ingredientes / ofertas ----------------
/** Gramos de receta -> unidades base de compra (kg, l o u). */
export function gramsToBase(ing, g) {
  if (ing.shop.base === "kg") return g / 1000;
  if (ing.shop.base === "l") return g / 1000 / (ing.dens ?? 1);
  return g / (ing.unitG ?? 50);
}

export const offerUrl = (o, store) => (o.u ? (o.u.startsWith("http") ? o.u : storeById(store).host + o.u) : null);

/** Costo de llevar `need` unidades base con esta oferta (envases enteros salvo que sea por peso). */
export function checkoutCost(o, need) {
  if (o.w || o.s <= 0) return need * o.up;
  return Math.max(1, Math.ceil(need / o.s - 1e-6)) * o.pp;
}
export const packs = (o, need) => (o.w || o.s <= 0 ? 0 : Math.max(1, Math.ceil(need / o.s - 1e-6)));

export class PriceDb {
  constructor(json) { this.date = json.date; this.items = json.items; this.stats = json.stats || {}; }
  offers(ingId, store) { return this.items[ingId]?.[store] ?? []; }
  best(ingId, store) {
    let b = null;
    for (const o of this.offers(ingId, store)) if (!b || o.up < b.up) b = o;
    return b;
  }
}

// ---------------- Perfil y objetivos ----------------
export const SLOTS = ["desayuno", "almuerzo", "merienda", "cena"];
export const SLOT_LABEL = { desayuno: "Desayuno", almuerzo: "Almuerzo", merienda: "Merienda", cena: "Cena" };
const SLOT_SHARE = { desayuno: 0.25, almuerzo: 0.35, merienda: 0.10, cena: 0.30 };
export const DAY_NAMES = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
export const ACTIVITY = [["Sedentaria (poco movimiento)", 1.2], ["Liviana (1–3 días de ejercicio)", 1.375],
  ["Moderada (3–5 días)", 1.55], ["Muy activa (6–7 días)", 1.725]];
export const GOALS = [["Bajar de peso", 0.82], ["Mantener", 1.0], ["Subir / ganar músculo", 1.10]];

export function defaultProfile() {
  return {
    name: "", female: true, age: 28, heightCm: 163, weightKg: 60, activity: 1, goal: 1, people: 2, budget: 120000,
    diet: 0, exclude: [], disliked: [], meals: [...SLOTS], stores: STORES.map((s) => s.id), maxStores: 2,
    leftovers: true, customKcal: null, customProtein: null, customFiber: null,
  };
}

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const rnd = Math.round;
const dec = (x) => String(x).replace(".", ",");

export function fiberAI(female, age) {
  if (age < 14) return female ? 26 : 31;
  if (age < 19) return female ? 26 : 38;
  if (age <= 50) return female ? 25 : 38;
  return female ? 21 : 30;
}

export function computeTargets(p) {
  const bmr = 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age + (p.female ? -161 : 5);
  const act = ACTIVITY[clamp(p.activity, 0, 3)][1];
  const tdee = bmr * act;
  const g = GOALS[clamp(p.goal, 0, 2)][1];
  const kcalCalc = rnd((tdee * g) / 10) * 10;
  const kcal = p.customKcal ?? kcalCalc;
  const gPerKg = p.goal === 1 ? 1.2 : 1.6;
  const protCalc = rnd(Math.min(p.weightKg * gPerKg, (kcal * 0.3) / 4));
  const prot = p.customProtein ?? protCalc;
  const ai = fiberAI(p.female, p.age);
  const fibCalc = Math.max(ai, rnd((14 * kcal) / 1000));
  const fib = p.customFiber ?? fibCalc;
  const goalTxt = g < 1 ? `−${rnd((1 - g) * 100)}%` : g > 1 ? `+${rnd((g - 1) * 100)}%` : "sin cambio";
  const lines = [
    `Metabolismo basal (Mifflin-St Jeor): 10×${dec(p.weightKg)} kg + 6,25×${p.heightCm} cm − 5×${p.age} años ${p.female ? "− 161" : "+ 5"} = ${rnd(bmr)} kcal`,
    `× actividad ${dec(act)} = ${rnd(tdee)} kcal`,
    `× objetivo "${GOALS[p.goal][0]}" (${goalTxt}) = ${kcalCalc} kcal` + (p.customKcal != null ? `  → usás ${kcal} (manual)` : ""),
    `Proteína: ${dec(gPerKg)} g por kg de peso, tope 30% de las calorías = ${protCalc} g` + (p.customProtein != null ? `  → usás ${prot} g (manual)` : ""),
    `Fibra: lo mayor entre 14 g cada 1000 kcal (${rnd((14 * kcal) / 1000)} g) y la ingesta adecuada para ${p.female ? "mujeres" : "varones"} de ${p.age} años (${ai} g) = ${fibCalc} g` + (p.customFiber != null ? `  → usás ${fib} g (manual)` : ""),
  ];
  return { kcal, protein: prot, fiber: fib, lines };
}

// ---------------- Cocina: nutrición y costo ----------------
export class Kitchen {
  constructor(ingredients, recipes, prices) {
    this.ingredients = Object.fromEntries(ingredients.map((i) => [i.id, i]));
    this.recipes = recipes;
    this.byId = Object.fromEntries(recipes.map((r) => [r.id, r]));
    this.prices = prices;
    this._nut = new Map();
  }
  nutrition(r) {
    let n = this._nut.get(r.id);
    if (!n) {
      n = r.ingredients.reduce((acc, ri) => nAdd(acc, nMul(this.ingredients[ri.id]?.per100 ?? N0(), ri.g / 100)), N0());
      this._nut.set(r.id, n);
    }
    return n;
  }
  tags(r) { return new Set(r.ingredients.flatMap((ri) => this.ingredients[ri.id]?.tags ?? [])); }
  isVegetarian(r) { const t = this.tags(r); return !t.has("carne") && !t.has("pescado"); }
  allowed(r, p) {
    const t = this.tags(r);
    if (p.diet === 1 && (t.has("carne") || t.has("pescado"))) return false;
    if (p.diet === 2 && t.has("carne")) return false;
    if (p.exclude.some((x) => t.has(x))) return false;
    if (r.ingredients.some((ri) => p.disliked.includes(ri.id))) return false;
    return true;
  }
  cheapestUnit(ingId, stores) {
    let m = null;
    for (const s of stores) { const b = this.prices.best(ingId, s); if (b && (m === null || b.up < m)) m = b.up; }
    return m;
  }
  portionCost(r, stores, factor = 1) {
    let t = 0;
    for (const ri of r.ingredients) {
      const ing = this.ingredients[ri.id];
      if (!ing) continue;
      t += (this.cheapestUnit(ri.id, stores) ?? 0) * gramsToBase(ing, ri.g * factor);
    }
    return t;
  }
}

// ---------------- Planner ----------------
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const activeStores = (p) => { const s = STORES.map((x) => x.id).filter((id) => p.stores.includes(id)); return s.length ? s : STORES.map((x) => x.id); };

export class Planner {
  constructor(k) { this.k = k; }

  slotKcal(p, t) {
    const sel = SLOTS.filter((s) => p.meals.includes(s));
    const tot = sel.reduce((a, s) => a + SLOT_SHARE[s], 0);
    return Object.fromEntries(sel.map((s) => [s, (t.kcal * SLOT_SHARE[s]) / tot]));
  }
  pool(slot) { return slot === "desayuno" || slot === "merienda" ? "desayuno" : "principal"; }
  factorFor(r, kcal, slot) {
    const base = this.k.nutrition(r).kcal;
    const [lo, hi] = slot === "merienda" ? [0.5, 1.2] : [0.6, 1.8];
    return Math.round(clamp(kcal / base, lo, hi) * 10) / 10;
  }
  mealNutr(m) { const r = this.k.byId[m.r]; return r ? nMul(this.k.nutrition(r), m.f) : N0(); }
  mealCost(m, stores) { const r = this.k.byId[m.r]; return r ? this.k.portionCost(r, stores, m.f) : 0; }

  check(day, t, stores, p) {
    const eaten = day.filter((m) => !m.out);
    const n = eaten.reduce((a, m) => nAdd(a, this.mealNutr(m)), N0());
    const share = this.slotKcal(p, t);
    const outKcal = day.filter((m) => m.out).reduce((a, m) => a + (share[m.slot] ?? 0), 0);
    const frac = t.kcal > 0 ? (t.kcal - outKcal) / t.kcal : 1;
    const cost = eaten.reduce((a, m) => a + this.mealCost(m, stores), 0);
    const kcalOk = Math.abs(n.kcal - t.kcal * frac) <= t.kcal * frac * 0.1;
    const protOk = n.p >= t.protein * frac * 0.9;
    const fibOk = n.fib >= t.fiber * frac * 0.9;
    return { n, kcalOk, protOk, fibOk, cost, ok: kcalOk && protOk && fibOk };
  }

  plan(p, seed = Date.now(), today = "") {
    const t = computeTargets(p);
    const stores = activeStores(p);
    const share = this.slotKcal(p, t);
    const pools = {
      desayuno: this.k.recipes.filter((r) => r.kind === "desayuno" && this.k.allowed(r, p)),
      principal: this.k.recipes.filter((r) => r.kind === "principal" && this.k.allowed(r, p)),
    };
    const rand = mulberry32(seed % 2147483647);
    const budgetDay = p.budget / 7 / Math.max(p.people, 1);
    let costW = 0.4, best = null;
    const slots = SLOTS.filter((s) => p.meals.includes(s));
    for (let attempt = 0; attempt < 4; attempt++) {
      const used = new Map();
      const days = [];
      let prevDinner = null;
      for (let d = 0; d < 7; d++) {
        let bestDay = null, bestScore = Infinity;
        for (let i = 0; i < 350; i++) {
          const meals = [];
          for (const slot of slots) {
            if (slot === "almuerzo" && p.leftovers && prevDinner && p.meals.includes("cena")) {
              meals.push({ ...prevDinner, slot: "almuerzo", lo: true }); continue;
            }
            const pl = pools[this.pool(slot)];
            if (!pl.length) continue;
            const r = pl[Math.floor(rand() * pl.length)];
            meals.push({ slot, r: r.id, f: this.factorFor(r, share[slot], slot), out: false, lo: false });
          }
          const s = this.score(meals, t, stores, used, budgetDay, costW);
          if (s < bestScore) { bestScore = s; bestDay = meals; }
        }
        const chosen = bestDay ?? [];
        for (const m of chosen) if (!m.lo) used.set(m.r, (used.get(m.r) ?? 0) + 1);
        prevDinner = chosen.find((m) => m.slot === "cena") ?? null;
        days.push(chosen);
      }
      const wp = { created: today, days };
      const cost = this.weekCost(wp, stores) * Math.max(p.people, 1);
      if (!best || cost <= p.budget) best = wp;
      if (cost <= p.budget) return wp;
      costW *= 2.5;
    }
    return best;
  }

  weekCost(w, stores) {
    let t = 0;
    for (const d of w.days) for (const m of d) if (!m.out) t += this.mealCost(m, stores);
    return t;
  }

  score(meals, t, stores, used, budgetDay, costW) {
    const n = meals.reduce((a, m) => nAdd(a, this.mealNutr(m)), N0());
    let s = (Math.abs(n.kcal - t.kcal) / t.kcal) * 3;
    s += (Math.max(0, t.protein - n.p) / t.protein) * 3;
    s += (Math.max(0, t.fiber - n.fib) / t.fiber) * 3;
    s += Math.max(0, n.p - t.protein * 1.6) / t.protein;
    const cost = meals.reduce((a, m) => a + this.mealCost(m, stores), 0);
    const bd = Math.max(budgetDay, 1);
    s += (costW * Math.max(0, cost - budgetDay)) / bd + (0.1 * cost) / bd;
    const fresh = meals.filter((m) => !m.lo);
    for (const m of fresh) s += (used.get(m.r) ?? 0) * 0.9;
    if (new Set(fresh.map((m) => m.r)).size < fresh.length) s += 2;
    const loIds = new Set(meals.filter((m) => m.lo).map((m) => m.r));
    if (fresh.some((m) => loIds.has(m.r))) s += 2;
    return s;
  }

  /** Alternativas para reemplazar una comida, ordenadas por cuán bien cierra el día. */
  alternatives(w, di, mi, p) {
    const t = computeTargets(p);
    const stores = activeStores(p);
    const share = this.slotKcal(p, t);
    const day = w.days[di];
    const slot = day[mi].slot, cur = day[mi].r;
    const pl = this.k.recipes.filter((r) => r.kind === this.pool(slot) && this.k.allowed(r, p) && r.id !== cur);
    const used = new Map();
    w.days.forEach((d, i) => d.forEach((m, j) => { if (!(i === di && j === mi) && !m.lo) used.set(m.r, (used.get(m.r) ?? 0) + 1); }));
    const budgetDay = p.budget / 7 / Math.max(p.people, 1);
    return pl.map((r) => {
      const m = { slot, r: r.id, f: this.factorFor(r, share[slot] ?? 500, slot), out: false, lo: false };
      const ms = day.slice(); ms[mi] = m;
      return [m, this.score(ms, t, stores, used, budgetDay, 0.4)];
    }).sort((a, b) => a[1] - b[1]).map((x) => x[0]);
  }
}

// ---------------- Canasta ----------------
export const AISLE_ORDER = ["Frutas y verduras", "Carnes y pescados", "Lácteos y huevos", "Panificados y masas",
  "Legumbres, semillas y frutos secos", "Almacén"];

export function shoppingList(w, k, people) {
  const g = new Map();
  for (const d of w.days) for (const m of d) {
    if (m.out) continue;
    const r = k.byId[m.r];
    if (!r) continue;
    for (const ri of r.ingredients) g.set(ri.id, (g.get(ri.id) ?? 0) + ri.g * m.f * Math.max(people, 1));
  }
  const ai = (a) => { const i = AISLE_ORDER.indexOf(a); return i < 0 ? 99 : i; };
  return [...g.entries()].filter(([id]) => k.ingredients[id]).map(([id, grams]) => {
    const ing = k.ingredients[id];
    return { ing, grams, need: gramsToBase(ing, grams) };
  }).sort((a, b) => ai(a.ing.aisle) - ai(b.ing.aisle) || a.ing.name.localeCompare(b.ing.name, "es"));
}

/** El producto que conviene en ese súper para la cantidad que hace falta (envases enteros). */
export function pick(item, store, db) {
  let b = null;
  for (const o of db.offers(item.ing.id, store)) {
    const cost = checkoutCost(o, item.need);
    if (!b || cost < b.cost) b = { store, offer: o, cost };
  }
  return b;
}

export function perStore(items, stores, db) {
  return stores.map((s) => {
    let tot = 0, food = 0, found = 0, fill = 0;
    const missing = [];
    for (const it of items) {
      const p = pick(it, s, db);
      if (!p) {
        missing.push(it.ing.name);
        let m = null;
        for (const o of stores) if (o !== s) { const q = pick(it, o, db); if (q && (m === null || q.cost < m)) m = q.cost; }
        fill += m ?? 0;
      } else { tot += p.cost; food += p.offer.up * it.need; found++; }
    }
    return { store: s, total: tot, food, found, missing, complete: tot + fill };
  }).sort((a, b) => a.complete - b.complete);
}

export function bestSplit(items, stores, db, maxStores) {
  const combos = [];
  const rec = (start, cur) => {
    if (cur.length) combos.push(cur);
    if (cur.length === maxStores) return;
    for (let i = start; i < stores.length; i++) rec(i + 1, [...cur, stores[i]]);
  };
  rec(0, []);
  let best = null;
  for (const c of combos) {
    const assign = {}; const missing = []; let tot = 0;
    for (const it of items) {
      let p = null;
      for (const s of c) { const q = pick(it, s, db); if (q && (!p || q.cost < p.cost)) p = q; }
      if (!p) missing.push(it.ing.name); else { assign[it.ing.id] = p; tot += p.cost; }
    }
    if (c.length > 1 && c.some((s) => !Object.values(assign).some((a) => a.store === s))) continue;
    const cand = { stores: c, total: tot, missing, assign };
    if (!best || cand.missing.length < best.missing.length || (cand.missing.length === best.missing.length && cand.total < best.total - 1)) best = cand;
  }
  return best;
}

// ---------------- Carrito de Coto ----------------
/**
 * Cantidad a pedir en Coto para una oferta: envases enteros, o kg redondeado al salto/mínimo del producto si es por peso.
 * Devuelve { qty, label } con qty en la unidad que espera Coto (unidades o kg).
 */
export function cotoQty(o, need) {
  if (o.w) {
    const step = o.step || 0.25, min = o.min || step;
    const kg = Math.max(min, Math.ceil(need / step - 1e-6) * step);
    const q = Math.round(kg * 1000) / 1000;
    return { qty: q, label: `${dec(q)} kg` };
  }
  const n = packs(o, need);
  return { qty: n, label: `${n} u` };
}

// ---------------- Formatos ----------------
const plural = (w, n) => (n <= 1 || w === "u" ? w : w.endsWith("n") ? w + "es" : w + "s");
const roundNice = (x) => (x < 20 ? rnd(x) : rnd(x / 5) * 5);

export function fmtAmount(ing, grams) {
  if (ing.unitName && ing.unitG && ing.shop.base === "u") {
    const u = grams / ing.unitG;
    const n = u < 1 ? u.toFixed(1) : String(rnd(u));
    return `${n} ${plural(ing.unitName, u)}`.replace(".", ",");
  }
  if (ing.shop.base === "l") {
    const ml = grams / (ing.dens ?? 1);
    return ml >= 1000 ? `${(ml / 1000).toFixed(2).replace(".", ",")} l` : `${roundNice(ml)} ml`;
  }
  return grams >= 1000 ? `${(grams / 1000).toFixed(2).replace(".", ",")} kg` : `${roundNice(grams)} g`;
}

export const fmtMoney = (x) => "$" + rnd(x).toLocaleString("es-AR");
export const fmtInt = (x) => String(rnd(x));
export const fmtPeople = (x) => (x % 1 === 0 ? `${x} ${x === 1 ? "persona" : "personas"}` : `${dec(x)} porciones`);
export const portionText = (f) => (f === 1 ? "1 porción" : `${dec(f)} porciones`);
export const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ");
