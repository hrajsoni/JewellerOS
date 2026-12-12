import { Page, expect } from "@playwright/test";

export interface PageTelemetry {
  consoleErrors: string[];
  pageErrors: string[];
  serverErrors: Array<{ url: string; status: number; method: string }>;
  assertClean: (opts?: { allowStatuses?: number[] }) => void;
}

export function attachPageTelemetry(page: Page): PageTelemetry {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const serverErrors: Array<{ url: string; status: number; method: string }> = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const text = msg.text();
      // Ignore expected 401 fetch noise only when explicitly testing unauthenticated states
      consoleErrors.push(text);
    }
  });

  page.on("pageerror", (err) => {
    pageErrors.push(err.message || String(err));
  });

  page.on("response", (res) => {
    if (res.status() >= 500) {
      serverErrors.push({
        url: res.url(),
        status: res.status(),
        method: res.request().method(),
      });
    }
  });

  return {
    consoleErrors,
    pageErrors,
    serverErrors,
    assertClean: (opts) => {
      expect(pageErrors, `Uncaught page errors: ${pageErrors.join(" | ")}`).toEqual([]);
      expect(
        serverErrors,
        `5xx server responses observed: ${JSON.stringify(serverErrors)}`
      ).toEqual([]);
      if (!opts?.allowStatuses) {
        const fatalConsole = consoleErrors.filter(
          (c) => !c.includes("401 (Unauthorized)") && !c.includes("status of 401")
        );
        expect(fatalConsole, `Console errors observed: ${fatalConsole.join(" | ")}`).toEqual([]);
      }
    },
  };
}
