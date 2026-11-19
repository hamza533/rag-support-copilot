// Container Apps environment (logs -> Log Analytics) plus two apps running the same image:
//   api     external HTTPS ingress on :8000, probes /health + /ready, HTTP scale rule
//   worker  no ingress, `/entrypoint.sh worker`, scales on queued jobs in Postgres
// Every secret is a Key Vault reference resolved with the user-assigned managed identity.

@description('Azure region.')
param location string

@description('Base name used for the resources.')
param baseName string

@description('Tags applied to every resource.')
param tags object

@description('Name of the Log Analytics workspace that receives container logs.')
param logAnalyticsWorkspaceName string

@description('Application Insights connection string (not a secret; identifies the ingestion endpoint).')
param appInsightsConnectionString string

@description('Resource ID of the user-assigned managed identity.')
param identityId string

@description('Client ID of the user-assigned managed identity (exposed as AZURE_CLIENT_ID).')
param identityClientId string

@description('Key Vault URI, e.g. https://kv-xyz.vault.azure.net/')
param keyVaultUri string

@description('Whether the optional sentry-dsn secret exists in Key Vault.')
param hasSentryDsn bool = false

@description('Whether the optional lead-webhook-url secret exists in Key Vault.')
param hasLeadWebhookUrl bool = false

@description('Whether the queue-scaler-connection secret exists (enables the worker queue scale rule).')
param enableQueueScaling bool = false

@description('Container image for both apps, e.g. ghcr.io/OWNER/rag-support-copilot:1.0.0')
param image string

@description('Registry login server. Empty = public image, no credentials.')
param registryServer string = ''

@description('Registry user name. Empty with a registryServer = pull with the managed identity (ACR + AcrPull).')
param registryUsername string = ''

@secure()
@description('Registry password or token (used only when registryUsername is set).')
param registryPassword string = ''

@description('Blob endpoint of the storage account.')
param storageBlobEndpoint string

@description('Blob container for uploaded files.')
param storageContainerName string

@description('Plain (non-secret) application settings shared by API and worker.')
param appSettings object

@description('Minimum API replicas.')
@minValue(0)
param apiMinReplicas int = 1

@description('Maximum API replicas.')
@maxValue(300)
param apiMaxReplicas int = 5

@description('Concurrent HTTP requests per API replica before scaling out.')
param apiConcurrentRequests int = 50

@description('Minimum worker replicas.')
@minValue(0)
param workerMinReplicas int = 1

@description('Maximum worker replicas.')
@maxValue(300)
param workerMaxReplicas int = 3

@description('Queued jobs per worker replica before scaling out.')
param workerJobsPerReplica int = 10

@description('vCPU per API replica (Consumption: 0.25-4 in 0.25 steps).')
param apiCpu string = '0.5'

@description('Memory per API replica (must pair with CPU, 2 GiB per vCPU).')
param apiMemory string = '1Gi'

@description('vCPU per worker replica.')
param workerCpu string = '0.5'

@description('Memory per worker replica.')
param workerMemory string = '1Gi'

resource workspace 'Microsoft.OperationalInsights/workspaces@2023-09-01' existing = {
  name: logAnalyticsWorkspaceName
}

resource environment 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: 'cae-${baseName}'
  location: location
  tags: tags
  properties: {
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: {
        customerId: workspace.properties.customerId
        sharedKey: workspace.listKeys().primarySharedKey
      }
    }
    zoneRedundant: false
  }
}

// ---------- secrets (Key Vault references only) ----------
var kvSecretNames = concat(
  ['gemini-api-key', 'session-secret', 'database-url'],
  hasSentryDsn ? ['sentry-dsn'] : [],
  hasLeadWebhookUrl ? ['lead-webhook-url'] : []
)

var kvSecrets = [
  for s in kvSecretNames: {
    name: s
    keyVaultUrl: '${keyVaultUri}secrets/${s}'
    identity: identityId
  }
]

var queueScalerSecret = enableQueueScaling
  ? [
      {
        name: 'queue-scaler-connection'
        keyVaultUrl: '${keyVaultUri}secrets/queue-scaler-connection'
        identity: identityId
      }
    ]
  : []

var usePasswordRegistry = !empty(registryServer) && !empty(registryUsername)
var useIdentityRegistry = !empty(registryServer) && empty(registryUsername)

var registrySecret = usePasswordRegistry
  ? [
      {
        name: 'registry-password'
        value: registryPassword
      }
    ]
  : []

var registries = usePasswordRegistry
  ? [
      {
        server: registryServer
        username: registryUsername
        passwordSecretRef: 'registry-password'
      }
    ]
  : useIdentityRegistry
      ? [
          {
            server: registryServer
            identity: identityId
          }
        ]
      : []

// ---------- environment variables ----------
var plainEnv = [
  for item in items(appSettings): {
    name: item.key
    value: string(item.value)
  }
]

var platformEnv = [
  {
    name: 'APPLICATIONINSIGHTS_CONNECTION_STRING'
    value: appInsightsConnectionString
  }
  {
    name: 'AZURE_CLIENT_ID'
    value: identityClientId
  }
  {
    name: 'AZURE_STORAGE_BLOB_ENDPOINT'
    value: storageBlobEndpoint
  }
  {
    name: 'AZURE_STORAGE_CONTAINER'
    value: storageContainerName
  }
]

