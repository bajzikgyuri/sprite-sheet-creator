type LogLevel = "info" | "warn" | "error";

type LogContext = Record<string, unknown>;

const serializeError = (error: unknown) => {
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

const safeStringify = (value: unknown) => {
  try {
    return JSON.stringify(value);
  } catch {
    return "[unserializable]";
  }
};

const emit = (level: LogLevel, message: string, context?: LogContext) => {
  const payload = {
    timestamp: new Date().toISOString(),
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

export const createRequestId = () =>
  (typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);

export const serverLogger = {
  info: (message: string, context?: LogContext) => emit("info", message, context),
  warn: (message: string, context?: LogContext) => emit("warn", message, context),
  error: (message: string, context?: LogContext) => emit("error", message, context),
  errorContext: (error: unknown, extra?: LogContext) => ({
    error: serializeError(error),
    ...(extra ?? {}),
  }),
};
