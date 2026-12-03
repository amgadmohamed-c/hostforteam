import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/public.decorator';
import { DEFAULT_RULE_CONFIG } from '../domain/rules/defaults';
import { snapshotHash } from '../domain/rules/resolve';
import { GlobalRuleDefaultsResponseDto } from './dto/rule-version-response.dto';

@Public()
@ApiTags('rules')
@Controller('rules')
export class RulesController {
  @Get('defaults')
  @ApiOperation({ summary: 'Global default rule configuration (public, read-only)' })
  @ApiOkResponse({ type: GlobalRuleDefaultsResponseDto, description: 'The built-in defaults and their canonical hash' })
  defaults() {
    return { config: DEFAULT_RULE_CONFIG, snapshotHash: snapshotHash(DEFAULT_RULE_CONFIG) };
  }
}