var secretEnv = concat(
  [
    {
      name: 'GEMINI_API_KEY'
      secretRef: 'gemini-api-key'
    }
    {
      name: 'SESSION_SECRET'
      secretRef: 'session-secret'
    }
    {
      name: 'DATABASE_URL'
      secretRef: 'database-url'
    }
  ],
  hasSentryDsn
    ? [
        {
          name: 'SENTRY_DSN'
          secretRef: 'sentry-dsn'
        }
      ]
    : [],
  hasLeadWebhookUrl
    ? [
        {
          name: 'LEAD_WEBHOOK_URL'
          secretRef: 'lead-webhook-url'
        }
      ]
    : []
)

var sharedEnv = concat(plainEnv, platformEnv, secretEnv)

var userIdentity = {
  type: 'UserAssigned'
  userAssignedIdentities: {
    '${identityId}': {}
  }
}

// ---------- api ----------
resource api 'Microsoft.App/containerApps@2024-03-01' = {
  name: 'ca-${baseName}-api'
  location: location
  tags: union(tags, { component: 'api' })
  identity: userIdentity
  properties: {
    managedEnvironmentId: environment.id
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: {
        external: true
        targetPort: 8000
        transport: 'auto'
        allowInsecure: false
        traffic: [
          {
            latestRevision: true
            weight: 100
          }
        ]
      }
      secrets: concat(kvSecrets, registrySecret)
      registries: registries
    }
    template: {
      terminationGracePeriodSeconds: 30
      containers: [
        {
          name: 'api'
          image: image
          resources: {
            cpu: json(apiCpu)
            memory: apiMemory
          }
          env: concat(sharedEnv, [
            {
              name: 'WORKER_MODE'
              value: 'separate'
            }
            {
              // The API runs Alembic on start under an advisory lock (safe with replicas).
              name: 'RUN_MIGRATIONS'
              value: 'true'
            }
            {
              name: 'PORT'
              value: '8000'
            }
          ])
          probes: [
            {
              type: 'Startup'
              httpGet: {
                path: '/health'
                port: 8000
              }
              initialDelaySeconds: 5
              periodSeconds: 10
              timeoutSeconds: 5
              failureThreshold: 10
            }
            {
              type: 'Liveness'
              httpGet: {
                path: '/health'
                port: 8000
              }
              periodSeconds: 30
              timeoutSeconds: 5
              failureThreshold: 3
            }
            {
              type: 'Readiness'
              httpGet: {
                path: '/ready'
                port: 8000
              }
              periodSeconds: 10
              timeoutSeconds: 5
              failureThreshold: 3
            }
          ]
        }
      ]
      scale: {
        minReplicas: apiMinReplicas
        maxReplicas: apiMaxReplicas
        rules: [
          {
            name: 'http-concurrency'
            http: {
              metadata: {
                concurrentRequests: string(apiConcurrentRequests)
              }
            }
          }
        ]
      }
    }
  }
}

// ---------- worker ----------
var workerRules = enableQueueScaling
  ? [
      {
        // KEDA PostgreSQL scaler: one replica per N runnable queued jobs.
        name: 'queued-jobs'
        custom: {
          type: 'postgresql'
          metadata: {
            query: 'SELECT count(*) FROM jobs WHERE status = \'queued\' AND run_after <= now()'
            targetQueryValue: string(workerJobsPerReplica)
            activationTargetQueryValue: '0'
          }
          auth: [
            {
              secretRef: 'queue-scaler-connection'
              triggerParameter: 'connection'
            }
          ]
        }
      }
    ]
  : []

resource worker 'Microsoft.App/containerApps@2024-03-01' = {
  name: 'ca-${baseName}-worker'
  location: location
  tags: union(tags, { component: 'worker' })
  identity: userIdentity
  properties: {
    managedEnvironmentId: environment.id
    configuration: {
      activeRevisionsMode: 'Single'
      secrets: concat(kvSecrets, queueScalerSecret, registrySecret)
      registries: registries
    }
    template: {
      // Lets an in-flight job finish or be released back to the queue (SHUTDOWN_GRACE_S=20).
      terminationGracePeriodSeconds: 30
      containers: [
        {
          name: 'worker'
          image: image
          command: [
            '/entrypoint.sh'
            'worker'
          ]
          resources: {
            cpu: json(workerCpu)
            memory: workerMemory
          }
          env: concat(sharedEnv, [
            {
              name: 'WORKER_MODE'
              value: 'separate'
            }
            {
              name: 'RUN_MIGRATIONS'
              value: 'false'
            }
          ])
        }
      ]
      scale: {
        minReplicas: workerMinReplicas
        maxReplicas: workerMaxReplicas
        rules: workerRules
      }
    }
  }
  dependsOn: [
    // Start workers after the API revision exists (it applies migrations).
    api
  ]
}

output environmentName string = environment.name
output apiName string = api.name
output workerName string = worker.name
output apiFqdn string = api.properties.configuration.?ingress.?fqdn ?? ''
