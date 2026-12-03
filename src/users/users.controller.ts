import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { Prisma } from '@prisma/client';
import { AuthUser, CurrentUser } from '../auth/auth-user';
import { ConflictError } from '../domain/errors';
import { PrismaService } from '../prisma/prisma.service';
import { MeResponseDto, UserProfileResponseDto } from './dto/user-response.dto';

export class UpdateProfileDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(50) displayName?: string;
  @IsOptional() @IsString() @Matches(/^[a-z0-9_]{3,24}$/, { message: 'username must be 3-24 chars of a-z, 0-9, _' }) username?: string;
  @IsOptional() @IsString() @MaxLength(300) bio?: string;
}

@ApiTags('users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('me')
  @ApiOkResponse({ type: MeResponseDto, description: 'The authenticated user with their profile' })
  async me(@CurrentUser() u: AuthUser) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id }, include: { profile: true } });
    return {
      id: user.id,
      email: user.email,
      emailVerified: user.emailVerifiedAt !== null,
      profile: user.profile && {
        displayName: user.profile.displayName,
        username: user.profile.username,
        bio: user.profile.bio,
      },
    };
  }

  @Patch('me')
  @ApiOkResponse({ type: UserProfileResponseDto, description: 'The updated profile (username may be null if never claimed)' })
  async update(@CurrentUser() u: AuthUser, @Body() dto: UpdateProfileDto) {
    try {
      const p = await this.prisma.userProfile.update({ where: { userId: u.id }, data: dto });
      return { displayName: p.displayName, username: p.username, bio: p.bio };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictError('USERNAME_TAKEN', 'That username is taken');
      }
      throw e;
    }
  }
}
