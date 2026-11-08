/** The port post-lab serves on unless `--port` or `POST_LAB_PORT` says otherwise. */
export const DEFAULT_PORT = 4870;

/** Environment variable that sets the port, so links to the board stay the same across launches. */
export const PORT_ENV = 'POST_LAB_PORT';

/** Parses a port; `source` names where the value came from (`--port` or `POST_LAB_PORT`). */
export function parsePort(value: string, source: string): number {
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > 65535) {
    throw new Error(`${source} must be a whole number from 1 to 65535, got "${value}".`);
  }
  return port;
}

/** The port to serve on: `--port`, then `POST_LAB_PORT`, then the default. */
export function choosePort(flag: string | undefined, env: NodeJS.ProcessEnv): number {
  if (flag !== undefined) return parsePort(flag, '--port');
  const fromEnv = env[PORT_ENV];
  return fromEnv === undefined ? DEFAULT_PORT : parsePort(fromEnv, PORT_ENV);
}
