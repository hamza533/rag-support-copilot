// RAG Support Copilot - Azure production profile (resource-group scope).
//
// Creates: user-assigned managed identity, Log Analytics + Application Insights, Key Vault
// (RBAC, purge protection) with the app secrets, PostgreSQL Flexible Server 16 (pgvector),
// Storage account with a private `uploads` container, and a Container Apps environment with
// the `api` and `worker` apps. See README.md in this folder for costs, restore and scaling.
//
//   az deployment group create -g <rg> -f deploy/azure/main.bicep -p @main.parameters.json
//
// Validated in CI (`az bicep build` + `az bicep lint`); not deployed by the repo owners.

targetScope = 'resourceGroup'

// ---------------------------------------------------------------------------------------
// General
// ---------------------------------------------------------------------------------------
@description('Azure region for every resource.')
param location string = resourceGroup().location

@description('Short lowercase prefix for resource names (letters, digits, hyphens).')
@minLength(3)
@maxLength(12)
param namePrefix string = 'ragcopilot'

@description('Environment label used in names and tags.')
@allowed([
  'prod'
  'staging'
  'dev'
])
param environmentName string = 'prod'

@description('Extra tags merged into the default tags.')
param tags object = {}

// ---------------------------------------------------------------------------------------
// Image + registry
// ---------------------------------------------------------------------------------------
@description('Container image for the API and worker, e.g. ghcr.io/OWNER/rag-support-copilot:1.0.0')
param image string

@description('Registry login server (e.g. ghcr.io or myacr.azurecr.io). Empty = public image.')
param registryServer string = ''

@description('Registry user name. Leave empty with an ACR registryServer to pull with the managed identity (grant it AcrPull).')
param registryUsername string = ''

@secure()
@description('Registry password / token (e.g. a GHCR PAT with read:packages). Used only when registryUsername is set.')
param registryPassword string = ''

// ---------------------------------------------------------------------------------------
// Application settings (non-secret)
// ---------------------------------------------------------------------------------------
@description('Comma-separated origins allowed to embed the widget.')
param allowedOrigins string

@description('Origin of the admin UI (CORS), e.g. https://admin.example.com')
param adminOrigin string

@description('Product the bot supports (grounding prompt + greeting).')
param productName string = 'FastAPI'

@description('Gemini Flash model name (paid tier in production).')
param llmModel string = 'gemini-3.1-flash-lite'

@description('Gemini embedding model name.')
param embeddingModel string = 'gemini-embedding-001'

@description('Embedding dimension. Must match the pgvector column created by the migrations.')
@minValue(64)
@maxValue(3072)
param embeddingDim int = 768

@description('Retrieval: local cross-encoder reranker (needs an image built with INSTALL_RERANKER=true).')
@allowed([
  'on'
  'off'
])
param reranker string = 'off'

@description('Chat requests per IP per minute.')
param rateLimitPerIp int = 20

@description('Maximum pages per crawl.')
param crawlMaxPages int = 200

@description('Log level for the JSON logs.')
@allowed([
  'DEBUG'
  'INFO'
  'WARNING'
  'ERROR'
])
param logLevel string = 'INFO'

// ---------------------------------------------------------------------------------------
// Secrets (stored only in Key Vault)
// ---------------------------------------------------------------------------------------
@secure()
@description('Gemini API key (paid tier: free-tier data may be used by Google).')
param geminiApiKey string

@secure()
@description('Random secret for session token HMACs (>= 32 chars).')
@minLength(32)
param sessionSecret string

@secure()
@description('Optional DATABASE_URL override. Empty = built from the PostgreSQL server created here.')
param databaseUrl string = ''

@secure()
@description('Optional Sentry DSN. Empty = error tracking off.')
param sentryDsn string = ''

@secure()
@description('Optional URL that receives leads as JSON.')
param leadWebhookUrl string = ''

// ---------------------------------------------------------------------------------------
// PostgreSQL
// ---------------------------------------------------------------------------------------
@description('PostgreSQL administrator login.')
param postgresAdminLogin string = 'ragadmin'

@secure()
@description('PostgreSQL administrator password.')
@minLength(12)
param postgresAdminPassword string

@description('PostgreSQL compute SKU.')
param postgresSkuName string = 'Standard_B1ms'

@description('PostgreSQL compute tier matching postgresSkuName.')
@allowed([
  'Burstable'
  'GeneralPurpose'
  'MemoryOptimized'
])
param postgresSkuTier string = 'Burstable'

@description('PostgreSQL storage in GB (auto-grow is enabled).')
@minValue(32)
param postgresStorageSizeGB int = 32

@description('Point-in-time restore window in days.')
@minValue(7)
@maxValue(35)
param postgresBackupRetentionDays int = 14

@description('Geo-redundant backups (fixed at server creation).')
param postgresGeoRedundantBackup bool = false

@description('Zone-redundant HA (requires GeneralPurpose or MemoryOptimized).')
param postgresHighAvailability bool = false

// ---------------------------------------------------------------------------------------
// Storage + scaling
// ---------------------------------------------------------------------------------------
@description('Storage account replication.')
@allowed([
  'Standard_LRS'
  'Standard_ZRS'
  'Standard_GRS'
  'Standard_GZRS'
])
param storageSkuName string = 'Standard_LRS'

@description('Minimum API replicas (1 = no cold starts).')
@minValue(0)
param apiMinReplicas int = 1

@description('Maximum API replicas.')
@maxValue(300)
param apiMaxReplicas int = 5

@description('Minimum worker replicas.')
@minValue(0)
param workerMinReplicas int = 1

@description('Maximum worker replicas.')
@maxValue(300)
param workerMaxReplicas int = 3

@description('Scale the worker on the number of queued jobs (KEDA PostgreSQL scaler).')
param enableWorkerQueueScaling bool = true

