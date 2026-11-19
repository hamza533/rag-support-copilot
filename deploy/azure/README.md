# Azure production profile

Infrastructure as code (Bicep) for running RAG Support Copilot in a client's Azure
subscription. CI compiles and lints it on every push (`bicep` job in
`.github/workflows/ci.yml`, same as `make bicep`). The repo owners do not deploy it; the
release workflow `.github/workflows/deploy-azure.yml` exists but is **disabled by default**.

```
deploy/azure/
  main.bicep                       entry point (resource-group scope)
  main.parameters.example.json     non-secret parameters to copy and edit
  modules/monitoring.bicep         Log Analytics + Application Insights
  modules/keyvault.bicep           Key Vault, secrets, Key Vault Secrets User role
  modules/postgres.bicep           PostgreSQL Flexible Server 16 + pgvector
  modules/storage.bicep            Storage account + private `uploads` container
  modules/containerapps.bicep      Container Apps environment, `api` and `worker`
```

## What it creates

```mermaid
flowchart LR
  U[Widget on client site / Admin UI] -->|HTTPS| API
  subgraph CAE [Container Apps environment]
    API[api: 1-5 replicas, ingress :8000, /health /ready]
    WK[worker: 1-3 replicas, no ingress, scales on queued jobs]
  end
  API & WK -->|managed identity| KV[(Key Vault: secrets)]
  API & WK -->|TLS| PG[(PostgreSQL 16 Flexible Server + pgvector, PITR 14 days)]
  API & WK -->|managed identity| ST[(Blob Storage: uploads)]
  API & WK -->|JSON stdout| LA[(Log Analytics + Application Insights)]
  API & WK -->|HTTPS| GEM[Gemini API, paid tier]
```

