import { ConfigService } from '@nestjs/config';

export function loadAuthKeys(config: ConfigService) {
  const access = readKey(config, 'JWT_ACCESS_SECRET');
  const refresh = readKey(config, 'JWT_REFRESH_SECRET');

  if (access.equals(refresh)) {
    throw new Error(
      'JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different',
    );
  }

  return { access, refresh };
}

function readKey(config: ConfigService, name: string): Buffer {
  const value = config.get<string>(name);
  const key =
    typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value)
      ? Buffer.from(value, 'base64url')
      : Buffer.alloc(0);

  if (
    key.length !== 32 ||
    key.toString('base64url') !== value ||
    new Set(key).size < 16
  ) {
    throw new Error(`${name} must be 32 random bytes encoded as base64url`);
  }

  return key;
}
