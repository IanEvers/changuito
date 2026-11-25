# Prototipo del matcher (se porta 1:1 a Kotlin). Lee la caché cruda y elige candidatos por súper.
import json, re, sys, unicodedata, statistics, os

def norm(s):
    s = unicodedata.normalize("NFD", s.lower())
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return re.sub(r"\s+", " ", s)

NUM = r"(\d+(?:[.,]\d+)?)"
def num(x): return float(x.replace(",", "."))

def parse_size(name, base):
    """Cantidad en unidades base (kg, l, u) leída del nombre, o None."""
    n = norm(name)
    mult = 1.0
    m = re.search(r"\b(\d+)\s*x\s*" + NUM + r"\s*(g|gr|grs|ml|cc)\b", n)  # "3 x 170 g"
    if m: mult = float(m.group(1))
    if base == "kg":
        m = re.search(NUM + r"\s*(kg|kgm|kgs|kilo|kilos|k)\b", n)
        if m: return num(m.group(1)) * mult
        m = re.search(NUM + r"\s*(g|gr|grs|grm|gramos|gs)\b", n)
        if m: return num(m.group(1)) / 1000 * mult
        m = re.search(NUM + r"\s*(ml|cc|cm3)\b", n)  # yogur/tomate en ml ~ g
        if m: return num(m.group(1)) / 1000 * mult
        m = re.search(NUM + r"\s*(l|lt|lts|litro|litros)\b", n)
        if m: return num(m.group(1)) * mult
        if re.search(r"\bx\s*kg\b|por kg|\bxkg\b|\bkg\b", n): return 1.0
        return None
    if base == "l":
        m = re.search(NUM + r"\s*(l|lt|lts|ltr|litro|litros)\b", n)
        if m: return num(m.group(1)) * mult
        m = re.search(NUM + r"\s*(ml|cc|cm3)\b", n)
        if m: return num(m.group(1)) / 1000 * mult
        return None
    if base == "u":
        if "media docena" in n: return 6
        if "docena" in n: return 12 * (num(re.search(NUM + r"\s*docena", n).group(1)) if re.search(NUM + r"\s*docena", n) else 1)
        if "maple" in n and not re.search(r"\d", n): return 30
        m = re.search(r"\bx\s*(\d+)\s*(?:u|un|unid|unidades|uni)?\b(?!\s*(?:g|gr|grs|kg|ml|cc|l)\b)", n)
        if m: return float(m.group(1))
        m = re.search(r"(\d+)\s*(?:u|un|unid|unidades|uni)\b", n)
        if m: return float(m.group(1))
        return None
    return None

GLOBAL_NOT = ["alfajor", "galletit", "jabon", "shampoo", "acondicionador", "detergente", "desodorante", "perfume",
              "alimento para", "perro", "gato", "helado", "vino", "cerveza", "gaseosa", "agua saborizada", "aderezo",
              "sabor", "empanada", "pizza", "tarta", "raviol", "sorrentino", "canelon", "agnolott", "panzott", "capelett",
              "pochoclo", "golosina", "caramelo", "bombon", "chocolate", "nugget", "rebozad", "hamburgues", "medallon",
              "milanesa", "bocad", "snack", "salsa", "sopa", "bebida", "jugo", "licuado", "papilla", "infantil",
              "x 6", "pack x", "6 x", "12 x", "kit", "combo"]

def word_pos(words, kw):
    """Índice de palabra donde arranca kw (frase), por prefijo de palabra; -1 si no está."""
    k = norm(kw).split()
    for i in range(len(words) - len(k) + 1):
        if all(words[i + j].startswith(k[j]) for j in range(len(k))): return i
    return -1

def qualifies(name, shop):
    n = norm(name)
    words = re.findall(r"[a-z0-9ñ]+", n.replace("ñ", "n"))
    keys = shop["must"] + shop["anyOf"]
    allowed = " ".join(norm(k) for k in keys)
    for w in shop["must"]:
        if word_pos(words, w) < 0: return False
    if shop["anyOf"] and not any(word_pos(words, w) >= 0 for w in shop["anyOf"]): return False
    if any(norm(w) in n for w in shop["not"]): return False
    if any(g in n and g not in allowed for g in GLOBAL_NOT): return False
    lead = shop.get("lead", 2)
    first = shop["must"][:1] or shop["anyOf"]
    if first and min([p for p in (word_pos(words, w) for w in first) if p >= 0] or [99]) > lead: return False
    return True

