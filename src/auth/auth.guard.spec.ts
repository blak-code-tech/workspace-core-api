import { type ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';

describe('AuthGuard', () => {
  const authenticateAccessToken = jest.fn();
  let guard: AuthGuard;
  let isPublic: jest.SpyInstance;

  beforeEach(async () => {
    authenticateAccessToken.mockReset();
    const module = await Test.createTestingModule({
      providers: [
        AuthGuard,
        { provide: AuthService, useValue: { authenticateAccessToken } },
      ],
    }).compile();
    guard = module.get(AuthGuard);
    isPublic = jest.spyOn(module.get(Reflector), 'getAllAndOverride');
  });

  function createContext(authorization?: string) {
    const request = { headers: { authorization }, user: undefined };
    const context = {
      getHandler: () => createContext,
      getClass: () => AuthGuard,
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    return { context, request };
  }

  it('lets explicitly public handlers run without a bearer credential', async () => {
    isPublic.mockReturnValue(true);
    await expect(guard.canActivate(createContext().context)).resolves.toBe(
      true,
    );
    expect(authenticateAccessToken).not.toHaveBeenCalled();
  });

  it.each([undefined, 'Basic value', 'Bearer', 'Bearer first second'])(
    'rejects invalid authorization header %s',
    async (header) => {
      await expect(
        guard.canActivate(createContext(header).context),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      expect(authenticateAccessToken).not.toHaveBeenCalled();
    },
  );

  it('attaches the authenticated principal for protected handlers', async () => {
    const principal = { sub: 'member-id' };
    authenticateAccessToken.mockResolvedValue(principal);
    const { context, request } = createContext('bearer access-credential');

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(authenticateAccessToken).toHaveBeenCalledWith('access-credential');
    expect(request.user).toBe(principal);
  });
});
