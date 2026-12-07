# Carta de restaurante + pedidos + Yappy

| Ruta | Para quién | Qué hace |
|---|---|---|
| `/` | Clientes | Bienvenida (número de mesa y nombre) → carta en ruleta → pedido → cuenta y pago |
| `/cocina` | Cocina | Pedidos en vivo (nuevo → preparando → listo), anular platos/pedidos, marcar platos agotados. No marca entregado: eso lo hace el mesero |
| `/mesero` | Mesero | Llamados (con "Tomar pedido" y mesa/nombre automáticos), avisos de platos no disponibles, entregar, tomar pedido manual |
| `/caja` | Administrador | Cobros (Yappy/caja), historial, platos, **reglas de ingredientes** |

## Flujo del cliente
1. Ve el logo animado, escribe su **mesa y nombre**.
2. Navega la carta. Con **Espacio** (o "Girar plato") el plato gira y muestra sus ingredientes; al tocarlo girado se abre el detalle.
3. En el detalle puede marcar "Sin …" en los ingredientes que caja permitió quitar (con su costo).
4. El menú **Pedido** solo muestra lista y total; ahí envía a cocina.
5. En **Cuenta** ve el estado de sus pedidos y paga (Yappy o en caja) cuando quiera.
6. La **campanita** avisa al mesero con un toque (sin opciones): suena una alerta en `/mesero` y el cliente ve "Mesero avisado".

## Ingredientes (caja)
En `/caja` → **Ingredientes**: por cada ingrediente decides si se puede quitar y cuánto cuesta quitarlo.
Por defecto todos se pueden quitar sin costo.

## PINs
- `STAFF_PIN` (por defecto `1234`): cocina y mesero.
- `ADMIN_PIN` (por defecto `4321`): caja, confirmar pagos e ingredientes. También sirve en cocina y mesero.
**Cámbialos antes de publicar.**

## Probar en local
```bash
npm install
npm run dev      # http://localhost:3000
```

## Tus imágenes
Guarda cada foto como `public/img/platos/<id>.jpg` (los ids están en `lib/menu.js`, p. ej. `ropa-vieja.jpg`).
Puede ser de cualquier proporción: en la ruleta se recorta a un círculo y en el detalle a un cuadrado (siempre llenando el marco,
sin espacios en blanco). Recomendado: horizontal o cuadrada, de 1000 a 1600 px de lado largo, con el plato bien centrado.
Si falta una foto, se muestra un color con el nombre del plato.

## Cómo se ve la carta
Es una **ruleta de platos redondos** (sin bordes ni deformaciones). Al hacer scroll, arrastrar, usar las flechas del teclado o los
botones ‹ ›, la ruleta gira: el plato anterior retrocede y gira, y el siguiente hace zoom hasta quedar al frente. Debajo se ven su
nombre, ingredientes, precio y los botones **Agregar al pedido** y **Ver detalles** (también se abre tocando el plato del centro).
Tocar un plato vecino lo trae al centro. Arriba están las pestañas de menú (Platos fuertes, Livianos, Postres, Bebidas…).
Los platos agotados se ven en gris. Respeta "reducir movimiento" del sistema.

## Editar la carta
Todo está en `lib/menu.js`: nombre, precio, descripción, categoría e ingredientes.

## GitHub + Vercel
```bash
git init && git add . && git commit -m "Carta inicial"
git branch -M main
git remote add origin https://github.com/TU_USUARIO/carta-restaurante.git
git push -u origin main
```
En Vercel: *Add New → Project* → importa el repo → agrega las variables de `.env.example` → Deploy.

## Base de datos (obligatoria en Vercel)
Vercel no guarda datos en memoria entre peticiones. Crea un proyecto en Supabase, ejecuta `supabase.sql` y agrega
`SUPABASE_URL` y `SUPABASE_KEY` (clave **service_role**, solo servidor). Al iniciar verás "datos: supabase".
Si actualizas desde la versión anterior, vuelve a ejecutar `supabase.sql` (agrega las tablas `calls` y `settings`).

## Yappy
El cobro es asistido: el cliente ve número y monto, paga en su app y escribe el número de confirmación; caja lo verifica.
Para cobro automático hay que solicitar el Botón de Pago Yappy a Banco General e integrarlo en `server.js`.

## Menús de la carta (platos fuertes, livianos, bebidas…)
En `lib/menu.js`, la lista `menus` define las pestañas que ve el cliente y sus títulos (cámbialos a tu gusto).
Cada plato indica a cuál pertenece con `menu: 'id'`. Para agregar otro menú, añade un elemento a `menus` y asígnalo a sus platos.

## Cuando cocina anula un plato
Cocina solo indica el motivo. La web hace el resto:
1. Busca platos **disponibles parecidos** (ingredientes en común, misma categoría y mismo menú). Ej.: sin sancocho → arroz con pollo, tamal…
2. Muestra un **aviso en pantalla al mesero** con las alternativas (suena la alerta) y puede tomar el pedido de esa mesa con un toque.
3. Muestra al **cliente** una ventana con las alternativas y un botón "Agregar".
El mesero no ve el plato tachado en "Por entregar"; solo caja ve los anulados para devolver dinero si ya estaba pagado.
Para que las sugerencias sean buenas, mantén bien escritos los `ingredientes` y la `categoria` de cada plato.

## Ventanas y avisos
Todas las ventanas (confirmar, motivo, errores, avisos) son propias (`public/js/ui.js` y `public/css/ui.css`); ya no se usan los
`alert`, `confirm` y `prompt` del navegador.

## Logo del arranque
La pantalla de inicio **traza la silueta del logo** línea por línea (cada contorno se dibuja con su propio retraso, ~2,6 s), y luego
se rellena con los colores reales con un brillo neón. Usa `public/img/logo-la10.png` (logo con fondo transparente) y
`public/js/logo-trace.js` (el trazo vectorizado, generado a partir del PNG). Para cambiar de logo hay que reemplazar el PNG
y regenerar el trazo; con un logo en SVG el trazo sale perfecto. El nombre de la cabecera y la bienvenida se cambia con
`RESTAURANT_NAME` (por defecto `LA10`). Mientras suena el arranque no se muestra nada de la carta; las fotos se precargan en ese tiempo.
