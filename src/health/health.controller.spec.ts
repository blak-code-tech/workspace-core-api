import { ServiceUnavailableException } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service';
import { HealthController } from './health.controller';
import { HealthModule } from './health.module';

describe('HealthController', () => {
  let module: TestingModule;
  let controller: HealthController;
  const query = jest.fn();

  beforeEach(async () => {
    query.mockReset();
    module = await Test.createTestingModule({ imports: [HealthModule] })
      .overrideProvider(PrismaService)
      .useValue({ $queryRaw: query })
      .compile();
    controller = module.get(HealthController);
  });

  afterEach(async () => {
    jest.useRealTimers();
    await module.close();
  });

  it('reports liveness without querying PostgreSQL', async () => {
    await expect(controller.liveness()).resolves.toEqual({
      status: 'ok',
      info: { process: { status: 'up' } },
      error: {},
      details: { process: { status: 'up' } },
    });
    expect(query).not.toHaveBeenCalled();
  });

  it('uses a read-only query for readiness and the legacy route', async () => {
    query.mockResolvedValue([{ '?column?': 1 }]);

    const expected = {
      status: 'ok',
      info: { database: { status: 'up' } },
      error: {},
      details: { database: { status: 'up' } },
    };
    await expect(controller.readiness()).resolves.toEqual(expected);
    await expect(controller.check()).resolves.toEqual(expected);
    expect(query.mock.calls).toEqual([[['SELECT 1']], [['SELECT 1']]]);
  });

  it('returns 503 and a generic result when PostgreSQL rejects the probe', async () => {
    query.mockRejectedValue(new Error('private connection details'));

    const readiness = controller.readiness().catch((error: unknown) => {
      expect(error).toBeInstanceOf(ServiceUnavailableException);
      const unavailable = error as ServiceUnavailableException;
      expect(unavailable.getStatus()).toBe(503);
      return unavailable.getResponse();
    });
    await expect(readiness).resolves.toStrictEqual({
      status: 'error',
      info: {},
      error: { database: { status: 'down' } },
      details: { database: { status: 'down' } },
    });
    await expect(controller.liveness()).resolves.toMatchObject({
      status: 'ok',
    });
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('times out stalled probes, shares the pending query, and retries after it settles', async () => {
    jest.useFakeTimers();
    let finishQuery!: () => void;
    query.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishQuery = resolve;
        }),
    );
    query.mockResolvedValue([]);

    const readiness = expect(controller.readiness()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await jest.advanceTimersByTimeAsync(1_000);
    await readiness;

    const legacy = expect(controller.check()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await jest.advanceTimersByTimeAsync(1_000);
    await legacy;
    expect(query).toHaveBeenCalledTimes(1);

    finishQuery();
    await jest.advanceTimersByTimeAsync(0);
    await expect(controller.readiness()).resolves.toMatchObject({
      status: 'ok',
    });
    expect(query).toHaveBeenCalledTimes(2);
  });
});
