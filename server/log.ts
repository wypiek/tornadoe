const write = (level: string, message: string, error?: unknown) => {
  const detail = error === undefined ? '' : `: ${error instanceof Error ? error.message : String(error)}`;
  const cause = error instanceof Error && error.cause instanceof Error ? ` (${error.cause.message})` : '';
  console[level === 'error' ? 'error' : 'log'](
    `${new Date().toISOString()} ${level.padEnd(5)} ${message}${detail}${cause}`,
  );
};

export const log = {
  info: (message: string) => write('info', message),
  warn: (message: string, error?: unknown) => write('warn', message, error),
  error: (message: string, error?: unknown) => write('error', message, error),
};