// ---------------------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------------------
var suffix = uniqueString(subscription().id, resourceGroup().id, namePrefix, environmentName)
var compactPrefix = take(toLower(replace(namePrefix, '-', '')), 9)
var baseName = '${toLower(namePrefix)}-${environmentName}'
var keyVaultName = 'kv${compactPrefix}${take(suffix, 13)}'
var storageAccountName = 'st${compactPrefix}${take(suffix, 13)}'
var postgresServerName = 'psql-${baseName}-${take(suffix, 6)}'
var allTags = union(
  {
    app: 'rag-support-copilot'
    environment: environmentName
    managedBy: 'bicep'
  },
  tags
)

// ---------------------------------------------------------------------------------------
// Identity + monitoring
// ---------------------------------------------------------------------------------------
resource identity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'id-${baseName}'
  location: location
  tags: allTags
}

module monitoring 'modules/monitoring.bicep' = {
  name: 'monitoring'
  params: {
    location: location
    baseName: baseName
    tags: allTags
  }
}

// ---------------------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------------------
module postgres 'modules/postgres.bicep' = {
  name: 'postgres'
  params: {
    location: location
    name: postgresServerName
    tags: allTags
    administratorLogin: postgresAdminLogin
    administratorLoginPassword: postgresAdminPassword
    skuName: postgresSkuName
    skuTier: postgresSkuTier
    storageSizeGB: postgresStorageSizeGB
    backupRetentionDays: postgresBackupRetentionDays
    geoRedundantBackup: postgresGeoRedundantBackup
    highAvailability: postgresHighAvailability
    databaseName: 'rag'
  }
}

module storage 'modules/storage.bicep' = {
  name: 'storage'
  params: {
    location: location
    name: storageAccountName
    tags: allTags
    contributorPrincipalId: identity.properties.principalId
    skuName: storageSkuName
  }
}

// libpq-style URL: the app normalizes it to postgresql+asyncpg:// and sslmode -> ssl,
// and the KEDA PostgreSQL scaler reads the same format.
var builtDatabaseUrl = 'postgresql://${uriComponent(postgresAdminLogin)}:${uriComponent(postgresAdminPassword)}@${postgres.outputs.fqdn}:5432/${postgres.outputs.databaseName}?sslmode=require'

module keyVault 'modules/keyvault.bicep' = {
  name: 'keyvault'
  params: {
    location: location
    name: keyVaultName
    tags: allTags
    readerPrincipalId: identity.properties.principalId
    geminiApiKey: geminiApiKey
    sessionSecret: sessionSecret
    databaseUrl: empty(databaseUrl) ? builtDatabaseUrl : databaseUrl
    queueScalerConnection: enableWorkerQueueScaling ? builtDatabaseUrl : ''
    sentryDsn: sentryDsn
    leadWebhookUrl: leadWebhookUrl
  }
}

// ---------------------------------------------------------------------------------------
// Compute
// ---------------------------------------------------------------------------------------
module apps 'modules/containerapps.bicep' = {
  name: 'containerapps'
  params: {
    location: location
    baseName: baseName
    tags: allTags
    logAnalyticsWorkspaceName: monitoring.outputs.workspaceName
    appInsightsConnectionString: monitoring.outputs.appInsightsConnectionString
    identityId: identity.id
    identityClientId: identity.properties.clientId
    keyVaultUri: keyVault.outputs.vaultUri
    hasSentryDsn: !empty(sentryDsn)
    hasLeadWebhookUrl: !empty(leadWebhookUrl)
    enableQueueScaling: enableWorkerQueueScaling
    image: image
    registryServer: registryServer
    registryUsername: registryUsername
    registryPassword: registryPassword
    storageBlobEndpoint: storage.outputs.blobEndpoint
    storageContainerName: storage.outputs.uploadsContainerName
    apiMinReplicas: apiMinReplicas
    apiMaxReplicas: apiMaxReplicas
    workerMinReplicas: workerMinReplicas
    workerMaxReplicas: workerMaxReplicas
    appSettings: {
      LLM_PROVIDER: 'gemini'
      LLM_MODEL: llmModel
      EMBEDDING_MODEL: embeddingModel
      EMBEDDING_DIM: string(embeddingDim)
      RERANKER: reranker
      PRODUCT_NAME: productName
      ALLOWED_ORIGINS: allowedOrigins
      ADMIN_ORIGIN: adminOrigin
      DEMO_MODE: 'false'
      COOKIE_SECURE: 'true'
      // Container Apps ingress (Envoy) is the single proxy appending to X-Forwarded-For.
      FORWARDED_HOPS: '1'
      RATE_LIMIT_PER_IP: string(rateLimitPerIp)
      CRAWL_MAX_PAGES: string(crawlMaxPages)
      LOG_LEVEL: logLevel
    }
  }
}

// ---------------------------------------------------------------------------------------
// Outputs
// ---------------------------------------------------------------------------------------
@description('Public FQDN of the API (serves /widget.js, /health, /ready, /docs).')
output apiFqdn string = apps.outputs.apiFqdn

@description('HTTPS base URL of the API (use as NEXT_PUBLIC_API_URL for the admin UI).')
output apiUrl string = 'https://${apps.outputs.apiFqdn}'

@description('Key Vault holding the application secrets.')
output keyVaultName string = keyVault.outputs.name

@description('PostgreSQL server FQDN.')
output postgresFqdn string = postgres.outputs.fqdn

@description('PostgreSQL server name (for az postgres flexible-server restore).')
output postgresServerName string = postgres.outputs.name

@description('Storage account holding the uploads container.')
output storageAccountName string = storage.outputs.name

@description('Client ID of the managed identity used by both apps.')
output identityClientId string = identity.properties.clientId
