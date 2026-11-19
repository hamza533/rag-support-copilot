// Azure Database for PostgreSQL Flexible Server 16 with pgvector + pgcrypto allow-listed.
// Networking: public endpoint restricted to Azure services (0.0.0.0 rule). Moving to private
// access (VNet-integrated Container Apps environment + delegated subnet + private DNS zone)
// is the documented next step in README.md.

@description('Azure region.')
param location string

@description('Server name (globally unique, 3-63 chars, lowercase).')
@minLength(3)
@maxLength(63)
param name string

@description('Tags applied to every resource.')
param tags object

@description('Administrator login name.')
param administratorLogin string

@secure()
@description('Administrator password.')
param administratorLoginPassword string

@description('Compute SKU name, e.g. Standard_B1ms (Burstable) or Standard_D2ds_v5 (GeneralPurpose).')
param skuName string = 'Standard_B1ms'

@description('Compute tier matching skuName.')
@allowed([
  'Burstable'
  'GeneralPurpose'
  'MemoryOptimized'
])
param skuTier string = 'Burstable'

@description('Storage size in GB.')
@minValue(32)
param storageSizeGB int = 32

@description('Point-in-time restore window in days.')
@minValue(7)
@maxValue(35)
param backupRetentionDays int = 14

@description('Store backups in the paired region as well (cannot be changed after creation).')
param geoRedundantBackup bool = false

@description('Zone-redundant high availability (not available on Burstable).')
param highAvailability bool = false

@description('Application database name.')
param databaseName string = 'rag'

resource server 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' = {
  name: name
  location: location
  tags: tags
  sku: {
    name: skuName
    tier: skuTier
  }
  properties: {
    version: '16'
    administratorLogin: administratorLogin
    administratorLoginPassword: administratorLoginPassword
    authConfig: {
      activeDirectoryAuth: 'Disabled'
      passwordAuth: 'Enabled'
    }
    storage: {
      storageSizeGB: storageSizeGB
      autoGrow: 'Enabled'
    }
    backup: {
      backupRetentionDays: backupRetentionDays
      geoRedundantBackup: geoRedundantBackup ? 'Enabled' : 'Disabled'
    }
    highAvailability: {
      mode: highAvailability ? 'ZoneRedundant' : 'Disabled'
    }
    network: {
      publicNetworkAccess: 'Enabled'
    }
  }
}

// pgvector (VECTOR) for embeddings, pgcrypto for gen_random_uuid()/digests.
// The Alembic migration runs CREATE EXTENSION; Azure only allows allow-listed extensions.
resource extensions 'Microsoft.DBforPostgreSQL/flexibleServers/configurations@2024-08-01' = {
  parent: server
  name: 'azure.extensions'
  properties: {
    value: 'VECTOR,PGCRYPTO'
    source: 'user-override'
  }
}

// Enforce TLS for every client connection.
resource requireTls 'Microsoft.DBforPostgreSQL/flexibleServers/configurations@2024-08-01' = {
  parent: server
  name: 'require_secure_transport'
  properties: {
    value: 'on'
    source: 'user-override'
  }
  dependsOn: [
    extensions
  ]
}

resource database 'Microsoft.DBforPostgreSQL/flexibleServers/databases@2024-08-01' = {
  parent: server
  name: databaseName
  properties: {
    charset: 'UTF8'
    collation: 'en_US.utf8'
  }
  dependsOn: [
    requireTls
  ]
}

// Special 0.0.0.0 rule = "Allow public access from any Azure service within Azure".
resource allowAzure 'Microsoft.DBforPostgreSQL/flexibleServers/firewallRules@2024-08-01' = {
  parent: server
  name: 'AllowAllAzureServicesAndResourcesWithinAzureIps'
  properties: {
    startIpAddress: '0.0.0.0'
    endIpAddress: '0.0.0.0'
  }
  dependsOn: [
    database
  ]
}

output name string = server.name
output fqdn string = server.properties.fullyQualifiedDomainName
output databaseName string = database.name
