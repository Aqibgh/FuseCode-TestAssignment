import { Injectable, Logger } from '@nestjs/common';
import { OutboxEvent } from './outbox.entity';
import { OutboxPublisher } from './outbox-publisher.interface';

@Injectable()
export class NoopOutboxPublisher implements OutboxPublisher {
  private readonly logger = new Logger(NoopOutboxPublisher.name);

  publish(event: OutboxEvent): Promise<void> {
    this.logger.log(
      JSON.stringify({
        type: 'outbox.enqueue',
        eventType: event.eventType,
        orderId: event.orderId,
        tenantId: event.tenantId,
        createdAt: event.createdAt,
      }),
    );
    return Promise.resolve();
  }
}
