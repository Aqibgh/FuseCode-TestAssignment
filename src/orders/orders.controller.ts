import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  HttpCode,
} from '@nestjs/common';
import { ApiHeader, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { OrdersService } from './orders.service';
import { ConfirmOrderDto } from './dto/confirm-order.dto';
import {
  OrderResponseDto,
  PagedOrdersResponseDto,
} from './dto/order-response.dto';
import { Order } from './order.entity';

@ApiTags('orders')
@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  private toDto(order: Order): OrderResponseDto {
    return {
      id: order.id,
      tenantId: order.tenantId,
      status: order.status,
      version: order.version,
      createdAt: order.createdAt.toISOString(),
      totalCents: order.totalCents,
    };
  }

  @Post()
  @ApiHeader({ name: 'X-Tenant-Id', required: true })
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiResponse({ status: 201, type: OrderResponseDto })
  async create(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('idempotency-key') key: string,
    @Body() body: unknown,
  ): Promise<OrderResponseDto> {
    const order = await this.ordersService.createDraft(tenantId, key, body);
    return this.toDto(order);
  }

  @Patch(':id/confirm')
  @ApiHeader({ name: 'X-Tenant-Id', required: true })
  @ApiHeader({
    name: 'If-Match',
    required: true,
    description: 'Expected version',
  })
  @ApiResponse({ status: 200, type: OrderResponseDto })
  async confirm(
    @Headers('x-tenant-id') tenantId: string,
    @Headers('if-match') ifMatch: string,
    @Param('id') id: string,
    @Body() dto: ConfirmOrderDto,
  ): Promise<OrderResponseDto> {
    const raw = (ifMatch || '').replace(/"/g, '');
    const expectedVersion = Number.parseInt(raw, 10);
    if (Number.isNaN(expectedVersion)) {
      throw new BadRequestException('Invalid If-Match header');
    }
    const order = await this.ordersService.confirm(
      tenantId,
      id,
      expectedVersion,
      dto,
    );
    return this.toDto(order);
  }

  @Post(':id/close')
  @HttpCode(200)
  @ApiHeader({ name: 'X-Tenant-Id', required: true })
  @ApiResponse({ status: 200, type: OrderResponseDto })
  async close(
    @Headers('x-tenant-id') tenantId: string,
    @Param('id') id: string,
  ): Promise<OrderResponseDto> {
    const order = await this.ordersService.close(tenantId, id);
    return this.toDto(order);
  }

  @Get()
  @ApiHeader({ name: 'X-Tenant-Id', required: true })
  @ApiQuery({ name: 'limit', required: false })
  @ApiQuery({ name: 'cursor', required: false })
  @ApiResponse({ status: 200, type: PagedOrdersResponseDto })
  async list(
    @Headers('x-tenant-id') tenantId: string,
    @Query('limit', new ParseIntPipe({ optional: true })) limit = 10,
    @Query('cursor') cursor?: string,
  ): Promise<PagedOrdersResponseDto> {
    const { items, nextCursor } = await this.ordersService.list(
      tenantId,
      limit,
      cursor,
    );
    return {
      items: items.map((o) => this.toDto(o)),
      nextCursor,
    };
  }
}
