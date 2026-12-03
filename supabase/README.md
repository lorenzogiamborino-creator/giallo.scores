# Supabase — Giallo Scores

`migrations/` contiene el esquema versionado para perfiles, favoritos privados y la base segura del chat. Las tablas aplican Row Level Security; la app pública usa solo la clave publishable. No guardar claves secretas en el cliente.

El chat no está habilitado en la interfaz: requiere endpoints confiables de escritura, moderación, revisión de RLS y pruebas antes de abrir salas.
