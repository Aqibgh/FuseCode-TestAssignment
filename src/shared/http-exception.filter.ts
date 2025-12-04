import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Response } from 'express';

interface ErrorBody {
  code: string;
  message: string;
  details?: unknown;
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    let status: HttpStatus = HttpStatus.INTERNAL_SERVER_ERROR;
    let body: ErrorBody;

    if (exception instanceof HttpException) {
      status = exception.getStatus() as HttpStatus;
      const responseBody = exception.getResponse() as
        | string
        | { message?: string | string[]; error?: string; details?: unknown };

      const messageBase =
        typeof responseBody === 'string'
          ? responseBody
          : Array.isArray(responseBody.message)
            ? responseBody.message.join(', ')
            : responseBody.message || responseBody.error || 'Unexpected error';

      const message = messageBase;

      body = {
        code: this.mapStatusToCode(status),
        message,
        details:
          typeof responseBody === 'string' ? undefined : responseBody.details,
      };
    } else {
      body = {
        code: 'internal_error',
        message: 'Internal server error',
      };
    }

    response.status(status).json(body);
  }

  private mapStatusToCode(status: HttpStatus): string {
    switch (status) {
      case HttpStatus.BAD_REQUEST:
        return 'bad_request';
      case HttpStatus.UNAUTHORIZED:
        return 'unauthorized';
      case HttpStatus.FORBIDDEN:
        return 'forbidden';
      case HttpStatus.NOT_FOUND:
        return 'not_found';
      case HttpStatus.CONFLICT:
        return 'conflict';
      default:
        return 'internal_error';
    }
  }
}
