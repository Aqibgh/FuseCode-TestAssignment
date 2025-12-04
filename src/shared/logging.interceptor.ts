import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const now = Date.now();
    const http = context.switchToHttp();
    const req = http.getRequest<Request & { correlationId?: string }>();

    const { method, url } = req as any;
    const correlationId = (req as any).correlationId as string | undefined;

    return next.handle().pipe(
      tap(() => {
        const res = http.getResponse<Response>();
        const statusCode = (res as any).statusCode;
        const durationMs = Date.now() - now;

        this.logger.log(
          JSON.stringify({
            type: 'http_request',
            method,
            url,
            statusCode,
            durationMs,
            correlationId,
          }),
        );
      }),
    );
  }
}
