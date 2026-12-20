# Deploy, Releases e Redeploy por Tag — Kalendar

Documentação de entrega contínua do **Kindle Kalendar** (`Kalendar`).

## Repositório GitHub
- **Remote (`origin`):** `https://github.com/kindle-keyboard-k3g/kalendar.git`
- **Branch padrão:** `main`
- **Descrição:** *Kindle Kalendar (Kalendar) — Smart e-ink family dashboard for Kindle 4 (B023) & K3 with C++ native client, Kindlet wrapper, Dokploy backend, PWA, and Google Calendar/Photos/Tasks integration.*

## Produção (Dokploy no TrueNAS)
- **URL pública:** `https://k4.konexaplatform.xyz`
- **Stack Dokploy:** `truenas/stacks/k4/` (`compose 4T7idZUDgFiu9ujZBrex3`)
- **Health check:** `GET https://k4.konexaplatform.xyz/health` → `200 OK` `{"status":"ok"}`

## Redeploy por Tag (`vX.Y.Z`)

1. **Gerar e publicar a tag no GitHub:**
   ```sh
   git tag -a v1.0.0 -m "Kalendar v1.0.0"
   git push origin main --tags
   ```
2. **Buildar e publicar a imagem do servidor (TrueNAS):**
   ```powershell
   tar -C server --exclude=node_modules --exclude=test.sqlite --exclude=.git -cf - . | ssh nas-cf "docker build -t k4-server:v1.0.0 -t k4-server:prod -"
   ```
3. **Atualizar o stack no Dokploy (a partir do repo `truenas`):**
   ```powershell
   # Opcional: fixar K4_TAG=v1.0.0 em stacks/k4/.env
   python -m scripts.stacks deploy k4
   python -m scripts.stacks status k4
   curl.exe -sS https://k4.konexaplatform.xyz/health
   ```

## Publicar Release do Cliente Kindle (GitHub Releases)

Gere o binário ARM `kindle5`, calcule o `SHA256SUMS` e publique a release com `gh`:

```powershell
pwsh -File scripts/build/Build-Client.ps1 -Target arm -Profile kindle5
docker --context mc106475 run --rm --entrypoint cat k4-client-arm:local /arm/k4-kindler > tmp/k4-kindler-kindle5
$hash = (Get-FileHash tmp/k4-kindler-kindle5 -Algorithm SHA256).Hash.ToLower()
"$hash  k4-kindler-kindle5" | Set-Content tmp/SHA256SUMS
gh release create v1.0.0 tmp/k4-kindler-kindle5 tmp/SHA256SUMS --repo kindle-keyboard-k3g/kalendar --title "Kalendar v1.0.0" --notes "Release inicial do cliente nativo ARM (kindle5) e backend."
```

## Autoatualização no Kindle (`kindl4g`)
- **Via backend próprio:** `K4_UPDATE_SOURCE="backend"` + `K4_ENDPOINT="https://k4.konexaplatform.xyz"`
- **Via GitHub Releases:** `K4_UPDATE_SOURCE="github"` + `K4_GITHUB_REPO="kindle-keyboard-k3g/kalendar"`
- A configuração local do dispositivo fica em `/mnt/us/k4/kalendar.ini` e é carregada automaticamente pelo `k4-kindler` (C++).
