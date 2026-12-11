import { DOC_ENDPOINTS, DOC_GROUPS, type DocEndpoint } from "./api-docs.content";

/*
 * Especificacion OpenAPI 3.0 de la API /v1, armada desde el mismo contenido que la
 * documentacion (api-docs.content.ts): se importa en Postman, Insomnia o
 * generadores de clientes.
 */

const tryJson = (text: string | undefined) => {
  if (!text) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
};

const clean = (text: string) => text.replace(/`/g, "");

function operation(e: DocEndpoint) {
  const group = DOC_GROUPS.find((g) => g.id === e.group)?.label ?? e.group;
  const parameters = [
    ...(e.params ?? []).map((f) => ({
      name: f.name,
      in: "path",
      required: true,
      description: clean(f.desc),
      schema: { type: "string" },
    })),
    ...(e.query ?? []).map((f) => ({
      name: f.name,
      in: "query",
      required: !!f.required,
      description: `${clean(f.desc)} (${f.type})`,
      schema: { type: "string" },
    })),
  ];
  const example = tryJson(e.example);
  const response = tryJson(e.response);
  return {
    tags: [group],
    summary: e.title,
    description: clean(e.desc) + (e.sandboxNote ? `\n\nHomologación: ${clean(e.sandboxNote)}` : ""),
    operationId: e.id,
    ...(parameters.length ? { parameters } : {}),
    ...(e.body
      ? {
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  description: e.body
                    .map(
                      (f) =>
                        `${f.name}${f.required ? " (obligatorio)" : ""}: ${f.type}. ${clean(f.desc)}`,
                    )
                    .join("\n"),
                },
                ...(example !== undefined ? { example } : {}),
              },
            },
          },
        }
      : {}),
    responses: {
      "200": {
        description: "OK",
        content: {
          "application/json":
            response !== undefined ? { example: response } : { schema: { type: "object" } },
        },
      },
      ...Object.fromEntries(
        (e.errors ?? []).map(([code, msg]) => [
          code.split(" ")[0],
          { description: `${code} · ${clean(msg)}` },
        ]),
      ),
    },
  };
}

export function buildOpenApi(baseUrl: string) {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const e of DOC_ENDPOINTS) {
    const path = e.path.replace(/:(\w+)/g, "{$1}");
    paths[path] = { ...(paths[path] ?? {}), [e.method.toLowerCase()]: operation(e) };
  }
  return {
    openapi: "3.0.3",
    info: {
      title: "API de MoliPay",
      version: "1.0.0",
      description:
        "API REST para integrar cobros, links de pago, saldos, movimientos, transferencias y contracargos. " +
        "El ambiente (Homologación o Producción) lo define la credencial.",
    },
    servers: [{ url: baseUrl }],
    security: [{ secretKey: [] }],
    components: {
      securitySchemes: {
        secretKey: {
          type: "http",
          scheme: "bearer",
          description: "Authorization: Bearer mp_sec_…",
        },
      },
    },
    tags: DOC_GROUPS.map((g) => ({ name: g.label })),
    paths,
  };
}
