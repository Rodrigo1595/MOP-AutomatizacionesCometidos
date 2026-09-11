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

Guardar estos 3 valores — van en `n8n-workflows`... no, van en el `.env` del servidor (ver paso 4), nunca en el repo ni en GitHub Secrets (los backups corren por cron en el servidor, no por GitHub Actions).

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

`no_check_bucket = true` es necesario: sin esto, `rclone copy`/`rcat` fallan con `AccessDenied` porque intentan verificar la existencia del bucket con una llamada que un token scoped-a-bucket (Object Read & Write, no admin) no tiene permiso de hacer — aunque `rclone lsd` (listar) sí funcione sin este flag. Es un problema conocido de rclone + R2 con tokens de bucket específico.

Verificar:
```bash
rclone lsd r2:mop-cometidos-backup
```
(debe correr sin error, aunque el bucket esté vacío)

Nota: R2 no implementa el 100% de la API de S3 — es normal ver un error `NotImplemented` (501) en el primer intento de una subida, que `rclone` resuelve solo reintentando con otro método. No indica un problema real si el segundo intento tiene éxito.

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
