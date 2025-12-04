import { randomUUID } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

export function correlationMiddleware(
  req: Request & { correlationId?: string },
  res: Response,
  next: NextFunction,
): void {
  const headerId =
    req.header('x-correlation-id') || req.header('X-Correlation-Id');
  const correlationId = headerId || randomUUID();

  req.correlationId = correlationId;
  res.setHeader('X-Correlation-Id', correlationId);

  next();
}
