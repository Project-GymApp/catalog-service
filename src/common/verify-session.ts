import { isUUID } from 'class-validator';
import type { Request } from 'express';
import { type JWTPayload, jwtVerify } from 'jose';
import type { Keys } from '../security/keys.service';
import { ApiError } from './errors/api-error';

export async function verifySession(keys: Keys, req: Request): Promise<{ token: string; tenantId: string; payload: JWTPayload }> {
  const token = /^Bearer ([A-Za-z0-9._-]+)$/.exec(req.header('authorization') ?? '')?.[1];
  if (!token) throw ApiError.unauthorized();
  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(token, keys.jwks, {
      algorithms: ['RS256'],
      issuer: 'virtue-auth',
      clockTolerance: 30,
      requiredClaims: ['exp'],
    }));
  } catch {
    throw ApiError.unauthorized();
  }
  const { tenant, token_use: tokenUse } = payload;
  if (tokenUse !== undefined || typeof tenant !== 'string' || !isUUID(tenant, 'loose')) throw ApiError.unauthorized();
  return { token, tenantId: tenant.toLowerCase(), payload };
}
