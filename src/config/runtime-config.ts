import { readFileSync } from 'node:fs';
import { checkServerIdentity } from 'node:tls';

const loopbackHosts = new Set(['localhost', '127.0.0.1', '::1']);
const verifiedModes = new Set([
  'allow',
  'prefer',
  'require',
  'verify-ca',
  'verify-full',
]);

export function readDatabaseConfig(env: NodeJS.ProcessEnv) {
  const url = URL.parse(env.DATABASE_URL ?? '');
  if (
    !url ||
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !url.hostname ||
    url.pathname.length < 2 ||
    url.hash
  ) {
    throw new Error(
      'DATABASE_URL must be a PostgreSQL URL with a host and database',
    );
  }

  const params = url.searchParams;
  if (url.hostname.startsWith('[') && !params.has('host')) {
    params.set('host', url.hostname.slice(1, -1));
  }
  const host = params.getAll('host').at(-1) || url.hostname;
  const local = loopbackHosts.has(host.toLowerCase());
  const mode = params.get('sslmode');
  const sslFlag = params.get('ssl');
  if (mode !== null && mode !== 'disable' && !verifiedModes.has(mode)) {
    throw new Error(
      'DATABASE_URL sslmode must use verified TLS or disable it explicitly',
    );
  }
  if (sslFlag !== null && !['true', 'false', '1', '0'].includes(sslFlag)) {
    throw new Error('DATABASE_URL ssl must be true, false, 1, or 0');
  }

  const tlsFiles = {
    ca: params.get('sslrootcert'),
    cert: params.get('sslcert'),
    key: params.get('sslkey'),
  };
  let tls = !local || Object.values(tlsFiles).some(Boolean);
  if (mode !== null) {
    tls = mode !== 'disable';
  } else if (sslFlag !== null) {
    tls = sslFlag === 'true' || sslFlag === '1';
  }
  if (!tls && env.NODE_ENV === 'production' && !local) {
    throw new Error(
      'DATABASE_URL must use verified TLS for remote PostgreSQL in production',
    );
  }

  const schema = params.get('schema') ?? undefined;
  // Keep URL decoding and pool parameters in pg. Supply TLS separately so
  // connection-string options cannot weaken certificate or hostname verification.
  for (const key of [
    'ssl',
    'sslmode',
    'sslrootcert',
    'sslcert',
    'sslkey',
    'uselibpqcompat',
  ]) {
    params.delete(key);
  }

  const ssl = tls && {
    rejectUnauthorized: true,
    checkServerIdentity: (
      _name: string,
      certificate: Parameters<typeof checkServerIdentity>[1],
    ) => checkServerIdentity(host, certificate),
    ca: tlsFiles.ca ? readFileSync(tlsFiles.ca, 'utf8') : undefined,
    cert: tlsFiles.cert ? readFileSync(tlsFiles.cert, 'utf8') : undefined,
    key: tlsFiles.key ? readFileSync(tlsFiles.key, 'utf8') : undefined,
  };
  const pool = {
    connectionString: url.href,
    connectionTimeoutMillis: 5_000,
    ssl,
  };

  return { pool, schema };
}

export function readHttpConfig(env: NodeJS.ProcessEnv) {
  const port = env.PORT ?? '3000';
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65_535) {
    throw new Error('PORT must be an integer from 1 to 65535');
  }

  const swagger = env.SWAGGER_ENABLED;
  if (swagger !== undefined && swagger !== 'true' && swagger !== 'false') {
    throw new Error('SWAGGER_ENABLED must be true or false');
  }

  const origins = env.CORS_ORIGINS?.trim()
    ? env.CORS_ORIGINS.split(',').map((value) => value.trim())
    : [];
  for (const origin of origins) {
    const url = URL.parse(origin);
    if (
      !url ||
      !['http:', 'https:'].includes(url.protocol) ||
      url.origin !== origin
    ) {
      throw new Error('CORS_ORIGINS must be comma-separated HTTP(S) origins');
    }
  }

  return {
    port: Number(port),
    origins,
    swagger:
      swagger === undefined
        ? env.NODE_ENV !== 'production'
        : swagger === 'true',
  };
}
