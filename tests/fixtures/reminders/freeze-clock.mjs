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
// Next.js copies the Date constructor's own static methods.
for (const name of ['UTC', 'parse']) {
  Object.defineProperty(
    FixtureDate,
    name,
    Object.getOwnPropertyDescriptor(SystemDate, name),
  );
}
globalThis.Date = FixtureDate;
