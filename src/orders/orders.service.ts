import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, MoreThan, Repository } from 'typeorm';
import { Order, OrderStatus } from './order.entity';
import { OutboxEvent } from './outbox.entity';
import { IdempotencyKey } from './idempotency-key.entity';
import { ConfirmOrderDto } from './dto/confirm-order.dto';

interface ListResult {
  items: Order[];
  nextCursor: string | null;
}

interface Cursor {
  ts: string;
  id: string;
}

@Injectable()
export class OrdersService {
  constructor(
    @InjectRepository(Order) private readonly ordersRepo: Repository<Order>,
    @InjectRepository(OutboxEvent)
    private readonly outboxRepo: Repository<OutboxEvent>,
    @InjectRepository(IdempotencyKey)
    private readonly idempotencyRepo: Repository<IdempotencyKey>,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  async createDraft(
    tenantId: string,
    idempotencyKey: string,
    body: unknown,
  ): Promise<Order> {
    if (!tenantId) {
      throw new BadRequestException('X-Tenant-Id header is required');
    }
    if (!idempotencyKey) {
      throw new BadRequestException('Idempotency-Key header is required');
    }

    return await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(IdempotencyKey);
      const ordersRepo = manager.getRepository(Order);

      const existing = await repo.findOne({
        where: {
          tenantId,
          key: idempotencyKey,
          createdAt: MoreThan(new Date(Date.now() - 60 * 60 * 1000)),
        },
      });

      if (existing) {
        const stored = existing.responseJson as { id: string; body: unknown };

        const currentBodyJson = JSON.stringify(body ?? {});
        const storedBodyJson = JSON.stringify(stored.body ?? {});

        if (currentBodyJson !== storedBodyJson) {
          throw new ConflictException(
            'Idempotency key already used with a different request body',
          );
        }

        const order = await ordersRepo.findOne({
          where: { id: stored.id, tenantId },
        });
        if (!order) {
          throw new ConflictException(
            'Idempotent response no longer available',
          );
        }
        return order;
      }

      const order = ordersRepo.create({
        tenantId,
        status: 'draft' satisfies OrderStatus,
        totalCents: null,
      });
      await ordersRepo.save(order);

      const key = repo.create({
        tenantId,
        key: idempotencyKey,
        responseJson: { id: order.id, body },
      });
      await repo.save(key);

      return order;
    });
  }

  async confirm(
    tenantId: string,
    id: string,
    expectedVersion: number,
    dto: ConfirmOrderDto,
  ): Promise<Order> {
    const order = await this.ordersRepo.findOne({
      where: { id, tenantId },
    });
    if (!order) {
      throw new NotFoundException('Order not found');
    }
    if (order.version !== expectedVersion) {
      throw new ConflictException('stale version');
    }
    if (order.status !== 'draft') {
      throw new ConflictException('Only draft orders can be confirmed');
    }

    order.status = 'confirmed';
    order.totalCents = dto.totalCents;
    return this.ordersRepo.save(order);
  }

  async close(tenantId: string, id: string): Promise<Order> {
    return await this.dataSource.transaction(async (manager) => {
      const ordersRepo = manager.getRepository(Order);
      const outboxRepo = manager.getRepository(OutboxEvent);

      const order = await ordersRepo.findOne({ where: { id, tenantId } });
      if (!order) {
        throw new NotFoundException('Order not found');
      }
      if (order.status !== 'confirmed') {
        throw new ConflictException('Only confirmed orders can be closed');
      }

      order.status = 'closed';
      const saved = await ordersRepo.save(order);

      const payload = {
        orderId: saved.id,
        tenantId: saved.tenantId,
        totalCents: saved.totalCents,
        closedAt: saved.updatedAt?.toISOString?.() ?? new Date().toISOString(),
      };

      const event = outboxRepo.create({
        eventType: 'orders.closed',
        orderId: saved.id,
        tenantId: saved.tenantId,
        payload,
        publishedAt: null,
      });
      await outboxRepo.save(event);

      return saved;
    });
  }

  async list(
    tenantId: string,
    limit: number,
    cursor?: string,
  ): Promise<ListResult> {
    if (!tenantId) {
      throw new BadRequestException('X-Tenant-Id header is required');
    }

    let parsedCursor: Cursor | null = null;
    if (cursor) {
      try {
        const decoded = Buffer.from(cursor, 'base64').toString('utf8');
        const cur = JSON.parse(decoded) as Cursor;
        if (cur && typeof cur.ts === 'string' && typeof cur.id === 'string') {
          parsedCursor = cur;
        }
      } catch {
        parsedCursor = null;
      }
    }

    const qb = this.ordersRepo
      .createQueryBuilder('o')
      .where('o.tenant_id = :tenantId', { tenantId })
      .orderBy('o.created_at', 'DESC')
      .addOrderBy('o.id', 'DESC')
      .take(limit);

    if (parsedCursor) {
      qb.andWhere(
        '(o.created_at < :ts OR (o.created_at = :ts AND o.id < :id))',
        {
          ts: new Date(parsedCursor.ts),
          id: parsedCursor.id,
        },
      );
    }

    const items = await qb.getMany();

    let nextCursor: string | null = null;
    if (items.length === limit) {
      const last = items[items.length - 1];
      const cursorObj: Cursor = {
        ts: last.createdAt.toISOString(),
        id: last.id,
      };
      nextCursor = Buffer.from(JSON.stringify(cursorObj), 'utf8').toString(
        'base64',
      );
    }

    return { items, nextCursor };
  }
}
