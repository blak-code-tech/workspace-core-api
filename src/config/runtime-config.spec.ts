import { readDatabaseConfig, readHttpConfig } from './runtime-config';

describe('runtime configuration', () => {
  it('keeps local development defaults and requires opt-in for production Swagger', () => {
    expect(readHttpConfig({})).toEqual({
      port: 3000,
      origins: [],
      swagger: true,
    });
    expect(readHttpConfig({ NODE_ENV: 'production' }).swagger).toBe(false);
    expect(
      readHttpConfig({
        NODE_ENV: 'production',
        PORT: '8080',
        SWAGGER_ENABLED: 'true',
        CORS_ORIGINS: 'https://workspace.example.test, http://localhost:3001',
      }),
    ).toEqual({
      port: 8080,
      origins: ['https://workspace.example.test', 'http://localhost:3001'],
      swagger: true,
    });
  });

  it.each([
    { PORT: '0' },
    { PORT: '65536' },
    { PORT: '3e3' },
    { SWAGGER_ENABLED: '1' },
    { CORS_ORIGINS: '*' },
    { CORS_ORIGINS: 'https://workspace.example.test/path' },
  ])('rejects invalid HTTP configuration %p', (env) => {
    expect(() => readHttpConfig(env)).toThrow();
  });

  it('keeps encoded credentials, the schema, and other driver options', () => {
    const { pool, schema } = readDatabaseConfig({
      DATABASE_URL:
        'postgresql://workspace:p%40ss%3A%2F@[::1]:5433/workspace?schema=fixture&application_name=workspace',
    });
    const url = new URL(pool.connectionString);
    expect(url.password).toBe('p%40ss%3A%2F');
    expect(url.searchParams.get('host')).toBe('::1');
    expect(url.searchParams.get('application_name')).toBe('workspace');
    expect(schema).toBe('fixture');
    expect(pool.ssl).toBe(false);
  });

  it('requires verified TLS with a hosted URL and sslmode=require', () => {
    const { pool } = readDatabaseConfig({
      DATABASE_URL:
        'postgresql://workspace:encoded@db.example.test/workspace?sslmode=require&uselibpqcompat=true',
      NODE_ENV: 'production',
    });
    expect(pool.ssl).toMatchObject({ rejectUnauthorized: true });
    expect(new URL(pool.connectionString).searchParams.size).toBe(0);
  });

  it.each([
    'http://example.test/workspace',
    'postgresql://workspace:encoded@db.example.test',
    'postgresql://workspace:encoded@db.example.test/workspace?sslmode=no-verify',
    'postgresql://workspace:encoded@db.example.test/workspace?sslmode=disable',
    'postgresql://workspace:encoded@localhost/workspace?host=db.example.test&ssl=0',
  ])(
    'rejects invalid or insecure production database URL %s',
    (databaseUrl) => {
      expect(() =>
        readDatabaseConfig({
          NODE_ENV: 'production',
          DATABASE_URL: databaseUrl,
        }),
      ).toThrow();
    },
  );
});
