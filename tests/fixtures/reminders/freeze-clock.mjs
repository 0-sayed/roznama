const fixtureInstant = Date.parse(process.env.ROZNAMA_FIXTURE_CLOCK ?? '');
if (!Number.isFinite(fixtureInstant)) throw new Error('Invalid fixture clock');
const SystemDate = Date;
class FixtureDate extends SystemDate {
  constructor(...input) {
    super(...(input.length ? input : [fixtureInstant]));
  }
  static now() {
    return fixtureInstant;
  }
}
globalThis.Date = FixtureDate;
