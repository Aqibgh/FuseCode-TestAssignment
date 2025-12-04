import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { OrdersModule } from './orders/orders.module';
import { Order } from './orders/order.entity';
import { OutboxEvent } from './orders/outbox.entity';
import { IdempotencyKey } from './orders/idempotency-key.entity';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRoot({
      type: (process.env.DB_TYPE as 'postgres') || 'postgres',
      host: process.env.DB_HOST || 'localhost',
      port: Number(process.env.DB_PORT) || 5432,
      username: process.env.DB_USERNAME || 'orders',
      password: process.env.DB_PASSWORD || 'orders',
      database: process.env.DB_DATABASE || 'orders',
      entities: [Order, OutboxEvent, IdempotencyKey],
      synchronize: true,
      dropSchema: process.env.NODE_ENV === 'test',
    }),
    OrdersModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
