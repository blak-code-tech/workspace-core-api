import { Test } from '@nestjs/testing';
import { PlatformRole, type Prisma } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from './users.service';

describe('UsersService account creation', () => {
  it('persists only signup fields and assigns the ordinary platform role', async () => {
    const user = {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn<Promise<void>, [Prisma.UserCreateArgs]>(),
    };
    const module = await Test.createTestingModule({
      providers: [UsersService, { provide: PrismaService, useValue: { user } }],
    }).compile();

    try {
      const signup = {
        firstName: 'First',
        lastName: 'User',
        email: 'signup@example.test',
        password: 'fixture-passphrase',
        id: 'client-chosen-id',
        role: PlatformRole.ADMIN,
        deletedAt: new Date(),
      };

      await module.get(UsersService).create(signup);

      expect(user.create).toHaveBeenCalledTimes(1);
      const [{ data }] = user.create.mock.calls[0];
      expect(data).toStrictEqual({
        firstName: signup.firstName,
        lastName: signup.lastName,
        email: signup.email,
        password: data.password,
        role: PlatformRole.USER,
      });
      expect(data.password).not.toBe(signup.password);
      await expect(
        bcrypt.compare(signup.password, data.password),
      ).resolves.toBe(true);
    } finally {
      await module.close();
    }
  });
});
