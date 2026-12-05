import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ApproveApplicationDto, CreatePlayerDto, UpdatePlayerDto } from './player.dto';

describe('player price DTO', () => {
  it('accepts a decimal price sent by the admin dashboard as a number', async () => {
    const dto = plainToInstance(CreatePlayerDto, { name: 'Decimal', primaryPosition: 'MID', ratingCenti: 650, priceUnits: 13.7 });
    expect(dto.priceUnits).toBe(13.7);
    await expect(validate(dto)).resolves.toHaveLength(0);
  });

  it('accepts a decimal price sent as a form string ("13.70")', async () => {
    const dto = plainToInstance(UpdatePlayerDto, { priceUnits: '13.70' });
    expect(dto.priceUnits).toBe(13.7);
    await expect(validate(dto)).resolves.toHaveLength(0);
  });

  it('still rejects negative and non-numeric prices', async () => {
    await expect(validate(plainToInstance(UpdatePlayerDto, { priceUnits: -1 }))).resolves.not.toHaveLength(0);
    await expect(validate(plainToInstance(UpdatePlayerDto, { priceUnits: 'abc' }))).resolves.not.toHaveLength(0);
    await expect(validate(plainToInstance(UpdatePlayerDto, { priceUnits: '' }))).resolves.not.toHaveLength(0);
  });

  it('accepts a decimal price when approving an application', async () => {
    const dto = plainToInstance(ApproveApplicationDto, { primaryPosition: 'DEF', ratingCenti: 600, priceUnits: '9.25' });
    expect(dto.priceUnits).toBe(9.25);
    await expect(validate(dto)).resolves.toHaveLength(0);
  });
});
