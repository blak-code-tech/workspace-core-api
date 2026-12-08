import { type INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import request, { type Response } from 'supertest';
import type { App } from 'supertest/types';
import { AuthModule } from '../src/auth/auth.module';
import type { AuthenticatedPrincipal } from '../src/auth/auth.service';
import { PrismaService } from '../src/prisma/prisma.service';

type TokenPair = { access_token: string; refresh_token: string };

describe('Session authentication (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaClient;
  const emails: string[] = [];
  const password = randomBytes(18).toString('base64url');

  beforeAll(async () => {
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
    });
    const module = await Test.createTestingModule({
      imports: [AuthModule],
    })
      .overrideProvider(ConfigService)
      .useValue(
        new ConfigService({
          JWT_ACCESS_SECRET: randomBytes(32).toString('base64url'),
          JWT_REFRESH_SECRET: randomBytes(32).toString('base64url'),
        }),
      )
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
    await app.init();
  });

  afterAll(async () => {
    try {
      await prisma?.user.deleteMany({ where: { email: { in: emails } } });
    } finally {
      try {
        await app?.close();
      } finally {
        await prisma?.$disconnect();
      }
    }
  });

  async function signUp() {
    const email = `session-${randomUUID()}@example.test`;
    emails.push(email);
    const response = await request(app.getHttpServer())
      .post('/auth/sign-up')
      .send({ email, password, firstName: 'Test', lastName: 'Member' })
      .expect(201);
    return { email, tokens: response.body as TokenPair };
  }

  function signIn(email: string) {
    return request(app.getHttpServer())
      .post('/auth/sign-in')
      .send({ email, password });
  }

  function refresh(refreshToken: string) {
    return request(app.getHttpServer())
      .post('/auth/refresh-token')
      .send({ refreshToken });
  }

  function profile(accessToken: string) {
    return request(app.getHttpServer())
      .get('/auth/profile')
      .auth(accessToken, { type: 'bearer' });
  }

  function logout(accessToken: string, refreshToken: string) {
    return request(app.getHttpServer())
      .post('/auth/logout')
      .auth(accessToken, { type: 'bearer' })
      .send({ refreshToken });
  }

  function logoutAll(accessToken: string) {
    return request(app.getHttpServer())
      .post('/auth/logout-all')
      .auth(accessToken, { type: 'bearer' });
  }

  function tokenPair(response: Response): TokenPair {
    return response.body as TokenPair;
  }

  it('keeps access and refresh credentials separate and preserves the profile', async () => {
    const { email, tokens } = await signUp();
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    const response = await profile(tokens.access_token).expect(200);
    const body = response.body as Omit<AuthenticatedPrincipal, 'sid'>;
    expect(body).toEqual({
      sub: user.id,
      role: 'USER',
      email,
      firstName: 'Test',
      lastName: 'Member',
      iat: body.iat,
      exp: body.exp,
    });
    expect(Number.isSafeInteger(body.iat)).toBe(true);
    expect(body.exp - body.iat).toBe(15 * 60);
    await profile(tokens.refresh_token).expect(401);
    await refresh(tokens.access_token).expect(401);
    await logout(tokens.access_token, tokens.access_token).expect(401);
    await refresh('invalid-token').expect(401);
  });

  it('stores a digest, rotates it once under concurrency, and issues unique credentials', async () => {
    const { email, tokens } = await signUp();
    const original = await prisma.refreshToken.findFirstOrThrow({
      where: { user: { email } },
    });
    expect(original.tokenDigest).toBe(
      createHash('sha256').update(tokens.refresh_token).digest('hex'),
    );

    const responses = await Promise.all([
      refresh(tokens.refresh_token),
      refresh(tokens.refresh_token),
      refresh(tokens.refresh_token),
    ]);
    expect(responses.map(({ status }) => status).sort()).toEqual([
      200, 401, 401,
    ]);
    const winner = responses.find(({ status }) => status === 200)!;
    const rotated = tokenPair(winner);
    expect(rotated.access_token).not.toBe(tokens.access_token);
    expect(rotated.refresh_token).not.toBe(tokens.refresh_token);
    await refresh(tokens.refresh_token).expect(401);
    await profile(rotated.access_token).expect(200);

    const stored = await prisma.refreshToken.findUniqueOrThrow({
      where: { id: original.id },
    });
    expect(stored.tokenDigest).toBe(
      createHash('sha256').update(rotated.refresh_token).digest('hex'),
    );
    expect(stored.revokedAt).toBeNull();
    expect(
      await prisma.refreshToken.count({ where: { userId: stored.userId } }),
    ).toBe(1);
    await refresh(rotated.refresh_token).expect(200);
  });

  it('requires matching account and device credentials for single-session logout', async () => {
    const { email, tokens } = await signUp();
    const { tokens: otherAccount } = await signUp();
    const otherDevice = tokenPair(await signIn(email).expect(200));

    await logout(tokens.access_token, otherAccount.refresh_token).expect(401);
    await logout(tokens.access_token, otherDevice.refresh_token).expect(401);
    await logout(tokens.access_token, tokens.refresh_token).expect(200, {
      message: 'Logged out successfully',
    });

    await profile(tokens.access_token).expect(401);
    await refresh(tokens.refresh_token).expect(401);
    await profile(otherAccount.access_token).expect(200);
    await profile(otherDevice.access_token).expect(200);
  });

  it('revokes the same device when refresh and logout overlap', async () => {
    const { tokens } = await signUp();
    const [rotation] = await Promise.all([
      refresh(tokens.refresh_token),
      logout(tokens.access_token, tokens.refresh_token).expect(200),
    ]);
    expect([200, 401]).toContain(rotation.status);
    if (rotation.status === 200) {
      const rotated = tokenPair(rotation);
      await profile(rotated.access_token).expect(401);
      await refresh(rotated.refresh_token).expect(401);
    }
    await refresh(tokens.refresh_token).expect(401);
  });

  it('lets an authenticated device log out after its refresh credential rotates', async () => {
    const { tokens } = await signUp();
    const rotated = tokenPair(await refresh(tokens.refresh_token).expect(200));

    await logout(tokens.access_token, tokens.refresh_token).expect(200);
    await profile(rotated.access_token).expect(401);
    await refresh(rotated.refresh_token).expect(401);
  });

  it('revokes all of the caller’s devices even when one refreshes concurrently', async () => {
    const { email, tokens } = await signUp();
    const { tokens: otherAccount } = await signUp();
    const otherDevice = tokenPair(await signIn(email).expect(200));
    expect(otherDevice.access_token).not.toBe(tokens.access_token);
    expect(otherDevice.refresh_token).not.toBe(tokens.refresh_token);

    const [rotation, response] = await Promise.all([
      refresh(otherDevice.refresh_token),
      logoutAll(tokens.access_token).expect(200),
    ]);
    expect(response.body).toEqual({
      message: 'Logged out from all devices',
      count: 2,
    });
    expect([200, 401]).toContain(rotation.status);
    if (rotation.status === 200) {
      const rotated = tokenPair(rotation);
      await profile(rotated.access_token).expect(401);
      await refresh(rotated.refresh_token).expect(401);
    }
    await profile(tokens.access_token).expect(401);
    await profile(otherDevice.access_token).expect(401);
    await refresh(tokens.refresh_token).expect(401);
    await refresh(otherDevice.refresh_token).expect(401);
    await profile(otherAccount.access_token).expect(200);
  });

  it('rejects expired sessions and uses current account state for protected requests', async () => {
    const { email, tokens } = await signUp();
    await prisma.refreshToken.updateMany({
      where: { user: { email } },
      data: { expiresAt: new Date(0) },
    });
    await refresh(tokens.refresh_token).expect(401);
    await profile(tokens.access_token).expect(401);

    const active = tokenPair(await signIn(email).expect(200));
    await prisma.user.update({ where: { email }, data: { role: 'MANAGER' } });
    const response = await profile(active.access_token).expect(200);
    expect(response.body).toMatchObject({ role: 'MANAGER' });

    await prisma.user.update({
      where: { email },
      data: { deletedAt: new Date() },
    });
    await signIn(email).expect(401);
    await profile(active.access_token).expect(401);
    await refresh(active.refresh_token).expect(401);
  });
});
