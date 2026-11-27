// Key Vault (RBAC mode, soft delete + purge protection) holding every application secret.
// The managed identity gets "Key Vault Secrets User" so Container Apps can resolve
// Key Vault references at runtime. No secret value ever lands in app settings.

@description('Azure region.')
param location string

@description('Globally unique Key Vault name (3-24 chars).')
@minLength(3)
@maxLength(24)
param name string

@description('Tags applied to every resource.')
param tags object

@description('Principal ID of the user-assigned managed identity that reads secrets.')
param readerPrincipalId string

@description('Soft-delete retention in days.')
@minValue(7)
@maxValue(90)
param softDeleteRetentionInDays int = 90

@secure()
@description('Gemini API key (paid tier in production).')
param geminiApiKey string

@secure()
@description('Random secret for session token HMACs.')
param sessionSecret string

@secure()
@description('Full DATABASE_URL used by the API and worker.')
param databaseUrl string

@secure()
@description('libpq connection string used only by the worker queue-length scale rule.')
param queueScalerConnection string = ''

@secure()
@description('Optional Sentry DSN. Secret is created only when non-empty.')
param sentryDsn string = ''

@secure()
@description('Optional lead webhook URL. Secret is created only when non-empty.')
param leadWebhookUrl string = ''

// Built-in role: Key Vault Secrets User
var keyVaultSecretsUserRoleId = '4633458b-17de-408a-b874-0445c86b69e6'

resource vault 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: name
  location: location
  tags: tags
  properties: {
    tenantId: subscription().tenantId
    sku: {
      family: 'A'
      name: 'standard'
    }
    enableRbacAuthorization: true
    enableSoftDelete: true
    softDeleteRetentionInDays: softDeleteRetentionInDays
    enablePurgeProtection: true
    enabledForDeployment: false
    enabledForDiskEncryption: false
    enabledForTemplateDeployment: false
    publicNetworkAccess: 'Enabled'
    networkAcls: {
      bypass: 'AzureServices'
      defaultAction: 'Allow'
    }
  }
}

resource geminiSecret 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = {
  parent: vault
  name: 'gemini-api-key'
  properties: {
    value: geminiApiKey
    contentType: 'text/plain'
  }
}

resource sessionSecretRes 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = {
  parent: vault
  name: 'session-secret'
  properties: {
    value: sessionSecret
    contentType: 'text/plain'
  }
}

resource databaseUrlSecret 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = {
  parent: vault
  name: 'database-url'
  properties: {
    value: databaseUrl
    contentType: 'text/plain'
  }
}

resource queueScalerSecret 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = if (!empty(queueScalerConnection)) {
  parent: vault
  name: 'queue-scaler-connection'
  properties: {
    value: queueScalerConnection
    contentType: 'text/plain'
  }
}

resource sentrySecret 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = if (!empty(sentryDsn)) {
  parent: vault
  name: 'sentry-dsn'
  properties: {
    value: sentryDsn
    contentType: 'text/plain'
  }
}

resource leadWebhookSecret 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = if (!empty(leadWebhookUrl)) {
  parent: vault
  name: 'lead-webhook-url'
  properties: {
    value: leadWebhookUrl
    contentType: 'text/plain'
  }
}

resource secretsUser 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(vault.id, readerPrincipalId, keyVaultSecretsUserRoleId)
  scope: vault
  properties: {
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', keyVaultSecretsUserRoleId)
    principalId: readerPrincipalId
    principalType: 'ServicePrincipal'
  }
}

output name string = vault.name
// Consumers that take this output wait for the whole module (secrets + RBAC assignment),
// so Container Apps never try to resolve a Key Vault reference before it is readable.
output vaultUri string = vault.properties.vaultUri
