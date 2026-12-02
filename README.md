# Giallo Scores

Resultados de fútbol, competiciones, tablas y diez minijuegos. Interfaz adaptable a iPhone, iPad y escritorio; admite instalación como app web en Safari.

## Despliegue

- Importar este repositorio en Vercel con la raíz `./`.
- No hace falta comando de compilación: la web es estática y `/api/football` corre en el servidor.
- Configurar la credencial de datos únicamente como variable secreta del servidor llamada `SPORTAPI_KEY`, en Production, Preview y Development.
- No guardar credenciales en archivos públicos, el navegador, una URL ni un commit.
- Publicar un despliegue nuevo después de cambiar archivos o variables.

## Seguridad

La aplicación solo admite solicitudes POST a herramientas de lectura permitidas, valida los argumentos y aplica un límite básico de solicitudes. La clave vive únicamente en el entorno del servidor y nunca se entrega al navegador. Configurar también límites de tráfico del proyecto en la plataforma de despliegue.

## Apple

En iPhone o iPad, abrir el sitio en Safari y usar **Compartir → Añadir a pantalla de inicio**. El manifiesto, el icono y el modo independiente de la app están incluidos.
