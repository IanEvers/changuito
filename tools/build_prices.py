# Baja precios frescos de los 7 supers y genera web/data/prices.json (mismo formato que prices_seed.json
# de la app Android, más los ids de Coto para armar el carrito).
#   python3 web/tools/build_prices.py [dir_cache]
import json, os, sys, tempfile, datetime, shutil
sys.path.insert(0, os.path.dirname(__file__))
import fetch, match

# El sitio (web/) es su propio repo: ingredientes y recetas viven en web/data. Si corre dentro del proyecto
# Android completo, primero se copian desde app/src/main/assets (la fuente de verdad que genera catalog.py).
SITE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(SITE, "data")
ASSETS = os.path.join(os.path.dirname(SITE), "app/src/main/assets")
if not os.path.isdir(ASSETS): ASSETS = OUT

def slim(o):
    r = {"n": o["name"], "s": round(o["size"], 3), "pp": o["packPrice"], "up": round(o["unitPrice"], 2)}
    if o.get("weighed"): r["w"] = True
    for k_src, k in (("promo", "promo"), ("ean", "ean"), ("url", "u"), ("sku", "sku"), ("prod", "prod")):
        if o.get(k_src): r[k] = o[k_src]
    for k in ("min", "step"):
        try:
            if o.get(k) and float(o[k]) > 0: r[k] = float(o[k]) / 1000  # milésimas -> unidades de venta (u o kg)
        except ValueError: pass
    return r

def main():
    ings = json.load(open(os.path.join(ASSETS, "ingredients.json")))
    raw = sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp(prefix="changuito_raw_")
    os.makedirs(raw, exist_ok=True)
    import concurrent.futures as cf
    with cf.ThreadPoolExecutor(7) as ex:
        for s in ex.map(lambda s: fetch.run_store(s, ings, raw), fetch.STORES): print("listo", s, flush=True)
    res = match.match_all(ings, raw)
    items = {iid: {s: [slim(o) for o in v[:4]] for s, v in per.items() if v} for iid, per in res.items()}
    stats = {s: sum(1 for per in items.values() if per.get(s)) for s in fetch.STORES}
    print("ingredientes con precio por súper:", stats)
    old = os.path.join(OUT, "prices.json")
    # Si un súper no respondió nada (bloqueo, caída), conservar sus precios anteriores en vez de dejarlo vacío.
    if os.path.exists(old):
        prev = json.load(open(old)).get("items", {})
        for s, n in stats.items():
            if n < 5:
                print("¡", s, "casi sin datos; conservo los precios anteriores!")
                for iid, per in prev.items():
                    if s in per: items.setdefault(iid, {})[s] = per[s]
    os.makedirs(OUT, exist_ok=True)
    now = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=-3)))
    json.dump({"date": now.strftime("%Y-%m-%d %H:%M"), "stats": stats, "items": items},
              open(old, "w"), ensure_ascii=False, separators=(",", ":"))
    if ASSETS != OUT:
        for f in ("ingredients.json", "recipes.json"): shutil.copy(os.path.join(ASSETS, f), os.path.join(OUT, f))
    print("escrito", old)

if __name__ == "__main__": main()
