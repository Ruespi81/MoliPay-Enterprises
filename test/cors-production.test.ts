import { describe, expect, test } from "bun:test";

/**
 * El modo CORS abierto ahora se controla solo por `CORS_ALLOW_ANY`, tambien en
 * produccion. Antes el codigo lo anula cuando `NODE_ENV=production`; ese
 * comportamiento se removio porque el checkout corre en Vite (`localhost:8080`)
 * contra el deploy en Vercel y el preflight fallaba con 403.
 *
 * Lo que sigue siendo una garantia (y lo que estos tests cubren) es que la
 * variable manda: poner `CORS_ALLOW_ANY=false` cierra el modo abierto en
 * cualquier entorno. Se verifica con un proceso real porque importar `env` en
 * el mismo proceso de testeria dejaria el modulo cacheado con NODE_ENV=test.
 */

const EVAL = "test/fixtures/print-cors.ts";

function runWithEnv(vars: Record<string, string>): Promise<string> {
  const base: Record<string, string> = {
    PAYWAY_BASE_URL: "https://api-sandbox.payway.com.ar/api/v2",
    PAYWAY_API_KEY_PCI: "test_pci_key_0123456789",
    PAYWAY_API_KEY_PUBLIC: "test_public_key",
    PAYWAY_SITE_ID: "test-site",
    SUPABASE_URL: "https://test.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "test_service_role_key_0123456789",
    CORS_ALLOWED_ORIGINS: "https://checkout.molipay.com",
  };

  const proc = Bun.spawn(["bun", "run", EVAL], {
    env: { ...process.env, ...base, ...vars },
    stdout: "pipe",
    stderr: "pipe",
  });

  return new Response(proc.stdout).text().then(async (out) => {
    await proc.exited;
    if (proc.exitCode !== 0) {
      const err = await new Response(proc.stderr).text();
      throw new Error(`subproceso fallo: ${err}`);
    }
    return out.trim();
  });
}

describe("CORS_ALLOW_ANY manda en cualquier entorno", () => {
  test("NODE_ENV=production con CORS_ALLOW_ANY=true abre el modo", async () => {
    // Regresion del bug reportado: con esto en false, el preflight desde el
    // checkout en localhost:8080 devolvia 403 contra el deploy de Vercel.
    expect(await runWithEnv({ NODE_ENV: "production", CORS_ALLOW_ANY: "true" })).toBe(
      "true",
    );
  });

  test("NODE_ENV=production con CORS_ALLOW_ANY=false cierra el modo", async () => {
    // La via de salida: sin redeployar, volver a la allowlist estricta.
    expect(await runWithEnv({ NODE_ENV: "production", CORS_ALLOW_ANY: "false" })).toBe(
      "false",
    );
  });

  test("en desarrollo el modo abierto si queda habilitado", async () => {
    expect(await runWithEnv({ NODE_ENV: "development", CORS_ALLOW_ANY: "true" })).toBe(
      "true",
    );
  });

  test("en desarrollo se puede cerrar explicitamente", async () => {
    expect(await runWithEnv({ NODE_ENV: "development", CORS_ALLOW_ANY: "false" })).toBe(
      "false",
    );
  });
});