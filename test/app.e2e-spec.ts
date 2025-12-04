import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/shared/http-exception.filter';

describe('Orders API (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.DB_PATH = ':memory:';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();

    dataSource = app.get(DataSource);
  });

  afterAll(async () => {
    if (dataSource && dataSource.isInitialized) {
      await dataSource.destroy();
    }
    await app.close();
  });

  const tenantId = 'tenant-a';

  const createDraft = async (
    idempotencyKey: string,
    body: any = {},
    tenant: string = tenantId,
  ) => {
    const res = await request(app.getHttpServer())
      .post('/orders')
      .set('X-Tenant-Id', tenant)
      .set('Idempotency-Key', idempotencyKey)
      .send(body)
      .expect(201);
    return res.body as { id: string; version: number };
  };

  it('Idempotency: same key + same body replays same order id', async () => {
    const key = 'idem-1';
    const body = { foo: 'bar' };

    const first = await createDraft(key, body);
    const second = await createDraft(key, body);

    expect(second.id).toBe(first.id);
    expect(second.version).toBe(first.version);
  });

  it('Idempotency: same key + different body returns 409 conflict', async () => {
    const key = 'idem-2';

    await createDraft(key, { foo: 'one' });

    const res = await request(app.getHttpServer())
      .post('/orders')
      .set('X-Tenant-Id', tenantId)
      .set('Idempotency-Key', key)
      .send({ foo: 'two' })
      .expect(409);

    expect(res.body.code).toBe('conflict');
  });

  it('Optimistic locking: confirm succeeds with correct If-Match and bumps version', async () => {
    const { id, version } = await createDraft('optimistic-1');

    const res = await request(app.getHttpServer())
      .patch(`/orders/${id}/confirm`)
      .set('X-Tenant-Id', tenantId)
      .set('If-Match', `"${version}"`)
      .send({ totalCents: 1234 })
      .expect(200);

    expect(res.body.status).toBe('confirmed');
    expect(res.body.version).toBeGreaterThan(version);
    expect(res.body.totalCents).toBe(1234);
  });

  it('Optimistic locking: stale If-Match yields 409 conflict', async () => {
    const { id, version } = await createDraft('optimistic-2');

    // First, confirm with correct version
    await request(app.getHttpServer())
      .patch(`/orders/${id}/confirm`)
      .set('X-Tenant-Id', tenantId)
      .set('If-Match', `"${version}"`)
      .send({ totalCents: 500 })
      .expect(200);

    // Then try again with the stale version
    const res = await request(app.getHttpServer())
      .patch(`/orders/${id}/confirm`)
      .set('X-Tenant-Id', tenantId)
      .set('If-Match', `"${version}"`)
      .send({ totalCents: 600 })
      .expect(409);

    expect(res.body.code).toBe('conflict');
    expect(res.body.message).toContain('stale version');
  });

  it('Close + outbox: closing confirmed order writes exactly one outbox row', async () => {
    const { id, version } = await createDraft('close-1');

    await request(app.getHttpServer())
      .patch(`/orders/${id}/confirm`)
      .set('X-Tenant-Id', tenantId)
      .set('If-Match', `"${version}"`)
      .send({ totalCents: 999 })
      .expect(200);

    const closeRes = await request(app.getHttpServer())
      .post(`/orders/${id}/close`)
      .set('X-Tenant-Id', tenantId)
      .expect(200);

    expect(closeRes.body.status).toBe('closed');

    const outboxRows = await dataSource.query(
      'SELECT * FROM outbox WHERE order_id = $1 AND tenant_id = $2',
      [id, tenantId],
    );
    expect(outboxRows).toHaveLength(1);
    expect(outboxRows[0].event_type).toBe('orders.closed');
  });

  it('Pagination: limit and cursor yield stable pages without duplicates', async () => {
    const paginationTenant = 'tenant-pagination';

    const createdIds: string[] = [];
    for (let i = 0; i < 15; i += 1) {
      const { id } = await createDraft(`page-${i}`, {}, paginationTenant);
      createdIds.push(id);
    }

    const firstRes = await request(app.getHttpServer())
      .get('/orders')
      .set('X-Tenant-Id', paginationTenant)
      .query({ limit: 10 })
      .expect(200);

    expect(firstRes.body.items).toHaveLength(10);
    expect(firstRes.body.nextCursor).toBeDefined();

    const secondRes = await request(app.getHttpServer())
      .get('/orders')
      .set('X-Tenant-Id', paginationTenant)
      .query({ limit: 10, cursor: firstRes.body.nextCursor })
      .expect(200);

    expect(secondRes.body.items).toHaveLength(5);

    const allIds = [
      ...firstRes.body.items.map((i: any) => i.id),
      ...secondRes.body.items.map((i: any) => i.id),
    ];
    const uniqueIds = new Set(allIds);
    expect(uniqueIds.size).toBe(allIds.length);
  }, 15000);
});
