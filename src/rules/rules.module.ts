import { Module } from '@nestjs/common';
import { RuleVersionsService } from './rule-versions.service';
import { RulesController } from './rules.controller';

@Module({ controllers: [RulesController], providers: [RuleVersionsService], exports: [RuleVersionsService] })
export class RulesModule {}
