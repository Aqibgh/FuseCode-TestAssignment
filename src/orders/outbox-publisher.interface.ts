import { OutboxEvent } from './outbox.entity';

export interface OutboxPublisher {
  publish(event: OutboxEvent): Promise<void>;
}

export const OUTBOX_PUBLISHER = 'OUTBOX_PUBLISHER';
