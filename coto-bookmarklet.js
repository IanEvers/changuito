// Favorito "Changuito → Coto". Se ejecuta estando en www.coto.com.ar con la sesión iniciada:
// pide el carrito copiado desde Changuito y lo carga con las mismas llamadas que usa la web de Coto.
// Nunca toca el checkout: solo suma productos al carrito. Sin comentarios // dentro de líneas de código:
// app.js lo empaqueta como URL javascript: y quita estas líneas de comentario.
(async () => {
  if (!/(^|\.)coto\.com\.ar$/.test(location.hostname)) {
    alert("Primero abrí www.coto.com.ar, iniciá sesión y tocá este favorito de nuevo.");
    return;
  }
  const raw = prompt("Pegá el carrito que copiaste en Changuito:");
  if (!raw) return;
  let items;
  try {
    items = JSON.parse(raw.trim().replace(/^CHANGUITO:/, "")).items;
    if (!Array.isArray(items) || !items.length) throw 0;
  } catch (e) {
    alert("Eso no parece un carrito de Changuito. Volvé a tocar \"Copiar carrito\" y pegalo acá.");
    return;
  }
  const box = document.createElement("div");
  box.style.cssText = "position:fixed;z-index:2147483647;top:16px;right:16px;width:min(440px,calc(100vw - 32px));max-height:85vh;overflow:auto;background:#fff;color:#222;font:14px/1.4 system-ui,sans-serif;border-radius:12px;box-shadow:0 8px 32px rgba(0,0,0,.35);padding:16px";
  document.body.appendChild(box);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const rows = [];
  const draw = (title, foot) => {
    box.innerHTML = "<div style='font-weight:700;font-size:16px;margin-bottom:8px'>🛒 " + esc(title) + "</div>" +
      rows.map((r) => "<div style='padding:4px 0;border-top:1px solid #eee'>" + r + "</div>").join("") + (foot || "");
  };
  const B = "/rest/model/atg/actors/";
  let conf = null;
  const getConf = async (fresh) => {
    if (!fresh) {
      try {
        const v = localStorage.getItem("_dynSessConf") || sessionStorage.getItem("_dynSessConf");
        const m = v && v.match(/-?\d{5,}/);
        if (m) return m[0];
      } catch (e) {}
    }
    const t = await (await fetch("/rest/model/atg/rest/SessionConfirmationActor/getSessionConfirmationNumber", { credentials: "include" })).text();
    return t.match(/-?\d{5,}/)[0];
  };
  const call = async (path, body) => {
    for (let i = 0; i < 2; i++) {
      if (!conf) conf = await getConf(i > 0);
      const u = B + path + (path.includes("?") ? "&" : "?") + "pushSite=CotoDigital&_dynSessConf=" + conf;
      const r = await fetch(u, body
        ? { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
        : { credentials: "include", headers: { "Content-Type": "application/json" } });
      if (r.status === 409) { conf = null; continue; }
      return r.json();
    }
    throw new Error("Coto rechazó la sesión");
  };
  const readCart = async () => {
    const c = await call("cCarritoActor/getCarrito?grp=0&_t=" + Date.now());
    if (c && c.codigoError === "2") return { login: true };
    const q = {};
    const pi = (c && c.output && c.output.productoItems) || {};
    for (const k of Object.keys(pi)) {
      const ci = pi[k] && pi[k].commerceItem;
      const sku = ci && ci.auxiliaryData && ci.auxiliaryData.catalogRef && ci.auxiliaryData.catalogRef.repositoryId;
      if (sku) q[sku] = ci.quantity / 1000;
    }
    return { q, pickup: pi.sucursalPickup || null };
  };
  const r3 = (x) => Math.round(x * 1000) / 1000;
  try {
    draw("Changuito → Coto", "<div>Leyendo tu carrito…</div>");
    const cart = await readCart();
    if (cart.login) { draw("Iniciá sesión en Coto", "<div>Entrá a tu cuenta de Coto Digital y volvé a tocar el favorito.</div>"); return; }
    const want = {};
    let ok = 0, bad = 0;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      draw("Cargando " + (i + 1) + " de " + items.length + "…");
      const target = r3((cart.q[it.sku] || 0) + it.q);
      const res = await call("cCarritoActor/addOrRemoveItemToOrderV2", { skuId: it.sku, quantity: target, prodId: it.prod, sucPickUp: cart.pickup, cambiaSuc: "true" });
      const code = res && String(res.codigoError);
      if (code === "0") { ok++; want[it.sku] = target; cart.q[it.sku] = target; rows.push("✅ " + esc(it.n) + " <b>+" + esc(it.lbl) + "</b>"); }
      else if (code === "2") { draw("Iniciá sesión en Coto", "<div>Coto cerró la sesión. Entrá a tu cuenta y volvé a tocar el favorito (lo ya cargado queda).</div>"); return; }
      else if (code === "5") { draw("Falta elegir la entrega", "<div>En Coto elegí primero un domicilio de entrega o una sucursal para retirar, y volvé a tocar el favorito.</div>"); return; }
      else { bad++; rows.push("❌ " + esc(it.n) + ": " + esc((res && res.mensajeError) || "error " + code)); }
      await new Promise((r) => setTimeout(r, 350));
    }
    const after = await readCart();
    const off = Object.keys(want).filter((s) => after.q && Math.abs((after.q[s] || 0) - want[s]) > 0.001);
    let foot = "<div style='margin-top:10px'>" + ok + " cargados" + (bad ? ", " + bad + " con error" : "") + ".</div>";
    if (off.length) foot += "<div style='margin-top:6px;color:#b00'>Ojo: " + off.length + " productos quedaron con otra cantidad que la pedida (puede ser el mínimo o el salto de Coto). Revisalos en el carrito.</div>";
    foot += "<div style='margin-top:12px;display:flex;gap:8px'><a href='/carrito' style='background:#E20025;color:#fff;padding:8px 14px;border-radius:8px;text-decoration:none'>Ir al carrito</a>" +
      "<button id='chg-close' style='padding:8px 14px;border-radius:8px;border:1px solid #ccc;background:#fff;cursor:pointer'>Cerrar</button></div>";
    draw("Listo", foot);
    box.querySelector("#chg-close").onclick = () => box.remove();
  } catch (e) {
    draw("Algo falló", "<div>" + esc(e && e.message ? e.message : e) + "</div><div style='margin-top:6px'>Recargá la página de Coto y probá de nuevo; lo ya cargado queda en el carrito.</div>");
  }
})();
