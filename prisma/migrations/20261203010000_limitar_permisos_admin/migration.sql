-- La configuración de la clínica queda reservada al jefe del departamento.
-- El jefe puede volver a habilitar el permiso a una cuenta concreta.
UPDATE "users"
SET "permissions" = array_remove("permissions", 'settings.manage')
WHERE "role" = 'admin'
  AND 'settings.manage' = ANY("permissions");
