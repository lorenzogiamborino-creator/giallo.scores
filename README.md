# Giallo Scores

Sitio de estadísticas de fútbol con interfaz Liquid Glass y minijuegos opcionales. Los resultados y eventos de la interfaz proceden de SportAPI; no se generan marcadores de demostración.

## Despliegue en Vercel

1. Importa este repositorio en Vercel. Root Directory: `./`.
2. En **Settings → Environment Variables**, agrega `SPORTAPI_KEY` con una clave vigente de SportAPI. Marca Production, Preview y Development según corresponda.
3. Haz un nuevo deploy después de guardar la variable.
4. Comprueba `/api/football?tool=get_live_matches&args=%7B%7D` en el dominio Vercel. Nunca publiques la clave en URL, HTML, JavaScript o commits.

La clave que se compartió anteriormente en el chat debe revocarse y reemplazarse. El endpoint de Vercel la conserva en el servidor y no devuelve la clave al navegador.

## Datos consultados

La interfaz consulta `get_live_matches` y `get_matches` para la fecha seleccionada. Desde una tarjeta se puede solicitar `get_match`; las acciones de estadísticas permiten consultar `get_standings`, `get_top_players` y `find_leagues`. El endpoint serverless permite además las herramientas de equipos, jugadores y enfrentamientos listadas en `api/football.js`.

El servidor MCP oficial documenta actualizaciones de marcador en intervalos aproximados de un minuto durante los partidos. La cobertura de alineaciones, estadísticas por jugador/equipo y competiciones depende de SportAPI y del plan. No se muestran datos de posesión, xG, cuotas ni campos que el proveedor no suministre.

## Seguridad

- La credencial se lee únicamente de `process.env.SPORTAPI_KEY` en la función Vercel.
- Solo se permiten nombres de herramientas MCP incluidos en una lista explícita; no acepta URLs arbitrarias.
- Se validan método HTTP, estructura/tamaño de argumentos, tiempo de espera del proveedor y una limitación básica por IP en cada instancia de función.
- Configura límites/Firewall en Vercel: la limitación en memoria es una protección básica y no sustituye un rate limiter compartido para despliegues con varias instancias.
- Evita poner datos sensibles en query strings; los parámetros admitidos aquí son públicos de consulta y se validan en el servidor.

SportAPI MCP: `https://sportapi.ai/mcp` · REST/OpenAPI: `https://sportapi.ai/docs` · Documentación MCP: `https://sportapi.ai/mcp-server`.
