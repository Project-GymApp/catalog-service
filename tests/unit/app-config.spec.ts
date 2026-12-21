import { loadConfig } from '../../src/config/app-config';

const VALID = {
  DATABASE_URL: 'postgres://catalog_app:secret-pw@localhost:5437/catalog',
  MIGRATION_DATABASE_URL: 'postgres://catalog_owner:owner-pw@localhost:5437/catalog',
  BROKER_URL: 'amqp://virtue:broker-pw@localhost:5672',
  AUTH_JWKS_URL: 'http://localhost:8083/internal/v1/.well-known/jwks.json',
  ORGANIZATION_BASE_URL: 'http://localhost:8081',
  SCHEDULING_BASE_URL: 'http://localhost:8090',
  AUTH_TOKEN_URL: 'http://localhost:8083/internal/v1/oauth/token',
  CATALOG_SERVICE_KEY_FILE: './keys/catalog-private.pem',
  CATALOG_SERVICE_KEY_ID: 'dev-1',
};

describe('configuration', () => {
  it('accepts a complete environment and applies the defaults', () => {
    const c = loadConfig(VALID);
    expect([c.APP_PORT, c.MANAGEMENT_PORT, c.DEPENDENCY_TIMEOUT_MS, c.SCHEDULER_INTERVAL_MS]).toEqual([8086, 8186, 2000, 60000]);
  });

  it('names a missing or malformed variable and never echoes a value', () => {
    const { ORGANIZATION_BASE_URL: _o, ...rest } = VALID;
    let message = '';
    try {
      loadConfig({ ...rest, MIGRATION_DATABASE_URL: 'not a url owner-pw' });
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain('ORGANIZATION_BASE_URL');
    expect(message).toContain('MIGRATION_DATABASE_URL');
    expect(message).not.toContain('owner-pw');
  });
});
