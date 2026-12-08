import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomBytes } from 'node:crypto';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';

describe('AuthService configuration', () => {
  const access = randomBytes(32).toString('base64url');
  const refresh = randomBytes(32).toString('base64url');

  function compile(variables: Record<string, string>) {
    return Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UsersService, useValue: {} },
        { provide: JwtService, useValue: new JwtService() },
        { provide: PrismaService, useValue: {} },
        { provide: AuditLogsService, useValue: {} },
        {
          provide: ConfigService,
          useValue: { get: (name: string) => variables[name] },
        },
      ],
    }).compile();
  }

  it.each([
    [
      'missing access key',
      { JWT_REFRESH_SECRET: refresh },
      'JWT_ACCESS_SECRET',
    ],
    [
      'missing refresh key',
      { JWT_ACCESS_SECRET: access },
      'JWT_REFRESH_SECRET',
    ],
    [
      'malformed encoding',
      { JWT_ACCESS_SECRET: access, JWT_REFRESH_SECRET: `${refresh}=` },
      'JWT_REFRESH_SECRET',
    ],
    [
      'repeated bytes',
      {
        JWT_ACCESS_SECRET: access,
        JWT_REFRESH_SECRET: Buffer.alloc(32).toString('base64url'),
      },
      'JWT_REFRESH_SECRET',
    ],
    [
      'same key for both purposes',
      { JWT_ACCESS_SECRET: access, JWT_REFRESH_SECRET: access },
      'must be different',
    ],
  ] as const)('fails initialization with %s', async (_, variables, error) => {
    await expect(compile(variables)).rejects.toThrow(error);
  });

  it('accepts independently generated keys', async () => {
    const module = await compile({
      JWT_ACCESS_SECRET: access,
      JWT_REFRESH_SECRET: refresh,
    });
    expect(module.get(AuthService)).toBeInstanceOf(AuthService);
    await module.close();
  });
});
