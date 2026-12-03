import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

export interface AuditEntry {
  leagueId?: string;
  actorId: string;
  action: string; // e.g. 'league.role_changed'
  resourceType: string;
  resourceId: string;
  before?: unknown;
  after?: unknown;
}

/** Writes inside the caller's transaction so the audit row commits or rolls back with the change itself. */
@Injectable()
export class AuditService {
  async record(tx: Prisma.TransactionClient, e: AuditEntry): Promise<void> {
    await tx.auditLog.create({
      data: {
        leagueId: e.leagueId,
        actorId: e.actorId,
        action: e.action,
        resourceType: e.resourceType,
        resourceId: e.resourceId,
        before: (e.before ?? undefined) as Prisma.InputJsonValue | undefined,
        after: (e.after ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });
  }
}