| Resource | Name pattern | Configuration |
|---|---|---|
| User-assigned managed identity | `id-<prefix>-<env>` | Used by both apps for Key Vault references, blob access and (optionally) ACR pulls |
| Log Analytics workspace | `log-<prefix>-<env>` | PerGB2018, 30-day retention; receives `ContainerAppConsoleLogs_CL` (the app's JSON logs) |
| Application Insights | `appi-<prefix>-<env>` | Workspace-based; connection string injected as `APPLICATIONINSIGHTS_CONNECTION_STRING` |
| Key Vault | `kv<prefix><hash>` | RBAC mode, soft delete (90 days), purge protection. Secrets: `gemini-api-key`, `session-secret`, `database-url`, `queue-scaler-connection`, and `sentry-dsn` / `lead-webhook-url` only when provided. The identity has **Key Vault Secrets User** |
| PostgreSQL Flexible Server | `psql-<prefix>-<env>-<hash>` | v16, Burstable `Standard_B1ms`, 32 GB with auto-grow, backup retention 14 days, geo-redundant backup off (parameter), TLS required, `azure.extensions = VECTOR,PGCRYPTO`, database `rag`, firewall rule "allow Azure services" |
| Storage account | `st<prefix><hash>` | StorageV2, HTTPS only, TLS 1.2, no anonymous blob access, shared keys disabled, blob + container soft delete 14 days, private container `uploads`. The identity has **Storage Blob Data Contributor** |
| Container Apps environment | `cae-<prefix>-<env>` | Consumption plan, logs to Log Analytics |
| Container App `api` | `ca-<prefix>-<env>-api` | External HTTPS ingress → port 8000; startup + liveness probe `/health`, readiness probe `/ready`; min 1 / max 5 replicas; HTTP rule at 50 concurrent requests per replica; runs Alembic migrations on start (advisory lock) |
| Container App `worker` | `ca-<prefix>-<env>-worker` | No ingress; command `["/entrypoint.sh","worker"]`; `RUN_MIGRATIONS=false`; min 1 / max 3 replicas; KEDA PostgreSQL rule: one replica per 10 runnable queued jobs; 30 s termination grace so an in-flight job finishes or is released |

Both apps run the same image (`image` parameter, e.g. `ghcr.io/OWNER/rag-support-copilot:1.0.0`)
with `WORKER_MODE=separate`, `DEMO_MODE=false`, `COOKIE_SECURE=true`, `FORWARDED_HOPS=1`
(the Container Apps ingress is the one proxy that appends to `X-Forwarded-For`), and
`ALLOWED_ORIGINS`, `ADMIN_ORIGIN`, `PRODUCT_NAME`, `LLM_MODEL`, `EMBEDDING_MODEL`,
`EMBEDDING_DIM` from parameters. `GEMINI_API_KEY`, `SESSION_SECRET`, `DATABASE_URL`,
`SENTRY_DSN` and `LEAD_WEBHOOK_URL` are **Key Vault references** resolved by the managed
identity: no secret value appears in the Container App configuration.

`AZURE_CLIENT_ID`, `AZURE_STORAGE_BLOB_ENDPOINT` and `AZURE_STORAGE_CONTAINER` are also set.
Today the app keeps uploaded file bytes in the Postgres `uploads` table (so containers stay
stateless with no extra SDK); the `uploads` container and its RBAC are in place for moving
raw files to Blob Storage when upload volume makes that worthwhile.

Outputs: `apiFqdn`, `apiUrl`, `keyVaultName`, `postgresFqdn`, `postgresServerName`,
`storageAccountName`, `identityClientId`.

## How to deploy

Prerequisites: Azure CLI 2.67+ (`az bicep install`), Owner or Contributor + Role Based
Access Control Administrator on the target resource group (the template creates role
assignments), and an image pushed to a registry (the release workflow pushes to GHCR).

```bash
az login
az group create --name rg-ragcopilot-prod --location westeurope

cp deploy/azure/main.parameters.example.json deploy/azure/main.parameters.json   # edit; never commit secrets

az deployment group create \
  --resource-group rg-ragcopilot-prod \
  --template-file deploy/azure/main.bicep \
  --parameters @deploy/azure/main.parameters.json \
  --parameters geminiApiKey="$GEMINI_API_KEY" \
               sessionSecret="$(python -c 'import secrets;print(secrets.token_urlsafe(48))')" \
               postgresAdminPassword="$POSTGRES_ADMIN_PASSWORD"
# optional: sentryDsn=... leadWebhookUrl=...
# private GHCR image: registryServer=ghcr.io registryUsername=<user> registryPassword=<PAT read:packages>
# ACR: registryServer=<acr>.azurecr.io (no username) and grant the identity AcrPull on the registry
```

Secrets are passed on the command line (or as Key Vault references in your own parameter
file), never stored in the example file. Use a **paid** Gemini key in production: free-tier
data may be used by Google.

After the first deployment:

1. Check readiness: `curl https://$(az deployment group show -g rg-ragcopilot-prod -n main --query properties.outputs.apiFqdn.value -o tsv)/ready`
2. Create the first admin:
   `az containerapp exec -g rg-ragcopilot-prod -n ca-ragcopilot-prod-api --command "python -m app.cli create-admin --email you@example.com --role admin"`
3. Deploy the admin UI (client's Vercel plan or Azure Static Web Apps / another Container
   App) with `NEXT_PUBLIC_API_URL` = the `apiUrl` output, and set `adminOrigin` to its origin.
4. Add the widget to the client's site:
   `<script src="https://<apiFqdn>/widget.js" data-bot-id="default"></script>` and list that
   site in `allowedOrigins`.

First deployments occasionally fail with a Key Vault reference error because the new
role assignment has not propagated yet (it can take a few minutes). Re-run the same
command; deployments are idempotent.

### Release workflow (GitHub Actions)

`.github/workflows/deploy-azure.yml` runs on tags `v*.*.*`, builds and pushes
`ghcr.io/<owner>/rag-support-copilot:<version>`, logs in to Azure with OIDC (no stored
Azure credentials) and runs `az deployment group create`. It only runs when the repository
variable `AZURE_DEPLOY_ENABLED` is `true`; the comment at the top of the workflow lists the
secrets and variables to set first.

## Estimated monthly cost

Pay-as-you-go list prices in USD for a West Europe / East US-class region, checked
against the Azure pricing pages in late 2026. Prices change; confirm with the
[Azure Pricing Calculator](https://azure.microsoft.com/pricing/calculator/) before quoting.

**Assumptions**

- A conversation has 3 answered questions on average.
- An answer sends ~4,000 input tokens (8 retrieved chunks × ~400 tokens + prompt + last
  turns) and returns ~250 output tokens. Gemini 3.1 Flash-Lite paid tier: $0.25 per 1M input
  tokens, $1.50 per 1M output tokens (the same prices `app/config.py` uses for the per-answer
  cost estimate) → ~$0.0014 per answer, ~$0.0041 per conversation. Query embeddings
  (`gemini-embedding-001`, $0.15 per 1M tokens) and re-indexing a ~100-page corpus cost
  cents.
- Container Apps Consumption: $0.000024 per vCPU-second and $0.000003 per GiB-second when
  active, $0.000003 per vCPU-second when idle; the monthly free grant (180,000 vCPU-s,
  360,000 GiB-s, 2M requests) is subtracted once. API and worker each run one always-on
  0.5 vCPU / 1 GiB replica (no cold starts). At 1,000 conversations a replica is active
  ~10% of the time; at 10,000 the API is active ~30% plus short bursts to a second replica,
  the worker ~20%.
- PostgreSQL B1ms ≈ $0.017/hour; B2s ≈ $0.068/hour; storage $0.115 per GB-month. Backup
  storage up to the provisioned size (32 GB) is included, which covers 14 days of PITR for
  a corpus this size.
- Log Analytics: first 5 GB per month free, then ~$2.76 per GB. ~0.5 GB/month of JSON logs
  at 1,000 conversations, ~4 GB at 10,000 (plus platform logs).
- Egress is under the free 100 GB; Key Vault operations ($0.03 per 10,000) and blob storage
  (a few GB) are cents.

| Item | 1,000 conversations / month | 10,000 conversations / month |
|---|---:|---:|
| Container Apps (api + worker, 1 replica each, free grant applied) | ~$23 | ~$37 |
| PostgreSQL Flexible Server compute | $12 (B1ms) | $50 (B2s, recommended) |
| PostgreSQL storage 32 GB | $4 | $4 |
| Gemini 3.1 Flash-Lite (paid tier) + embeddings | ~$5 | ~$43 |
| Log Analytics + Application Insights | $0 (within 5 GB free) | ~$3 |
| Key Vault, Blob Storage, egress | ~$1 | ~$1 |
| **Total** | **~$45** | **~$138** |

Staying on B1ms at 10,000 conversations brings that column to ~$100; watch the CPU credit
balance metric before deciding. The LLM line scales linearly with answers, so the cost per
conversation settles at roughly $0.004 for the model plus a fixed ~$40 platform floor.
Turning on the reranker (`RERANKER=on`, image built with `INSTALL_RERANKER=true`) needs
~2 GiB per API replica (`apiCpu=1`, `apiMemory=2Gi`), which roughly doubles the API line.

## Backups and point-in-time restore (PITR)

PostgreSQL Flexible Server takes automatic full snapshots and continuous WAL backups.
`postgresBackupRetentionDays` (default 14, max 35) is the restore window. Geo-redundant
backups (`postgresGeoRedundantBackup=true`) can only be chosen when the server is created.

Restore to a point in time (always creates a **new** server):

```bash
RG=rg-ragcopilot-prod
SRC=$(az deployment group show -g $RG -n main --query properties.outputs.postgresServerName.value -o tsv)

# 1. Restore into a new server, e.g. to just before a bad re-crawl or deletion (UTC)
az postgres flexible-server restore -g $RG --name ${SRC}-restored \
  --source-server $SRC --restore-time "2026-11-19T13:10:00Z"
#    Region outage with geo-redundant backup enabled:
#    az postgres flexible-server geo-restore -g $RG --name ${SRC}-geo --source-server $SRC --location <paired-region>

# 2. Check the restored server: allow-listed extensions and the Azure-services firewall rule
az postgres flexible-server parameter show -g $RG -s ${SRC}-restored --name azure.extensions
az postgres flexible-server firewall-rule create -g $RG -n ${SRC}-restored \
  --rule-name AllowAllAzureServicesAndResourcesWithinAzureIps --start-ip-address 0.0.0.0 --end-ip-address 0.0.0.0

# 3. Point the apps at it: update the Key Vault secret, then roll new revisions
KV=$(az deployment group show -g $RG -n main --query properties.outputs.keyVaultName.value -o tsv)
HOST=$(az postgres flexible-server show -g $RG -n ${SRC}-restored --query fullyQualifiedDomainName -o tsv)
az keyvault secret set --vault-name $KV --name database-url \
  --value "postgresql://ragadmin:<password>@${HOST}:5432/rag?sslmode=require"
az keyvault secret set --vault-name $KV --name queue-scaler-connection \
  --value "postgresql://ragadmin:<password>@${HOST}:5432/rag?sslmode=require"
for app in api worker; do
  az containerapp update -g $RG -n ca-ragcopilot-prod-$app --revision-suffix restore$(date +%s)
done

# 4. Verify /ready and a known answer, then keep IaC in sync: either pass
#    databaseUrl=<new URL> on the next Bicep deployment, or delete the old server and
#    restore again under the original name so the template keeps managing it.
```

A Key Vault reference without a version picks up a new secret value within about 30
minutes on its own; creating a new revision applies it immediately.

Other recovery paths:

- **Logical export** for audits or moving providers: `pg_dump --format=custom "$DATABASE_URL"`
  from any machine allowed by the firewall.
- **Key Vault**: deleted secrets are recoverable for 90 days
  (`az keyvault secret recover --vault-name $KV --name <secret>`); purge protection stops
  anyone from purging them early.
- **Blob Storage**: deleted blobs and containers are recoverable for 14 days
  (`az storage blob undelete --account-name <st> -c uploads -n <blob> --auth-mode login`).
- **Index content** can always be rebuilt from the sources (re-crawl from the admin UI or
  `python -m app.cli seed --reset` for the demo corpus); the database is the system of
  record for users, conversations and leads.

## Scaling notes

- **API** is stateless (sessions, rate-limit counters, uploads and jobs all live in
  Postgres), so it scales horizontally on the HTTP concurrency rule (50 concurrent requests
  per replica, 1-5 replicas). SSE answer streams hold a connection for a few seconds each,
  so concurrency rather than RPS is the right signal. Raise `apiMaxReplicas` freely.
- **Worker** claims jobs with `FOR UPDATE SKIP LOCKED` and heartbeat leases, so any number
  of replicas can run at once safely. The KEDA rule adds one replica per 10 runnable queued
  jobs up to `workerMaxReplicas`. Gemini embedding rate limits, not CPU, are usually the
  limit on ingestion speed.
- **Database connections**: each replica opens up to 10 (pool 5 + overflow 5). B1ms allows
  ~50 user connections, enough for 5 API + 3 worker replicas. Beyond that, move to B2s or
  GeneralPurpose, or enable the built-in PgBouncer on the server.
- **Database size**: 768-dimension vectors are ~3 KB per chunk plus text, so ~100k chunks fit
  comfortably in 32 GB (auto-grow is on). Above ~1M chunks, tune the pgvector HNSW index
  parameters and move to GeneralPurpose.
- **High availability**: for an SLA, use `postgresSkuTier=GeneralPurpose`,
  `postgresSkuName=Standard_D2ds_v5`, `postgresHighAvailability=true`,
  `storageSkuName=Standard_ZRS`, and a zone-redundant Container Apps environment (requires
  VNet integration, see below).
- **Cold starts**: `apiMinReplicas=1` keeps the widget instant. Setting it to 0 saves ~$10
  a month at the cost of a multi-second first request after idle periods.

## Security summary

- **No secrets in app settings**: every secret lives in Key Vault (RBAC mode, soft delete,
  purge protection) and reaches the containers as a Key Vault reference resolved by the
  user-assigned managed identity, which only has **Key Vault Secrets User** on that vault
  and **Storage Blob Data Contributor** on that storage account.
- **Storage** rejects anonymous access and shared-key auth; only Entra ID (managed identity)
  tokens over HTTPS with TLS 1.2+.
- **Database** requires TLS; the public endpoint is limited to Azure-originated traffic.
- **Ingress** is HTTPS only (`allowInsecure: false`); the API sets secure, httpOnly,
  SameSite cookies (`COOKIE_SECURE=true`), CSRF protection, CORS restricted to
  `ADMIN_ORIGIN` + `ALLOWED_ORIGINS`, and per-IP rate limits using the right-most trusted
  `X-Forwarded-For` hop (`FORWARDED_HOPS=1`).
- **Containers** run as a non-root user from pinned base images; CI scans every image with
  Trivy (fails on fixable CRITICAL) and CodeQL + Dependabot cover code and dependencies.
- **Deployments** authenticate with GitHub OIDC federation; no Azure credentials are stored
  in GitHub.
- **Logs** are structured JSON without secrets or personal data, retained 30 days in Log
  Analytics.
- **Data residency**: everything stays in the chosen region except calls to the Gemini
  API. For stricter requirements switch `app/llm.py` to Vertex AI in a chosen region or to
  Azure OpenAI.

### Documented next steps (not in the template, to keep it simple)

1. **Private networking**: VNet-integrated Container Apps environment (workload profiles),
   PostgreSQL with private access (delegated subnet + `privatelink.postgres.database.azure.com`
   DNS zone), private endpoints for Key Vault and Storage, then
   `publicNetworkAccess: 'Disabled'` on all three and removal of the Azure-services
   firewall rule.
2. **Entra ID database auth**: enable `activeDirectoryAuth`, add the managed identity as a
   Postgres role with only the privileges the app needs, and drop the password from
   `DATABASE_URL`.
3. **Least-privilege database role**: until then, create a dedicated `rag_app` role
   instead of using the server administrator in `DATABASE_URL`.
4. **Custom domain + managed certificate** on the `api` app, and Azure Front Door with WAF
   in front of it if the widget is embedded on high-traffic sites.
5. **Alerts**: Azure Monitor alerts on `/ready` failures, 5xx rate, dead-lettered jobs
   (query `ContainerAppConsoleLogs_CL`), Postgres CPU credits and storage.
