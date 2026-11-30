/**
 * Enterprise Observability & Structured Telemetry
 * Provides unified JSON logging and performance metrics for JewelBill.
 */

export interface LogContext {
  businessId?: string;
  userId?: string;
  traceId?: string;
  durationMs?: number;
  [key: string]: any;
}

export const logger = {
  info: (message: string, context?: LogContext) => {
    console.log(
      JSON.stringify({
        level: "INFO",
        timestamp: new Date().toISOString(),
        message,
        ...context,
      })
    );
  },
  warn: (message: string, context?: LogContext) => {
    console.warn(
      JSON.stringify({
        level: "WARN",
        timestamp: new Date().toISOString(),
        message,
        ...context,
      })
    );
  },
  error: (message: string, error?: any, context?: LogContext) => {
    console.error(
      JSON.stringify({
        level: "ERROR",
        timestamp: new Date().toISOString(),
        message,
        error: error instanceof Error ? { message: error.message, stack: error.stack } : error,
        ...context,
      })
    );
  },
};

/**
 * Measures execution time of async operations for APM tracking
 */
export async function trackExecutionTime<T>(
  operationName: string,
  fn: () => Promise<T>,
  context?: LogContext
): Promise<T> {
  const start = performance.now();
  try {
    const result = await fn();
    const durationMs = Math.round(performance.now() - start);
    logger.info(`Operation '${operationName}' completed`, { durationMs, ...context });
    return result;
  } catch (error) {
    const durationMs = Math.round(performance.now() - start);
    logger.error(`Operation '${operationName}' failed`, error, { durationMs, ...context });
    throw error;
  }
}
