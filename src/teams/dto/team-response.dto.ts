import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export enum SquadSlotTypeValue {
  STARTER = 'STARTER',
  SUBSTITUTE = 'SUBSTITUTE',
}

export enum PositionValue {
  GK = 'GK',
  DEF = 'DEF',
  MID = 'MID',
  ST = 'ST',
}

/** Team summary in the league-wide listing. */
export class TeamSummaryResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiPropertyOptional({ nullable: true, description: "Owner's display name; null if the owner has no profile" })
  ownerDisplayName!: string | null;
}

/** POST /leagues/:leagueId/teams */
export class TeamCreatedResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ description: 'Remaining budget in budget units, seeded from the league rule config' })
  budgetUnits!: number;
}

export class SquadSlotResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  playerId!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ enum: SquadSlotTypeValue, description: 'STARTER or SUBSTITUTE' })
  slot!: SquadSlotTypeValue;

  @ApiProperty({ enum: PositionValue, description: 'Position the player occupies in this squad slot' })
  assignedPosition!: PositionValue;

  @ApiProperty({ description: "Player's current market price in budget units" })
  priceUnits!: number;
}

export class OpenGameweekSummaryDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty()
  number!: number;

  @ApiProperty({ type: String, format: 'date-time', description: 'After this moment transfers and captain changes are rejected' })
  transferDeadline!: Date;

  @ApiProperty({ description: 'Transfers already consumed by the caller in this gameweek' })
  transfersUsed!: number;
}

/** GET /leagues/:leagueId/teams/me */
export class MyTeamResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ description: 'Remaining budget in budget units' })
  budgetUnits!: number;

  @ApiProperty({ type: () => [SquadSlotResponseDto], description: 'Current squad' })
  squad!: SquadSlotResponseDto[];

  @ApiPropertyOptional({ type: () => OpenGameweekSummaryDto, nullable: true, description: 'The gameweek currently open for transfers; null outside an open gameweek' })
  openGameweek!: OpenGameweekSummaryDto | null;
}

/** One row of the transfer ledger (transfers.transferView). */
export class TransferResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  gameweekId!: string;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true, description: 'Player bought; null for a pure sale' })
  playerInId!: string | null;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true, description: 'Player sold; null for a pure purchase' })
  playerOutId!: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'Buy price in budget units; null when only selling' })
  priceInUnits!: number | null;

  @ApiPropertyOptional({ nullable: true, description: 'Sell price at current market value; null when only buying' })
  priceOutUnits!: number | null;

  @ApiProperty({ description: 'Budget before the transfer' })
  budgetBeforeUnits!: number;

  @ApiProperty({ description: 'Budget after the transfer' })
  budgetAfterUnits!: number;

  @ApiProperty({ description: 'budgetAfterUnits - budgetBeforeUnits (negative when buying)' })
  budgetDeltaUnits!: number;

  @ApiProperty({ description: 'False for free/window transfers (initial build, Wildcard, Free Hit)' })
  consumesTransfer!: boolean;

  @ApiProperty({ description: 'True when no free-transfer slot was consumed' })
  isFree!: boolean;

  @ApiProperty({ description: 'Transfer-point penalty charged for this transfer' })
  penaltyPoints!: number;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;
}

/** PUT /leagues/:leagueId/teams/me/captain */
export class SetCaptainResponseDto {
  @ApiProperty({ type: String, format: 'uuid', description: 'The open gameweek the captain applies to' })
  gameweekId!: string;

  @ApiProperty({ type: String, format: 'uuid', description: 'Selected captain (must be in the squad)' })
  captainPlayerId!: string;
}
