const defaultAppPort = 3061;
const defaultPgPort = 15454;
const defaultTestPgPort = 15455;

function port(value, fallback, key) {
  const candidate = value?.trim() || String(fallback);
  const number = Number(candidate);
  if (!/^\d+$/.test(candidate) || number < 1 || number > 65535) {
    throw new Error('Invalid port: ' + key);
  }
  return number;
}

/** @param {Readonly<Record<string, string | undefined>>} input */
export function resolveLocalEnv(input) {
  const postgresPort = port(
    input.POSTGRES_PORT,
    defaultPgPort,
    'POSTGRES_PORT',
  );
  const testPostgresPort = port(
    input.TEST_POSTGRES_PORT,
    defaultTestPgPort,
    'TEST_POSTGRES_PORT',
  );
  const dbPorts = new Set([postgresPort, testPostgresPort]);
  let derivedAppPort = defaultAppPort + postgresPort - defaultPgPort;
  if (
    derivedAppPort < 1024 ||
    derivedAppPort > 65535 ||
    dbPorts.has(derivedAppPort)
  ) {
    derivedAppPort = defaultAppPort;
    while (dbPorts.has(derivedAppPort)) derivedAppPort++;
  }
  const appPort = port(input.APP_PORT, derivedAppPort, 'APP_PORT');
  if (dbPorts.size !== 2 || dbPorts.has(appPort)) {
    throw new Error('Local app and database ports must be distinct');
  }
  const appOrigin = input.APP_ORIGIN?.trim() || 'http://127.0.0.1:' + appPort;

  return {
    ...input,
    APP_PORT: String(appPort),
    POSTGRES_PORT: String(postgresPort),
    TEST_POSTGRES_PORT: String(testPostgresPort),
    APP_ORIGIN: appOrigin,
    BETTER_AUTH_URL: input.BETTER_AUTH_URL?.trim() || appOrigin,
    DATABASE_URL:
      input.DATABASE_URL?.trim() ||
      'postgresql://127.0.0.1:' + postgresPort + '/roznama',
    TEST_DATABASE_URL:
      input.TEST_DATABASE_URL?.trim() ||
      'postgresql://127.0.0.1:' + testPostgresPort + '/roznama_test',
    TZ: 'Asia/Riyadh',
  };
}
