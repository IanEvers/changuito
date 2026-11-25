# Changuito (web)

Plan de comidas semanal (calorías, proteína y fibra) + la compra más barata en 7 supers argentinos + armado del carrito de Coto.
Todo corre en el navegador; el perfil y el plan se guardan solo en el `localStorage` de quien lo usa.

- `core.js`: port del núcleo de la app Android (planner, canasta). `app.js`: interfaz. Sin build.
- `data/prices.json`: precios de Coto, Carrefour, Jumbo, Disco, Vea, Día y ChangoMás. Los supers VTEX no permiten
  consultas desde el navegador (CORS), así que los baja `tools/build_prices.py` (GitHub Action lunes y jueves).
- `coto-bookmarklet.js`: favorito que, estando logueado en coto.com.ar, suma los productos al carrito con
  `cCarritoActor/addOrRemoveItemToOrderV2` (cantidad = total en el carrito, en unidades o kg). No hace checkout.

Probar local: `python3 -m http.server` en esta carpeta.
