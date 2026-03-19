type LogLevel = "info" | "warn" | "error";
type LogContext = Record<string, unknown>;

const safeStringify = (value: unknown) => {
  try {
    return JSON.stringify(value);
  } catch {
    return "[unserializable]";
  }
};

const normalizeError = (error: unknown) => {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      stack: error.stack,
      cause: error.cause,
    };
  }
  return error;
};

const emit = (level: LogLevel, message: string, context?: LogContext) => {
  const payload = {
    timestamp: new Date().toISOString(),
    source: "browser",
    level,
    message,
    ...(context ?? {}),
  };
  if (level === "error") {
    console.error(safeStringify(payload));
    return;
  }
  if (level === "warn") {
    console.warn(safeStringify(payload));
    return;
  }
  console.info(safeStringify(payload));
};

export const clientLogger = {
  info: (message: string, context?: LogContext) => emit("info", message, context),
  warn: (message: string, context?: LogContext) => emit("warn", message, context),
  error: (message: string, context?: LogContext) => emit("error", message, context),
  errorContext: (error: unknown, extra?: LogContext) => ({
    error: normalizeError(error),
    ...(extra ?? {}),
  }),
};
