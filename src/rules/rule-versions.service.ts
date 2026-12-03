import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { isUniqueViolation, lockLeague } from '../common/prisma-errors';
import { ConflictError, NotFoundError } from '../domain/errors';
import { DEFAULT_RULE_CONFIG } from '../domain/rules/defaults';
import { canonicalize, resolveRuleConfig, snapshotHash, validateOverride } from '../domain/rules/resolve';
import { RuleConfig } from '../domain/rules/schema';
import { PrismaService } from '../prisma/prisma.service';

const json = (v: unknown) => v as Prisma.InputJsonValue;

@Injectable()
export class RuleVersionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /**
   * The active global configuration. Seeds version 1 from code defaults the first time (idempotent;
   * concurrent first calls race on UNIQUE(version) and the loser just re-reads).
   */
  async getActiveGlobal(client: Prisma.TransactionClient | PrismaService = this.prisma): Promise<{ version: number; config: RuleConfig }> {
    const found = await client.globalRuleConfiguration.findFirst({ where: { isActive: true }, orderBy: { version: 'desc' } });
    if (found) return { version: found.version, config: resolveRuleConfig(found.snapshot as RuleConfig) };
    try {
      // own transaction-free insert; if we are inside a tx a unique clash would abort it, so seed via the root client
      await this.prisma.globalRuleConfiguration.create({
        data: { version: 1, snapshot: json(DEFAULT_RULE_CONFIG), snapshotHash: snapshotHash(DEFAULT_RULE_CONFIG), isActive: true },
      });
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
    }
    const seeded = await client.globalRuleConfiguration.findFirst({ where: { isActive: true }, orderBy: { version: 'desc' } });
    if (!seeded) throw new ConflictError('GLOBAL_RULES_MISSING', 'No active global rule configuration');
    return { version: seeded.version, config: resolveRuleConfig(seeded.snapshot as RuleConfig) };
  }

  /** Pure preview: nothing is persisted. Throws RULE_CONFIG_INVALID (422) with per-field issues. */
  async preview(overrides: unknown) {
    const g = await this.getActiveGlobal();
    const resolved = resolveRuleConfig(g.config, overrides);
    return { globalVersion: g.version, resolved, snapshotHash: snapshotHash(resolved) };
  }

  /** Publish = append an immutable override row + an immutable resolved version row, atomically. */
  async publish(leagueId: string, actorId: string, overrides: unknown) {
    const validOverride = validateOverride(overrides);
    return this.prisma.$transaction(async (tx) => {
      await lockLeague(tx, leagueId); // serialises version numbering per league
      const g = await this.getActiveGlobal(tx);
      const resolved = resolveRuleConfig(g.config, validOverride);
      const hash = snapshotHash(resolved);

      const last = await tx.ruleConfigurationVersion.findFirst({ where: { leagueId }, orderBy: { version: 'desc' } });
      if (last && last.snapshotHash === hash && last.globalVersion === g.version) {
        throw new ConflictError('NO_CHANGE', 'These overrides resolve to the current rules; nothing to publish', { version: last.version });
      }
      const lastOverride = await tx.leagueRuleOverride.findFirst({ where: { leagueId }, orderBy: { version: 'desc' } });
      const hasOverride = Object.keys(validOverride).length > 0;
      const override = hasOverride
        ? await tx.leagueRuleOverride.create({ data: { leagueId, version: (lastOverride?.version ?? 0) + 1, overrides: json(validOverride), createdById: actorId } })
        : null;
      const version = await tx.ruleConfigurationVersion.create({
        data: {
          leagueId,
          version: (last?.version ?? 0) + 1,
          globalVersion: g.version,
          overrideVersion: override?.version ?? null,
          resolved: json(resolved),
          snapshotHash: hash,
          createdById: actorId,
        },
      });
      await this.audit.record(tx, {
        leagueId,
        actorId,
        action: 'rules.published',
        resourceType: 'RuleConfigurationVersion',
        resourceId: version.id,
        before: last ? { version: last.version, snapshotHash: last.snapshotHash } : undefined,
        after: { version: version.version, snapshotHash: hash, overrides: validOverride },
      });
      return this.view(version, validOverride);
    });
  }

  /** Called when a league is activated: guarantees a version exists, using plain global defaults. */
  async ensureInitialVersion(tx: Prisma.TransactionClient, leagueId: string, actorId: string): Promise<void> {
    const existing = await tx.ruleConfigurationVersion.findFirst({ where: { leagueId }, select: { id: true } });
    if (existing) return;
    const g = await this.getActiveGlobal(tx);
    const v = await tx.ruleConfigurationVersion.create({
      data: { leagueId, version: 1, globalVersion: g.version, resolved: json(g.config), snapshotHash: snapshotHash(g.config), createdById: actorId },
    });
    await this.audit.record(tx, { leagueId, actorId, action: 'rules.published', resourceType: 'RuleConfigurationVersion', resourceId: v.id, after: { version: 1, defaults: true } });
  }

  async current(leagueId: string) {
    const v = await this.prisma.ruleConfigurationVersion.findFirst({ where: { leagueId }, orderBy: { version: 'desc' } });
    if (!v) {
      const g = await this.getActiveGlobal();
      return { version: 0, published: false, globalVersion: g.version, resolved: g.config, snapshotHash: snapshotHash(g.config), overrides: {} };
    }
    return this.withOverride(v);
  }

  async list(leagueId: string) {
    const rows = await this.prisma.ruleConfigurationVersion.findMany({ where: { leagueId }, orderBy: { version: 'desc' }, select: { id: true, version: true, globalVersion: true, overrideVersion: true, snapshotHash: true, createdAt: true, createdById: true } });
    return rows;
  }

  async getVersion(leagueId: string, versionId: string) {
    const v = await this.prisma.ruleConfigurationVersion.findFirst({ where: { id: versionId, leagueId } });
    if (!v) throw new NotFoundError('RULE_VERSION_NOT_FOUND', 'Rule version not found');
    return this.withOverride(v);
  }

  /** Does stored data still hash to what was recorded? Cheap tamper/corruption check for reproducibility. */
  verifyIntegrity(v: { resolved: unknown; snapshotHash: string }): boolean {
    return snapshotHash(v.resolved as RuleConfig) === v.snapshotHash;
  }

  private async withOverride(v: { leagueId: string; overrideVersion: number | null } & Parameters<RuleVersionsService['view']>[0]) {
    const o = v.overrideVersion === null ? null : await this.prisma.leagueRuleOverride.findUnique({ where: { leagueId_version: { leagueId: v.leagueId, version: v.overrideVersion } } });
    return this.view(v, (o?.overrides ?? {}) as object);
  }

  private view(v: { id: string; version: number; globalVersion: number; overrideVersion: number | null; resolved: unknown; snapshotHash: string; createdAt: Date }, overrides: object) {
    return {
      id: v.id,
      version: v.version,
      published: true,
      globalVersion: v.globalVersion,
      overrideVersion: v.overrideVersion,
      snapshotHash: v.snapshotHash,
      createdAt: v.createdAt,
      overrides,
      resolved: v.resolved as RuleConfig,
    };
  }
}

export { canonicalize };
