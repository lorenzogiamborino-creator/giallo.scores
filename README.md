# Giallo Scores · Giallo Indumentaria

Aplicación web de resultados reales de fútbol con interfaz Liquid Glass en modo oscuro, tabla y goleadores, detalle de partidos y el minijuego «Reto copero» (tanda de cinco penales). Creada por Lorenzo Giamborino.

Los marcadores y eventos se consultan a SportAPI; no se inventan resultados de demostración.

## Publicar en Vercel

1. Subí el contenido de esta carpeta a un repositorio privado de GitHub y conectalo desde Vercel. Si importás el ZIP, descomprimilo y subí el contenido de `giallo-scores` como raíz del repositorio.
2. En Vercel, elegí **Root Directory: `./`**. No requiere comando de build; serví `index.html` como sitio estático y la función `api/football.js` como función serverless.
3. En **Settings → Environment Variables**, creá `SPORTAPI_KEY` con una clave nueva de SportAPI y marcá Production, Preview y Development según lo necesites.
4. Guardá y hacé un deploy nuevo. Probá la app en el dominio asignado. El backend consulta SportAPI por MCP; para comprobarlo se puede hacer una solicitud POST a `/api/football` con `{"tool":"get_live_matches","args":{}}`.

**No pongas la clave en `app-config.js`, en el navegador, en la URL ni en Git.** El servidor solo lee `process.env.SPORTAPI_KEY` y no devuelve la clave.

### Clave de SportAPI

Cualquier clave compartida en un chat debe considerarse expuesta: revocala en [SportAPI](https://sportapi.ai/dashboard) y generá otra antes de desplegar. Cargá la nueva directamente en las variables de entorno de Vercel; no la vuelvas a pegar en el chat.

## Enlace de Instagram

Editá `app-config.js` y completá `instagramUrl` con la URL pública exacta de tu perfil, por ejemplo `https://www.instagram.com/tu_usuario/`. No inventamos el usuario; si queda vacío, el botón explica que falta configurarlo.

## Funciones

- Marcadores en vivo y partidos de la fecha seleccionada; actualización automática cada minuto.
- Filtro de competición y búsqueda de tablas por liga.
- Tabla de posiciones y goleadores cuando SportAPI tiene esa cobertura.
- Ficha de partido y eventos; disponibilidad según la competición.
- Minijuego recreativo de cinco penales, sin apuestas ni dinero.
- Diseño responsive para móvil y escritorio.

## Seguridad y límites

- El endpoint acepta solo POST y una lista explícita de herramientas de lectura de SportAPI.
- Valida argumentos y tamaño de solicitud, usa timeout, verifica el origen y aplica límite básico por IP en memoria por instancia.
- El rate limiter por instancia no sustituye un rate limiter compartido en despliegues con varias instancias. Configurá también Firewall o límites de uso en Vercel.
- No se consultan ni muestran campos que el proveedor no haya entregado. La cobertura y las cuotas dependen de SportAPI.
- No hay resultados de demostración ni credenciales de muestra.
