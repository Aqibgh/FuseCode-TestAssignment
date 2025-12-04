import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Order } from './order.entity';
import { OutboxEvent } from './outbox.entity';
import { IdempotencyKey } from './idempotency-key.entity';
import { OrdersService } from './orders.service';
import { OrdersController } from './orders.controller';

@Module({
  imports: [TypeOrmModule.forFeature([Order, OutboxEvent, IdempotencyKey])],
  controllers: [OrdersController],
  providers: [OrdersService],
})
export class OrdersModule {}
