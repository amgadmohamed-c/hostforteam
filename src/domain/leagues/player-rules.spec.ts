import { DomainError } from '../errors';
import { assertPlayerNumbers, assertPositions } from './player-rules';

describe('player rules', () => {
  it('accepts sane numbers, including fractional prices', () => {
    expect(() => assertPlayerNumbers(650, 1500)).not.toThrow();
    expect(() => assertPlayerNumbers(650, 10.5)).not.toThrow();
  });
  it.each([[-1, 100], [1001, 100], [5.5, 100], [500, -1], [500, Number.NaN], [500, Number.POSITIVE_INFINITY]])('rejects rating=%p price=%p', (r, p) => {
    expect(() => assertPlayerNumbers(r, p)).toThrow(DomainError);
  });
  it('secondary position must differ from primary', () => {
    expect(() => assertPositions('MID', 'MID')).toThrow(DomainError);
    expect(() => assertPositions('MID', 'ST')).not.toThrow();
    expect(() => assertPositions('MID', null)).not.toThrow();
  });
});
