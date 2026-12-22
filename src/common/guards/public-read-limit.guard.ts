import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import type { AppConfig } from '../../config/app-config';
import { ApiError } from '../errors/api-error';
import { SourceLimit } from '../source-limit';

@Injectable()
export class PublicReadLimitGuard implements CanActivate {
  private readonly limit: SourceLimit;

  constructor(config: ConfigService<AppConfig, true>) {
    this.limit = new SourceLimit(config.get('PUBLIC_READS_PER_SOURCE_HOUR', { infer: true }));
  }

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const res = http.getResponse<Response>();
    res.setHeader('Cache-Control', 'no-store');
    const wait = this.limit.retryAfterSeconds(http.getRequest<Request>().ip ?? 'unknown');
    if (wait === null) return true;
    res.setHeader('Retry-After', String(wait));
    throw new ApiError(429, 'rate-limited', 'Too many requests', 'Try again later.');
  }
}
