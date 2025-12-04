import { ApiProperty } from '@nestjs/swagger';
import type { OrderStatus } from '../order.entity';

export class OrderResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  tenantId!: string;

  @ApiProperty({ enum: ['draft', 'confirmed', 'closed'] })
  status!: OrderStatus;

  @ApiProperty()
  version!: number;

  @ApiProperty()
  createdAt!: string;

  @ApiProperty({ required: false, nullable: true })
  totalCents?: number | null;
}

export class PagedOrdersResponseDto {
  @ApiProperty({ type: () => [OrderResponseDto] })
  items!: OrderResponseDto[];

  @ApiProperty({ required: false, nullable: true })
  nextCursor?: string | null;
}
