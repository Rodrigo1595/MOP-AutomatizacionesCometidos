# Backups: pg_dump + Cloudflare R2

Ítem 6 del checklist de infraestructura. `pg_dump` diario del contenedor `postgres`, comprimido y subido a Cloudflare R2 (S3-compatible) vía `rclone`, retención 30 días.

## 1. Crear el bucket R2 (dashboard de Cloudflare)

`R2 Object Storage > Create bucket`:
- Nombre: `mop-cometidos-backup`
- Location: Automatic

## 2. Crear el API Token de R2

`R2 Object Storage > Manage R2 API Tokens > Create API Token`:
- Permissions: **Object Read & Write**
- Specify bucket: `mop-cometidos-backup` (no dar acceso a todos los buckets de la cuenta)
- TTL: sin expiración (o la que prefieras, pero recordar rotarlo)

Al crear, Cloudflare muestra **una sola vez**:
- `Access Key ID`
- `Secret Access Key`
- El **Account ID** de R2 (aparece en la URL del endpoint S3, formato `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`)

Guardar estos 3 valores. Van en `~/.config/rclone/rclone.conf` del servidor (paso 4), nunca en el repo ni en GitHub Secrets: los backups corren por cron en el servidor, no por GitHub Actions. El token de solo lectura del [paso 10](#10-alerta-si-el-backup-no-llega-a-r2) sí va en GitHub Secrets, y es otro distinto.

## 3. Instalar rclone en el servidor

```bash
ssh ubuntu@<ORACLE_HOST> 'sudo apt-get update && sudo apt-get install -y rclone'
```

## 4. Configurar el remote de rclone (como usuario `deploy`, que es quien corre el cron)

```bash
ssh deploy@<ORACLE_HOST>
mkdir -p ~/.config/rclone
cat > ~/.config/rclone/rclone.conf <<'EOF'
[r2]
type = s3
provider = Cloudflare
access_key_id = <ACCESS_KEY_ID>
secret_access_key = <SECRET_ACCESS_KEY>
endpoint = https://<ACCOUNT_ID>.r2.cloudflarestorage.com
region = auto
no_check_bucket = true
EOF
chmod 600 ~/.config/rclone/rclone.conf
```

`no_check_bucket = true` es necesario: sin esto, `rclone copy`/`rcat` fallan con `AccessDenied` porque intentan verificar la existencia del bucket con una llamada que un token limitado a un bucket (Object Read & Write, no admin) no tiene permiso de hacer; `rclone lsd` (listar) sí funciona sin este flag. Es un problema conocido de rclone con R2 y tokens de un solo bucket.

Verificar:
```bash
rclone lsd r2:mop-cometidos-backup
```
(debe correr sin error, aunque el bucket esté vacío)

Nota: R2 no implementa toda la API de S3. Es normal ver un error `NotImplemented` (501) en el primer intento de una subida: `rclone` lo resuelve solo, reintentando con otro método. Si el segundo intento tiene éxito, no es un problema.

## 5. Configurar retención de 30 días (lifecycle rule en el dashboard, no en el script)

`R2 > mop-cometidos-backup > Settings > Object lifecycle rules > Add rule`:
- Apply to: All objects (o prefijo `backups/`)
- Action: Delete
- After: 30 days

Más simple y confiable que borrar objetos viejos a mano desde el script.

## 6. Copiar el script de backup al servidor

```bash
scp scripts/backup-postgres.sh deploy@<ORACLE_HOST>:~/mop-cometidos/
ssh deploy@<ORACLE_HOST> chmod +x ~/mop-cometidos/backup-postgres.sh
```

El deploy **no** actualiza este script (solo copia `docker-compose.yml`): si cambia en el repo, hay que copiarlo de nuevo. Desde el 2026-10-23 el dump usa `pg_dump --clean --if-exists`; hasta copiar la versión nueva, los backups siguen saliendo sin esa opción.

## 7. Cron diario a las 3 AM (como usuario `deploy`)

```bash
ssh deploy@<ORACLE_HOST>
crontab -e
```

Agregar:
```cron
0 3 * * * /home/deploy/mop-cometidos/backup-postgres.sh >> /home/deploy/mop-cometidos/backup.log 2>&1
```

## 8. Probar el backup manualmente

```bash
ssh deploy@<ORACLE_HOST> ~/mop-cometidos/backup-postgres.sh
rclone ls r2:mop-cometidos-backup
```

Debe aparecer un archivo `cometidos-YYYY-MM-DD_HHMMSS.sql.gz`.

## 9. Probar la restauración (ver [scripts/restore-postgres.sh](../scripts/restore-postgres.sh))

**Hacer esto contra una base de prueba, nunca directo sobre producción sin respaldo previo confirmado.**

```bash
ssh deploy@<ORACLE_HOST>
~/mop-cometidos/restore-postgres.sh cometidos-2026-09-11_030000.sql.gz
```

Confirmar que las tablas y datos esperados aparecen después de restaurar.

Los dumps hechos con `--clean --if-exists` (desde el 2026-10-23, una vez copiado el script nuevo) reemplazan una base con datos. Los anteriores no traen `DROP`: solo restauran sobre una base vacía, y sobre una con datos fallan con `already exists` sin cambiar nada. Para usar uno de esos, primero vaciar la base (`DROP DATABASE` y `CREATE DATABASE`).

## 10. Alerta si el backup no llega a R2

Si `rclone` falla los 3 intentos o el cron no corre, el error solo queda en `~/mop-cometidos/backup.log` y nadie se entera. El workflow [`.github/workflows/backup-check.yml`](../.github/workflows/backup-check.yml) revisa el bucket todos los días a las **06:17 UTC** (3 h después del backup) y **falla** si el backup más nuevo tiene más de **26 h** o pesa menos de **10 KB**. GitHub manda un correo por cada workflow fallido. En un workflow programado, el aviso le llega a quien editó por última vez la línea `cron` del archivo. Gasta ~1 min de Actions al día (~30 min al mes).

No se usa un servicio externo de monitoreo (healthchecks.io y similares) para no agregar terceros que el cliente no haya autorizado.

**Configuración (una vez):**

1. **Token de solo lectura en R2** (no reutilizar el de `rclone`, que escribe). El botón `Manage API tokens` está en la página general de **R2 Object Storage**, no en la del bucket. `Create API token` → permiso **Object Read only**, limitado al bucket `mop-cometidos-backup`. Guardar el *Access Key ID* y el *Secret Access Key* (el secreto se muestra una sola vez).
2. **Secrets en GitHub** (`Settings → Secrets and variables → Actions → New repository secret`):
   - `R2_ACCOUNT_ID`: el ID de la cuenta, el que aparece en el endpoint `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`
   - `R2_LECTURA_ACCESS_KEY_ID`
   - `R2_LECTURA_SECRET_ACCESS_KEY`
3. **Probarlo**: `Actions → Revisar backup en R2 → Run workflow`. Debe terminar en verde y mostrar en el resumen el backup más nuevo, su tamaño y su antigüedad.
4. **Correo**: revisar en `github.com/settings/notifications` → *Actions* que esté activado *Notify me only for failed workflows* por correo.

**Si llega la alerta:** entrar al servidor y revisar `tail -50 ~/mop-cometidos/backup.log`; correr el backup a mano (paso 8) y volver a lanzar el workflow. Si el error es `HTTP 401/403` al listar, venció o se revocó el token de lectura (paso 1).

**Ajustes:** `MAX_HORAS` y `MIN_BYTES` están al inicio del job. Si cambia la hora del cron del backup, mover también la del workflow.
