import { HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { User } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { createHash, randomUUID } from 'node:crypto';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { AuditAction } from '../audit-logs/enums/audit-action.enum';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from '../users/users.service';
import { loadAuthKeys } from './auth.config';
import { SignUpDto } from './dto/sign-up.dto';

const JWT_ISSUER = 'workspace-core-api';
const JWT_AUDIENCE = {
  access: 'workspace-core-api:access',
  refresh: 'workspace-core-api:refresh',
};
const ACCESS_TTL_SECONDS = 15 * 60;
const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60;

type TokenUse = keyof typeof JWT_AUDIENCE;
type PublicAuthAction =
  | AuditAction.SIGN_IN
  | AuditAction.SIGN_UP
  | AuditAction.REFRESH_TOKEN;
type UserPrincipal = Pick<User, 'role' | 'email' | 'firstName' | 'lastName'>;
type SessionClaims = {
  sub: string;
  sid: string;
  jti: string;
  token_use: TokenUse;
  iat: number;
  exp: number;
};

export type AuthenticatedPrincipal = UserPrincipal &
  Pick<SessionClaims, 'sub' | 'sid' | 'iat' | 'exp'>;

@Injectable()
export class AuthService {
  private readonly keys: ReturnType<typeof loadAuthKeys>;

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService,
    config: ConfigService,
  ) {
    this.keys = loadAuthKeys(config);
  }

  async signIn(
    email: string,
    password: string,
    userAgent?: string,
    ipAddress?: string,
  ) {
    const user = await this.usersService.findOne(email);

    if (
      !user ||
      user.deletedAt ||
      !(await bcrypt.compare(password, user.password))
    ) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const tokens = await this.createSession(user, userAgent, ipAddress);
    await this.recordAuthSuccess(AuditAction.SIGN_IN, user.id, ipAddress);
    return tokens;
  }

  async signUp(signUpDto: SignUpDto, userAgent?: string, ipAddress?: string) {
    const user = await this.usersService.create(signUpDto);
    const tokens = await this.createSession(user, userAgent, ipAddress);
    await this.recordAuthSuccess(AuditAction.SIGN_UP, user.id, ipAddress);
    return tokens;
  }

  async refreshToken(token: string, userAgent?: string, ipAddress?: string) {
    const { sub, sid } = await this.verifyToken(token, 'refresh');
    const user = await this.prisma.user.findUnique({
      where: { id: sub, deletedAt: null },
      select: {
        id: true,
        role: true,
        email: true,
        firstName: true,
        lastName: true,
      },
    });

    if (!user) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const { tokens, expiresAt } = await this.issueTokens(user, sid);
    // Replacing the digest in one conditional update makes a refresh token single-use.
    const { count } = await this.prisma.refreshToken.updateMany({
      where: {
        id: sid,
        userId: sub,
        tokenDigest: this.digestToken(token),
        revokedAt: null,
        expiresAt: { gt: new Date() },
        user: { deletedAt: null },
      },
      data: {
        tokenDigest: this.digestToken(tokens.refresh_token),
        expiresAt,
        userAgent,
        ipAddress,
      },
    });

    if (count !== 1) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    await this.recordAuthSuccess(AuditAction.REFRESH_TOKEN, user.id, ipAddress);
    return tokens;
  }

  async logout(principal: AuthenticatedPrincipal, refreshToken: string) {
    const { sub, sid } = await this.verifyToken(refreshToken, 'refresh');
    if (sub !== principal.sub || sid !== principal.sid) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    // The stable session ID lets logout revoke the device even during rotation.
    const { count } = await this.prisma.refreshToken.updateMany({
      where: { id: sid, userId: sub, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    return {
      message: count === 1 ? 'Logged out successfully' : 'Already logged out',
    };
  }

  async logoutAll(userId: string) {
    const now = new Date();
    const { count } = await this.prisma.refreshToken.updateMany({
      where: { userId, revokedAt: null, expiresAt: { gt: now } },
      data: { revokedAt: now },
    });

    return { message: 'Logged out from all devices', count };
  }

  async authenticateAccessToken(
    token: string,
  ): Promise<AuthenticatedPrincipal> {
    const { sub, sid, iat, exp } = await this.verifyToken(token, 'access');
    const user = await this.prisma.user.findUnique({
      where: {
        id: sub,
        deletedAt: null,
        refreshTokens: {
          some: {
            id: sid,
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
        },
      },
      select: { role: true, email: true, firstName: true, lastName: true },
    });

    if (!user) {
      throw new UnauthorizedException();
    }

    return { sub, sid, iat, exp, ...user };
  }

  private recordAuthSuccess(
    action: PublicAuthAction,
    userId: string,
    ipAddress?: string,
  ) {
    return this.auditLogs.recordAutomatic({
      action,
      userId,
      ipAddress,
      meta: {
        outcome: 'success',
        httpStatus:
          action === AuditAction.SIGN_UP ? HttpStatus.CREATED : HttpStatus.OK,
      },
    });
  }

  private async createSession(
    user: User,
    userAgent?: string,
    ipAddress?: string,
  ) {
    const id = randomUUID();
    const { tokens, expiresAt } = await this.issueTokens(user, id);

    await this.prisma.refreshToken.create({
      data: {
        id,
        userId: user.id,
        tokenDigest: this.digestToken(tokens.refresh_token),
        expiresAt,
        userAgent,
        ipAddress,
      },
    });

    return tokens;
  }

  private async issueTokens(user: UserPrincipal & { id: string }, sid: string) {
    const { id, role, email, firstName, lastName } = user;
    const iat = Math.floor(Date.now() / 1000);
    const [access_token, refresh_token] = await Promise.all([
      this.signToken(
        { sub: id, sid, iat, role, email, firstName, lastName },
        'access',
        ACCESS_TTL_SECONDS,
      ),
      this.signToken({ sub: id, sid, iat }, 'refresh', REFRESH_TTL_SECONDS),
    ]);

    return {
      tokens: { access_token, refresh_token },
      expiresAt: new Date((iat + REFRESH_TTL_SECONDS) * 1000),
    };
  }

  private signToken(
    claims: Pick<SessionClaims, 'sub' | 'sid' | 'iat'> & Partial<UserPrincipal>,
    use: TokenUse,
    expiresIn: number,
  ) {
    return this.jwtService.signAsync(
      { ...claims, token_use: use },
      {
        secret: this.keys[use],
        algorithm: 'HS256',
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE[use],
        jwtid: randomUUID(),
        expiresIn,
      },
    );
  }

  private async verifyToken(
    token: string,
    use: TokenUse,
  ): Promise<SessionClaims> {
    let claims: SessionClaims;
    try {
      claims = await this.jwtService.verifyAsync<SessionClaims>(token, {
        secret: this.keys[use],
        algorithms: ['HS256'],
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE[use],
      });
    } catch {
      throw new UnauthorizedException(`Invalid ${use} token`);
    }

    if (
      claims.token_use !== use ||
      typeof claims.sub !== 'string' ||
      !claims.sub ||
      typeof claims.sid !== 'string' ||
      !claims.sid ||
      typeof claims.jti !== 'string' ||
      !claims.jti ||
      !Number.isSafeInteger(claims.iat) ||
      !Number.isSafeInteger(claims.exp)
    ) {
      throw new UnauthorizedException(`Invalid ${use} token`);
    }

    return claims;
  }

  private digestToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
