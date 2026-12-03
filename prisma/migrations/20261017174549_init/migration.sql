-- CreateEnum
CREATE TYPE "Position" AS ENUM ('GK', 'DEF', 'MID', 'ST');

-- CreateEnum
CREATE TYPE "LeagueStatus" AS ENUM ('DRAFT', 'ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "LeagueRole" AS ENUM ('OWNER', 'ADMIN', 'MEMBER');

-- CreateEnum
CREATE TYPE "ApplicationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "PlayerSource" AS ENUM ('APPLICATION', 'ADMIN_CREATED');

-- CreateEnum
CREATE TYPE "PlayerEligibility" AS ENUM ('ELIGIBLE', 'INELIGIBLE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "LinkRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "SquadSlotType" AS ENUM ('STARTER', 'SUBSTITUTE');

-- CreateEnum
CREATE TYPE "GameweekStatus" AS ENUM ('UPCOMING', 'OPEN', 'LOCKED', 'SCORING', 'FINALIZED');

-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'CANCELLED', 'CLOSED');

-- CreateEnum
CREATE TYPE "RsvpStatus" AS ENUM ('IN', 'NOT_SURE', 'OUT');

-- CreateEnum
CREATE TYPE "MatchStatus" AS ENUM ('SCHEDULED', 'LINEUP_FINALIZED', 'IN_PROGRESS', 'COMPLETED', 'SCORED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "MatchSide" AS ENUM ('A', 'B');

-- CreateEnum
CREATE TYPE "LineupRole" AS ENUM ('STARTER', 'SUBSTITUTE');

-- CreateEnum
CREATE TYPE "StatStatus" AS ENUM ('SUBMITTED', 'CONFIRMED', 'DISPUTED');

-- CreateEnum
CREATE TYPE "CardType" AS ENUM ('TRIPLE_CAPTAIN', 'WILDCARD', 'FREE_HIT', 'BENCH_BOOST');

-- CreateEnum
CREATE TYPE "CardSource" AS ENUM ('SEASON_GRANT', 'ADMIN_GRANT', 'ACHIEVEMENT');

-- CreateEnum
CREATE TYPE "MarketUpdateStatus" AS ENUM ('PREVIEW', 'PUBLISHED', 'SUPERSEDED');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "emailVerifiedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "deletedAt" TIMESTAMPTZ,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserProfile" (
    "userId" UUID NOT NULL,
    "displayName" TEXT NOT NULL,
    "username" TEXT,
    "imageKey" TEXT,
    "bio" TEXT,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "UserProfile_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "AuthSession" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "familyId" UUID NOT NULL,
    "refreshTokenHash" TEXT NOT NULL,
    "replacedById" UUID,
    "expiresAt" TIMESTAMPTZ NOT NULL,
    "revokedAt" TIMESTAMPTZ,
    "userAgent" TEXT,
    "ip" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuthSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailVerificationToken" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ NOT NULL,
    "usedAt" TIMESTAMPTZ,

    CONSTRAINT "EmailVerificationToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PasswordResetToken" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ NOT NULL,
    "usedAt" TIMESTAMPTZ,

    CONSTRAINT "PasswordResetToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "League" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "ownerId" UUID NOT NULL,
    "inviteCode" TEXT NOT NULL,
    "status" "LeagueStatus" NOT NULL DEFAULT 'DRAFT',
    "activatedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    "archivedAt" TIMESTAMPTZ,

    CONSTRAINT "League_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeagueMembership" (
    "id" UUID NOT NULL,
    "leagueId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "role" "LeagueRole" NOT NULL DEFAULT 'MEMBER',
    "joinedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leftAt" TIMESTAMPTZ,

    CONSTRAINT "LeagueMembership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Player" (
    "id" UUID NOT NULL,
    "leagueId" UUID NOT NULL,
    "linkedUserId" UUID,
    "name" TEXT NOT NULL,
    "imageKey" TEXT,
    "primaryPosition" "Position" NOT NULL,
    "secondaryPosition" "Position",
    "ratingCenti" INTEGER NOT NULL,
    "priceUnits" INTEGER NOT NULL,
    "source" "PlayerSource" NOT NULL,
    "eligibility" "PlayerEligibility" NOT NULL DEFAULT 'ELIGIBLE',
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archivedAt" TIMESTAMPTZ,

    CONSTRAINT "Player_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlayerApplication" (
    "id" UUID NOT NULL,
    "leagueId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "status" "ApplicationStatus" NOT NULL DEFAULT 'PENDING',
    "note" TEXT,
    "decidedById" UUID,
    "decidedAt" TIMESTAMPTZ,
    "decisionNote" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlayerApplication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlayerLinkRequest" (
    "id" UUID NOT NULL,
    "playerId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "status" "LinkRequestStatus" NOT NULL DEFAULT 'PENDING',
    "decidedById" UUID,
    "decidedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlayerLinkRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlayerPositionHistory" (
    "id" UUID NOT NULL,
    "playerId" UUID NOT NULL,
    "oldPrimary" "Position" NOT NULL,
    "newPrimary" "Position" NOT NULL,
    "oldSecondary" "Position",
    "newSecondary" "Position",
    "changedById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlayerPositionHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GlobalRuleConfiguration" (
    "id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "snapshotHash" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GlobalRuleConfiguration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeagueRuleOverride" (
    "id" UUID NOT NULL,
    "leagueId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "overrides" JSONB NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeagueRuleOverride_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RuleConfigurationVersion" (
    "id" UUID NOT NULL,
    "leagueId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "globalVersion" INTEGER NOT NULL,
    "overrideVersion" INTEGER,
    "resolved" JSONB NOT NULL,
    "snapshotHash" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RuleConfigurationVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Gameweek" (
    "id" UUID NOT NULL,
    "leagueId" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "startsAt" TIMESTAMPTZ NOT NULL,
    "endsAt" TIMESTAMPTZ NOT NULL,
    "transferDeadline" TIMESTAMPTZ NOT NULL,
    "status" "GameweekStatus" NOT NULL DEFAULT 'UPCOMING',
    "marketLocked" BOOLEAN NOT NULL DEFAULT false,
    "lockedAt" TIMESTAMPTZ,
    "ruleVersionId" UUID NOT NULL,
    "resultsPublishedAt" TIMESTAMPTZ,

    CONSTRAINT "Gameweek_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FantasyTeam" (
    "id" UUID NOT NULL,
    "leagueId" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "budgetUnits" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FantasyTeam_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FantasySquadSlot" (
    "id" UUID NOT NULL,
    "teamId" UUID NOT NULL,
    "playerId" UUID NOT NULL,
    "slot" "SquadSlotType" NOT NULL,
    "assignedPosition" "Position" NOT NULL,

    CONSTRAINT "FantasySquadSlot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GameweekSquadSnapshot" (
    "id" UUID NOT NULL,
    "teamId" UUID NOT NULL,
    "gameweekId" UUID NOT NULL,
    "playerId" UUID NOT NULL,
    "slot" "SquadSlotType" NOT NULL,
    "assignedPosition" "Position" NOT NULL,

    CONSTRAINT "GameweekSquadSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CaptainSelection" (
    "id" UUID NOT NULL,
    "teamId" UUID NOT NULL,
    "gameweekId" UUID NOT NULL,
    "playerId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CaptainSelection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Transfer" (
    "id" UUID NOT NULL,
    "teamId" UUID NOT NULL,
    "gameweekId" UUID NOT NULL,
    "playerInId" UUID,
    "playerOutId" UUID,
    "priceInUnits" INTEGER,
    "priceOutUnits" INTEGER,
    "budgetBeforeUnits" INTEGER NOT NULL,
    "budgetAfterUnits" INTEGER NOT NULL,
    "budgetDeltaUnits" INTEGER NOT NULL,
    "consumesTransfer" BOOLEAN NOT NULL,
    "isFree" BOOLEAN NOT NULL,
    "penaltyPoints" INTEGER NOT NULL,
    "ruleVersionId" UUID NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "reversesTransferId" UUID,
    "actorId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Transfer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Reservation" (
    "id" UUID NOT NULL,
    "leagueId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "startsAt" TIMESTAMPTZ NOT NULL,
    "timezone" TEXT NOT NULL,
    "rsvpDeadline" TIMESTAMPTZ NOT NULL,
    "instructions" TEXT,
    "status" "ReservationStatus" NOT NULL DEFAULT 'DRAFT',
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Reservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReservationResponse" (
    "id" UUID NOT NULL,
    "reservationId" UUID NOT NULL,
    "playerId" UUID NOT NULL,
    "status" "RsvpStatus" NOT NULL,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "ReservationResponse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Match" (
    "id" UUID NOT NULL,
    "leagueId" UUID NOT NULL,
    "gameweekId" UUID NOT NULL,
    "reservationId" UUID,
    "status" "MatchStatus" NOT NULL DEFAULT 'SCHEDULED',
    "scheduledAt" TIMESTAMPTZ NOT NULL,
    "scoreA" INTEGER,
    "scoreB" INTEGER,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Match_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MatchTeam" (
    "id" UUID NOT NULL,
    "matchId" UUID NOT NULL,
    "side" "MatchSide" NOT NULL,

    CONSTRAINT "MatchTeam_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MatchLineup" (
    "id" UUID NOT NULL,
    "matchId" UUID NOT NULL,
    "matchTeamId" UUID NOT NULL,
    "playerId" UUID NOT NULL,
    "role" "LineupRole" NOT NULL,

    CONSTRAINT "MatchLineup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MatchStatisticSubmission" (
    "id" UUID NOT NULL,
    "matchId" UUID NOT NULL,
    "playerId" UUID NOT NULL,
    "submittedById" UUID NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MatchStatisticSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MatchStatistic" (
    "id" UUID NOT NULL,
    "matchId" UUID NOT NULL,
    "playerId" UUID NOT NULL,
    "minutesPlayed" INTEGER NOT NULL DEFAULT 0,
    "started" BOOLEAN NOT NULL DEFAULT false,
    "goals" INTEGER NOT NULL DEFAULT 0,
    "assists" INTEGER NOT NULL DEFAULT 0,
    "cleanSheet" BOOLEAN NOT NULL DEFAULT false,
    "saves" INTEGER NOT NULL DEFAULT 0,
    "penaltiesSaved" INTEGER NOT NULL DEFAULT 0,
    "goalsConceded" INTEGER NOT NULL DEFAULT 0,
    "defensiveContributions" INTEGER NOT NULL DEFAULT 0,
    "yellowCards" INTEGER NOT NULL DEFAULT 0,
    "redCards" INTEGER NOT NULL DEFAULT 0,
    "ownGoals" INTEGER NOT NULL DEFAULT 0,
    "extra" JSONB,
    "status" "StatStatus" NOT NULL DEFAULT 'CONFIRMED',
    "revision" INTEGER NOT NULL DEFAULT 1,
    "confirmedById" UUID NOT NULL,
    "updatedAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "MatchStatistic_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlayerPoints" (
    "id" UUID NOT NULL,
    "matchId" UUID NOT NULL,
    "gameweekId" UUID NOT NULL,
    "playerId" UUID NOT NULL,
    "statisticId" UUID NOT NULL,
    "statisticRevision" INTEGER NOT NULL,
    "ruleVersionId" UUID NOT NULL,
    "calculationVersion" INTEGER NOT NULL,
    "components" JSONB NOT NULL,
    "baseCentipoints" INTEGER NOT NULL,
    "isCurrent" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlayerPoints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeamGameweekPoints" (
    "id" UUID NOT NULL,
    "teamId" UUID NOT NULL,
    "gameweekId" UUID NOT NULL,
    "calculationVersion" INTEGER NOT NULL,
    "ruleVersionId" UUID NOT NULL,
    "playersCentipoints" INTEGER NOT NULL,
    "transferPenaltyCentipoints" INTEGER NOT NULL,
    "totalCentipoints" INTEGER NOT NULL,
    "breakdown" JSONB NOT NULL,
    "isCurrent" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TeamGameweekPoints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FantasyCardDefinition" (
    "id" UUID NOT NULL,
    "type" "CardType" NOT NULL,
    "name" TEXT NOT NULL,
    "config" JSONB NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "FantasyCardDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FantasyCardInventory" (
    "id" UUID NOT NULL,
    "teamId" UUID NOT NULL,
    "definitionId" UUID NOT NULL,
    "source" "CardSource" NOT NULL,
    "grantedById" UUID,
    "grantedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "consumedAt" TIMESTAMPTZ,

    CONSTRAINT "FantasyCardInventory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FantasyCardUsage" (
    "id" UUID NOT NULL,
    "inventoryId" UUID NOT NULL,
    "teamId" UUID NOT NULL,
    "gameweekId" UUID NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "activatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FantasyCardUsage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketUpdate" (
    "id" UUID NOT NULL,
    "leagueId" UUID NOT NULL,
    "periodStart" TIMESTAMPTZ NOT NULL,
    "periodEnd" TIMESTAMPTZ NOT NULL,
    "status" "MarketUpdateStatus" NOT NULL DEFAULT 'PREVIEW',
    "params" JSONB NOT NULL,
    "createdById" UUID,
    "publishedAt" TIMESTAMPTZ,

    CONSTRAINT "MarketUpdate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlayerPriceHistory" (
    "id" UUID NOT NULL,
    "playerId" UUID NOT NULL,
    "marketUpdateId" UUID,
    "oldPriceUnits" INTEGER NOT NULL,
    "newPriceUnits" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "changedById" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlayerPriceHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlayerRatingHistory" (
    "id" UUID NOT NULL,
    "playerId" UUID NOT NULL,
    "marketUpdateId" UUID,
    "oldRatingCenti" INTEGER NOT NULL,
    "newRatingCenti" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "changedById" UUID,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlayerRatingHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WeeklyAward" (
    "id" UUID NOT NULL,
    "leagueId" UUID NOT NULL,
    "gameweekId" UUID NOT NULL,
    "playerId" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "decidedById" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WeeklyAward_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "readAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" UUID NOT NULL,
    "leagueId" UUID,
    "actorId" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "resourceType" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "requestId" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "UserProfile_username_key" ON "UserProfile"("username");

-- CreateIndex
CREATE UNIQUE INDEX "AuthSession_refreshTokenHash_key" ON "AuthSession"("refreshTokenHash");

-- CreateIndex
CREATE INDEX "AuthSession_userId_idx" ON "AuthSession"("userId");

-- CreateIndex
CREATE INDEX "AuthSession_familyId_idx" ON "AuthSession"("familyId");

-- CreateIndex
CREATE UNIQUE INDEX "EmailVerificationToken_tokenHash_key" ON "EmailVerificationToken"("tokenHash");

-- CreateIndex
CREATE INDEX "EmailVerificationToken_userId_idx" ON "EmailVerificationToken"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "PasswordResetToken_tokenHash_key" ON "PasswordResetToken"("tokenHash");

-- CreateIndex
CREATE INDEX "PasswordResetToken_userId_idx" ON "PasswordResetToken"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "League_inviteCode_key" ON "League"("inviteCode");

-- CreateIndex
CREATE INDEX "LeagueMembership_userId_idx" ON "LeagueMembership"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "LeagueMembership_leagueId_userId_key" ON "LeagueMembership"("leagueId", "userId");

-- CreateIndex
CREATE INDEX "Player_leagueId_eligibility_idx" ON "Player"("leagueId", "eligibility");

-- CreateIndex
CREATE UNIQUE INDEX "Player_leagueId_linkedUserId_key" ON "Player"("leagueId", "linkedUserId");

-- CreateIndex
CREATE INDEX "PlayerApplication_leagueId_status_idx" ON "PlayerApplication"("leagueId", "status");

-- CreateIndex
CREATE INDEX "PlayerApplication_userId_idx" ON "PlayerApplication"("userId");

-- CreateIndex
CREATE INDEX "PlayerLinkRequest_playerId_status_idx" ON "PlayerLinkRequest"("playerId", "status");

-- CreateIndex
CREATE INDEX "PlayerPositionHistory_playerId_createdAt_idx" ON "PlayerPositionHistory"("playerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "GlobalRuleConfiguration_version_key" ON "GlobalRuleConfiguration"("version");

-- CreateIndex
CREATE UNIQUE INDEX "LeagueRuleOverride_leagueId_version_key" ON "LeagueRuleOverride"("leagueId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "RuleConfigurationVersion_leagueId_version_key" ON "RuleConfigurationVersion"("leagueId", "version");

-- CreateIndex
CREATE INDEX "Gameweek_leagueId_status_idx" ON "Gameweek"("leagueId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Gameweek_leagueId_number_key" ON "Gameweek"("leagueId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "FantasyTeam_leagueId_ownerId_key" ON "FantasyTeam"("leagueId", "ownerId");

-- CreateIndex
CREATE INDEX "FantasySquadSlot_teamId_idx" ON "FantasySquadSlot"("teamId");

-- CreateIndex
CREATE UNIQUE INDEX "FantasySquadSlot_teamId_playerId_key" ON "FantasySquadSlot"("teamId", "playerId");

-- CreateIndex
CREATE UNIQUE INDEX "GameweekSquadSnapshot_teamId_gameweekId_playerId_key" ON "GameweekSquadSnapshot"("teamId", "gameweekId", "playerId");

-- CreateIndex
CREATE UNIQUE INDEX "CaptainSelection_teamId_gameweekId_key" ON "CaptainSelection"("teamId", "gameweekId");

-- CreateIndex
CREATE INDEX "Transfer_teamId_gameweekId_idx" ON "Transfer"("teamId", "gameweekId");

-- CreateIndex
CREATE UNIQUE INDEX "Transfer_teamId_idempotencyKey_key" ON "Transfer"("teamId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "Reservation_leagueId_startsAt_idx" ON "Reservation"("leagueId", "startsAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReservationResponse_reservationId_playerId_key" ON "ReservationResponse"("reservationId", "playerId");

-- CreateIndex
CREATE INDEX "Match_leagueId_gameweekId_idx" ON "Match"("leagueId", "gameweekId");

-- CreateIndex
CREATE UNIQUE INDEX "MatchTeam_matchId_side_key" ON "MatchTeam"("matchId", "side");

-- CreateIndex
CREATE INDEX "MatchLineup_matchTeamId_idx" ON "MatchLineup"("matchTeamId");

-- CreateIndex
CREATE UNIQUE INDEX "MatchLineup_matchId_playerId_key" ON "MatchLineup"("matchId", "playerId");

-- CreateIndex
CREATE INDEX "MatchStatisticSubmission_matchId_playerId_idx" ON "MatchStatisticSubmission"("matchId", "playerId");

-- CreateIndex
CREATE UNIQUE INDEX "MatchStatistic_matchId_playerId_key" ON "MatchStatistic"("matchId", "playerId");

-- CreateIndex
CREATE INDEX "PlayerPoints_gameweekId_playerId_isCurrent_idx" ON "PlayerPoints"("gameweekId", "playerId", "isCurrent");

-- CreateIndex
CREATE UNIQUE INDEX "PlayerPoints_matchId_playerId_calculationVersion_key" ON "PlayerPoints"("matchId", "playerId", "calculationVersion");

-- CreateIndex
CREATE INDEX "TeamGameweekPoints_gameweekId_isCurrent_totalCentipoints_idx" ON "TeamGameweekPoints"("gameweekId", "isCurrent", "totalCentipoints" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "TeamGameweekPoints_teamId_gameweekId_calculationVersion_key" ON "TeamGameweekPoints"("teamId", "gameweekId", "calculationVersion");

-- CreateIndex
CREATE UNIQUE INDEX "FantasyCardDefinition_type_key" ON "FantasyCardDefinition"("type");

-- CreateIndex
CREATE INDEX "FantasyCardInventory_teamId_idx" ON "FantasyCardInventory"("teamId");

-- CreateIndex
CREATE UNIQUE INDEX "FantasyCardUsage_inventoryId_key" ON "FantasyCardUsage"("inventoryId");

-- CreateIndex
CREATE INDEX "FantasyCardUsage_teamId_gameweekId_idx" ON "FantasyCardUsage"("teamId", "gameweekId");

-- CreateIndex
CREATE UNIQUE INDEX "FantasyCardUsage_teamId_idempotencyKey_key" ON "FantasyCardUsage"("teamId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "MarketUpdate_leagueId_periodEnd_key" ON "MarketUpdate"("leagueId", "periodEnd");

-- CreateIndex
CREATE INDEX "PlayerPriceHistory_playerId_createdAt_idx" ON "PlayerPriceHistory"("playerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PlayerPriceHistory_marketUpdateId_playerId_key" ON "PlayerPriceHistory"("marketUpdateId", "playerId");

-- CreateIndex
CREATE INDEX "PlayerRatingHistory_playerId_createdAt_idx" ON "PlayerRatingHistory"("playerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PlayerRatingHistory_marketUpdateId_playerId_key" ON "PlayerRatingHistory"("marketUpdateId", "playerId");

-- CreateIndex
CREATE UNIQUE INDEX "WeeklyAward_leagueId_gameweekId_key" ON "WeeklyAward"("leagueId", "gameweekId");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_dedupeKey_key" ON "Notification"("dedupeKey");

-- CreateIndex
CREATE INDEX "Notification_userId_readAt_idx" ON "Notification"("userId", "readAt");

-- CreateIndex
CREATE INDEX "AuditLog_leagueId_createdAt_idx" ON "AuditLog"("leagueId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_resourceType_resourceId_idx" ON "AuditLog"("resourceType", "resourceId");

-- AddForeignKey
ALTER TABLE "UserProfile" ADD CONSTRAINT "UserProfile_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuthSession" ADD CONSTRAINT "AuthSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailVerificationToken" ADD CONSTRAINT "EmailVerificationToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PasswordResetToken" ADD CONSTRAINT "PasswordResetToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "League" ADD CONSTRAINT "League_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeagueMembership" ADD CONSTRAINT "LeagueMembership_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "League"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeagueMembership" ADD CONSTRAINT "LeagueMembership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Player" ADD CONSTRAINT "Player_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "League"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerApplication" ADD CONSTRAINT "PlayerApplication_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "League"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerApplication" ADD CONSTRAINT "PlayerApplication_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerLinkRequest" ADD CONSTRAINT "PlayerLinkRequest_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerPositionHistory" ADD CONSTRAINT "PlayerPositionHistory_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeagueRuleOverride" ADD CONSTRAINT "LeagueRuleOverride_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "League"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RuleConfigurationVersion" ADD CONSTRAINT "RuleConfigurationVersion_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "League"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Gameweek" ADD CONSTRAINT "Gameweek_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "League"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Gameweek" ADD CONSTRAINT "Gameweek_ruleVersionId_fkey" FOREIGN KEY ("ruleVersionId") REFERENCES "RuleConfigurationVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FantasyTeam" ADD CONSTRAINT "FantasyTeam_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "League"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FantasyTeam" ADD CONSTRAINT "FantasyTeam_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FantasySquadSlot" ADD CONSTRAINT "FantasySquadSlot_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "FantasyTeam"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FantasySquadSlot" ADD CONSTRAINT "FantasySquadSlot_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameweekSquadSnapshot" ADD CONSTRAINT "GameweekSquadSnapshot_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "FantasyTeam"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameweekSquadSnapshot" ADD CONSTRAINT "GameweekSquadSnapshot_gameweekId_fkey" FOREIGN KEY ("gameweekId") REFERENCES "Gameweek"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaptainSelection" ADD CONSTRAINT "CaptainSelection_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "FantasyTeam"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaptainSelection" ADD CONSTRAINT "CaptainSelection_gameweekId_fkey" FOREIGN KEY ("gameweekId") REFERENCES "Gameweek"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "FantasyTeam"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_gameweekId_fkey" FOREIGN KEY ("gameweekId") REFERENCES "Gameweek"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_ruleVersionId_fkey" FOREIGN KEY ("ruleVersionId") REFERENCES "RuleConfigurationVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "League"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReservationResponse" ADD CONSTRAINT "ReservationResponse_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Match" ADD CONSTRAINT "Match_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "League"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Match" ADD CONSTRAINT "Match_gameweekId_fkey" FOREIGN KEY ("gameweekId") REFERENCES "Gameweek"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Match" ADD CONSTRAINT "Match_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchTeam" ADD CONSTRAINT "MatchTeam_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchLineup" ADD CONSTRAINT "MatchLineup_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchLineup" ADD CONSTRAINT "MatchLineup_matchTeamId_fkey" FOREIGN KEY ("matchTeamId") REFERENCES "MatchTeam"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchLineup" ADD CONSTRAINT "MatchLineup_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchStatisticSubmission" ADD CONSTRAINT "MatchStatisticSubmission_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchStatistic" ADD CONSTRAINT "MatchStatistic_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchStatistic" ADD CONSTRAINT "MatchStatistic_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerPoints" ADD CONSTRAINT "PlayerPoints_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerPoints" ADD CONSTRAINT "PlayerPoints_gameweekId_fkey" FOREIGN KEY ("gameweekId") REFERENCES "Gameweek"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerPoints" ADD CONSTRAINT "PlayerPoints_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerPoints" ADD CONSTRAINT "PlayerPoints_statisticId_fkey" FOREIGN KEY ("statisticId") REFERENCES "MatchStatistic"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerPoints" ADD CONSTRAINT "PlayerPoints_ruleVersionId_fkey" FOREIGN KEY ("ruleVersionId") REFERENCES "RuleConfigurationVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamGameweekPoints" ADD CONSTRAINT "TeamGameweekPoints_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "FantasyTeam"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamGameweekPoints" ADD CONSTRAINT "TeamGameweekPoints_gameweekId_fkey" FOREIGN KEY ("gameweekId") REFERENCES "Gameweek"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamGameweekPoints" ADD CONSTRAINT "TeamGameweekPoints_ruleVersionId_fkey" FOREIGN KEY ("ruleVersionId") REFERENCES "RuleConfigurationVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FantasyCardInventory" ADD CONSTRAINT "FantasyCardInventory_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "FantasyTeam"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FantasyCardInventory" ADD CONSTRAINT "FantasyCardInventory_definitionId_fkey" FOREIGN KEY ("definitionId") REFERENCES "FantasyCardDefinition"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FantasyCardUsage" ADD CONSTRAINT "FantasyCardUsage_inventoryId_fkey" FOREIGN KEY ("inventoryId") REFERENCES "FantasyCardInventory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FantasyCardUsage" ADD CONSTRAINT "FantasyCardUsage_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "FantasyTeam"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FantasyCardUsage" ADD CONSTRAINT "FantasyCardUsage_gameweekId_fkey" FOREIGN KEY ("gameweekId") REFERENCES "Gameweek"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketUpdate" ADD CONSTRAINT "MarketUpdate_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "League"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerPriceHistory" ADD CONSTRAINT "PlayerPriceHistory_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerPriceHistory" ADD CONSTRAINT "PlayerPriceHistory_marketUpdateId_fkey" FOREIGN KEY ("marketUpdateId") REFERENCES "MarketUpdate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerRatingHistory" ADD CONSTRAINT "PlayerRatingHistory_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlayerRatingHistory" ADD CONSTRAINT "PlayerRatingHistory_marketUpdateId_fkey" FOREIGN KEY ("marketUpdateId") REFERENCES "MarketUpdate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WeeklyAward" ADD CONSTRAINT "WeeklyAward_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "League"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WeeklyAward" ADD CONSTRAINT "WeeklyAward_gameweekId_fkey" FOREIGN KEY ("gameweekId") REFERENCES "Gameweek"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WeeklyAward" ADD CONSTRAINT "WeeklyAward_playerId_fkey" FOREIGN KEY ("playerId") REFERENCES "Player"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_leagueId_fkey" FOREIGN KEY ("leagueId") REFERENCES "League"("id") ON DELETE SET NULL ON UPDATE CASCADE;