def offers_vtex(data, shop, ing):
    out = []
    if isinstance(data, dict): data = data.get("products", [])
    for p in data:
        name = p.get("productName", "")
        if not qualifies(name, shop): continue
        for it in p.get("items", [])[:1]:
            try: o = it["sellers"][0]["commertialOffer"]
            except Exception: continue
            price = o.get("Price") or 0
            if price <= 0 or not o.get("IsAvailable", o.get("AvailableQuantity", 0) > 0): continue
            mu = (it.get("measurementUnit") or "").lower()
            weighed = False
            if mu == "kg" and shop["base"] == "kg":
                size, unit_price, pack_price, weighed = 1.0, price, price, True
            else:
                size = parse_size(name, shop["base"])
                if not size and shop["base"] == "u" and ing.get("unitG") and ing["id"] in ("atun", "choclo_lata", "arvejas"):
                    size = None
                if not size: continue
                unit_price, pack_price = price / size, price
            out.append({"name": name, "size": size, "packPrice": pack_price, "unitPrice": unit_price, "weighed": weighed,
                        "ean": it.get("ean"), "img": (it.get("images") or [{}])[0].get("imageUrl"),
                        "url": ("/" + p["linkText"] + "/p") if p.get("linkText") else None})
    return out

COTO_FMT = {"kilo": "kg", "kilogramo": "kg", "kilo escurrido": "kg", "litro": "l", "unidad": "u", "gramos": "kg100"}
def coto_records(d):
    for c in d.get("contents", [{}])[0].get("Main", []):
        for cc in c.get("contents", []) or []:
            if "records" in cc: return cc["records"]
    return []

def offers_coto(d, shop, ing):
    out = []
    for r in coto_records(d):
        a = r["records"][0]["attributes"]
        name = a.get("product.displayName", [""])[0].strip()
        if not qualifies(name, shop): continue
        try:
            price = float(a["sku.activePrice"][0]); ref = float(a["sku.referencePrice"][0])
        except Exception: continue
        fmt = norm(a.get("product.cFormato", [""])[0]).strip()
        kind = COTO_FMT.get(fmt)
        if price <= 0 or ref <= 0 or not kind: continue
        if kind == "kg100": kind, ref = "kg", ref * 10  # precio cada 100 g -> por kg
        b = shop["base"]
        if kind != b and not (b == "kg" and kind == "l") and not (b == "l" and kind == "kg"): continue
        pesable = a.get("product.unidades.esPesable", ["0"])[0] == "1"
        size = 1.0 if pesable else price / ref
        promo = None
        try:
            ds = json.loads(a.get("product.dtoDescuentos", ["[]"])[0])
            if ds: promo = ds[0].get("textoDescuento") or ds[0].get("tipoOferta")
        except Exception: pass
        img = a.get("product.mediumImage.url", [None])[0]
        rs = (r.get("detailsAction") or {}).get("recordState") or ""
        url = ("/productos" + rs.split("?")[0]) if rs else None
        out.append({"name": name, "size": round(size, 3), "packPrice": price, "unitPrice": ref, "weighed": pesable,
                    "ean": a.get("product.eanPrincipal", [None])[0], "img": img, "promo": promo, "url": url,
                    # para armar el carrito de Coto (ids ATG y mínimo/salto de cantidad en milésimas)
                    "sku": a.get("sku.repositoryId", [None])[0], "prod": a.get("product.repositoryId", [None])[0],
                    "min": a.get("product.cantidadMinima", [None])[0], "step": a.get("product.saltoCantidad", [None])[0]})
    return out

def clean(all_offers):
    """Descarta precios unitarios absurdamente bajos respecto de la mediana entre supers."""
    bests = [min(o["unitPrice"] for o in v) for v in all_offers.values() if v]
    if len(bests) < 3: return all_offers
    med = statistics.median(bests)
    return {s: [o for o in v if o["unitPrice"] >= med * 0.3 and o["unitPrice"] <= med * 4] for s, v in all_offers.items()}

def match_all(ings, rawdir):
    res = {}
    for ing in ings:
        per = {}
        for s in ["coto", "carrefour", "jumbo", "disco", "vea", "dia", "changomas"]:
            offs, seen = [], set()
            for qi in range(len(ing["shop"]["q"])):
                p = os.path.join(rawdir, f"{s}__{ing['id']}__{qi}.json")
                if not os.path.exists(p): continue
                try: d = json.load(open(p))
                except Exception: continue
                for o in (offers_coto(d, ing["shop"], ing) if s == "coto" else offers_vtex(d, ing["shop"], ing)):
                    if o["name"] not in seen: seen.add(o["name"]); offs.append(o)
            offs.sort(key=lambda o: o["unitPrice"])
            per[s] = offs[:6]
        res[ing["id"]] = clean(per)
    return res

if __name__ == "__main__":
    ings = json.load(open(sys.argv[1]))
    res = match_all(ings, sys.argv[2])
    if len(sys.argv) > 3: json.dump(res, open(sys.argv[3], "w"), ensure_ascii=False)
    for ing in ings:
        r = res[ing["id"]]
        print(f"## {ing['id']}  (por {ing['shop']['base']})")
        for s, v in r.items():
            if v: print(f"   {s:10s} {v[0]['unitPrice']:>9.0f}  {v[0]['name'][:60]}  [{v[0]['size']}]")
            else: print(f"   {s:10s}   ---")
