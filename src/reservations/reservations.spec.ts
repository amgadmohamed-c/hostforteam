import { assertReservationDates, assertTimezone } from './reservations.service';

describe('reservation validation', () => {
  it('accepts IANA zones and rejects junk', () => {
    expect(() => assertTimezone('Africa/Cairo')).not.toThrow();
    expect(() => assertTimezone('UTC')).not.toThrow();
    expect(() => assertTimezone('Mars/Olympus')).toThrow(expect.objectContaining({ code: 'INVALID_TIMEZONE' }));
  });
  it('rsvp deadline cannot be after kickoff; invalid dates rejected', () => {
    const t = new Date('2026-11-01T18:00:00Z');
    expect(() => assertReservationDates(t, new Date('2026-11-01T12:00:00Z'))).not.toThrow();
    expect(() => assertReservationDates(t, t)).not.toThrow();
    expect(() => assertReservationDates(t, new Date('2026-11-01T19:00:00Z'))).toThrow(expect.objectContaining({ code: 'INVALID_DATES' }));
    expect(() => assertReservationDates(new Date('x'), t)).toThrow(expect.objectContaining({ code: 'INVALID_DATES' }));
  });
});
