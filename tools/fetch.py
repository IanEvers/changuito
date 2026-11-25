# Baja búsquedas crudas de los 7 supers a un directorio de caché (una por ingrediente y súper).
import json, os, sys, time, urllib.request, urllib.parse, concurrent.futures as cf

STORES = {
    "carrefour": "https://www.carrefour.com.ar",
    "jumbo": "https://www.jumbo.com.ar",
    "disco": "https://www.disco.com.ar",
    "vea": "https://www.vea.com.ar",
    "dia": "https://diaonline.supermercadosdia.com.ar",
    "changomas": "https://www.masonline.com.ar",
    "coto": "https://www.coto.com.ar",
}
UA = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/124 Mobile Safari/537.36"

def url(store, q):
    if store == "coto":
        return ("https://www.coto.com.ar/sitios/cdigi/categoria?_dyncharset=utf-8&Nrpp=24&format=json&Ntt="
                + urllib.parse.quote(q))
    return (STORES[store] + "/api/io/_v/api/intelligent-search/product_search/?count=24&page=1&locale=es-AR"
            "&hideUnavailableItems=true&query=" + urllib.parse.quote(q))

def get(u):
    req = urllib.request.Request(u, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read()

def run_store(store, items, outdir):
    for it in items:
      for qi, q in enumerate(it["shop"]["q"]):
        p = os.path.join(outdir, f"{store}__{it['id']}__{qi}.json")
        if os.path.exists(p): continue
        for attempt in range(3):
            try:
                open(p, "wb").write(get(url(store, q))); break
            except Exception as e:
                print(store, it["id"], "error", e); time.sleep(2)
        time.sleep(0.4)
    return store

if __name__ == "__main__":
    items = json.load(open(sys.argv[1])); outdir = sys.argv[2]
    only = sys.argv[3:]  # opcional: ids a re-bajar
    if only: items = [i for i in items if i["id"] in only]
    os.makedirs(outdir, exist_ok=True)
    with cf.ThreadPoolExecutor(7) as ex:
        for s in ex.map(lambda s: run_store(s, items, outdir), STORES): print("listo", s)
