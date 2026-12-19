# Reglas de ESLint (fase 8)

Se aplican **al final de la reorganización** (pedido explícito). Hasta entonces quedan acá como borrador.

Dependencias de desarrollo a sumar en ese momento: `eslint-plugin-boundaries`, `eslint-plugin-import-x`,
`eslint-import-resolver-typescript`, `eslint-plugin-check-file`. Antes conviene normalizar el formato
(`prettier --write .` y finales de línea), porque hoy el lint ya tiene decenas de miles de errores de formato.

Archivo `eslint.architecture.js` (se importa desde `eslint.config.js` con `...architecture` antes de prettier):

```js
// Reglas de arquitectura (ver docs/architecture/README.md).
//
// Estan en "warn" mientras dura la migracion por fases; en la fase 8 pasan a
// "error". Las carpetas viejas (lib, hooks, components, contexts, data) quedan
// como "legacy": todavia pueden importar lo que necesiten.
import boundaries from "eslint-plugin-boundaries";
import checkFile from "eslint-plugin-check-file";
import { importX } from "eslint-plugin-import-x";
import { createTypeScriptImportResolver } from "eslint-import-resolver-typescript";

const LEVEL = "warn";

const SUPABASE_SDK = {
  group: ["@supabase/*"],
  message: "Supabase solo se usa en infrastructure/, *.supabase.ts y app/dependencies.ts.",
};
const SUPABASE_INFRA = {
  group: ["@/infrastructure/supabase/*", "@/lib/supabase"],
  message:
    "El cliente de Supabase solo se usa en infrastructure/, *.supabase.ts y app/dependencies.ts.",
};
const SUPABASE_IMPLEMENTATION = {
  group: ["**/*.supabase"],
  message: "Las implementaciones *.supabase.ts solo las importa app/dependencies.ts.",
};
// Entre features solo se consumen hooks y tipos publicos (nunca paginas, componentes ni internos).
const OTHER_FEATURE_INTERNALS = {
  group: ["@/features/*/**", "!@/features/*/**/*.hooks", "!@/features/*/**/*.types"],
  message:
    "De otra feature solo se importan *.hooks.ts y *.types.ts. Dentro de la misma feature usá imports relativos.",
};

const restricted = (...patterns) => [LEVEL, { patterns }];

export default [
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/routeTree.gen.ts"],
    plugins: { boundaries, "check-file": checkFile, "import-x": importX },
    settings: {
      "import/resolver": { typescript: { alwaysTryTypes: true, project: "./tsconfig.json" } },
      "import-x/resolver-next": [createTypeScriptImportResolver({ project: "./tsconfig.json" })],
      "boundaries/elements": [
        { type: "routes", pattern: "src/routes" },
        { type: "app", pattern: "src/app" },
        { type: "feature", pattern: "src/features/*", capture: ["feature"] },
        { type: "infrastructure", pattern: "src/infrastructure" },
        { type: "shared", pattern: "src/shared" },
        { type: "legacy", pattern: "src/{lib,hooks,components,contexts,data}" },
      ],
    },
    rules: {
      // Dependencias en un solo sentido: lo de abajo nunca conoce lo de arriba.
      "boundaries/dependencies": [
        LEVEL,
        {
          default: "allow",
          policies: [
            {
              from: { element: { type: "shared" } },
              disallow: {
                to: {
                  element: {
                    types: { anyOf: ["routes", "app", "feature", "infrastructure", "legacy"] },
                  },
                },
              },
            },
            {
              from: { element: { type: "infrastructure" } },
              disallow: {
                to: { element: { types: { anyOf: ["routes", "app", "feature", "legacy"] } } },
              },
            },
            {
              from: { element: { type: "feature" } },
              disallow: { to: { element: { type: "routes" } } },
            },
            {
              from: { element: { type: "app" } },
              disallow: { to: { element: { type: "routes" } } },
            },
          ],
        },
      ],
      "import-x/no-cycle": [LEVEL, { maxDepth: 10, ignoreExternal: true }],
      // localStorage / sessionStorage solo via infrastructure/browser-storage.
      "no-restricted-globals": [
        LEVEL,
        {
          name: "localStorage",
          message: "Usá createKeyValueStore (infrastructure/browser-storage).",
        },
        {
          name: "sessionStorage",
          message: "Usá createKeyValueStore (infrastructure/browser-storage).",
        },
      ],
      "no-restricted-properties": [
        LEVEL,
        {
          object: "window",
          property: "localStorage",
          message: "Usá createKeyValueStore (infrastructure/browser-storage).",
        },
        {
          object: "window",
          property: "sessionStorage",
          message: "Usá createKeyValueStore (infrastructure/browser-storage).",
        },
      ],
      "@typescript-eslint/naming-convention": [
        LEVEL,
        { selector: "default", format: ["camelCase"], leadingUnderscore: "allow" },
        {
          selector: "variable",
          format: ["camelCase", "PascalCase", "UPPER_CASE"],
          leadingUnderscore: "allow",
        },
        { selector: "function", format: ["camelCase", "PascalCase"] },
        { selector: "parameter", format: ["camelCase", "PascalCase"], leadingUnderscore: "allow" },
        { selector: "typeLike", format: ["PascalCase"] },
        { selector: "enumMember", format: ["PascalCase", "UPPER_CASE"] },
        // Claves de objetos y propiedades vienen de la base, APIs y headers: libres.
        {
          selector: [
            "objectLiteralProperty",
            "typeProperty",
            "classProperty",
            "objectLiteralMethod",
            "typeMethod",
          ],
          format: null,
        },
        { selector: "import", format: null },
      ],
    },
  },
  // Nombres de archivos y carpetas en kebab-case (routes/ sigue la convencion de TanStack Router).
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/routes/**", "src/routeTree.gen.ts"],
    rules: {
      "check-file/filename-naming-convention": [
        LEVEL,
        { "src/**/*.{ts,tsx}": "KEBAB_CASE" },
        { ignoreMiddleExtensions: true },
      ],
      "check-file/folder-naming-convention": [LEVEL, { "src/**/": "KEBAB_CASE" }],
      "check-file/no-index": [LEVEL],
    },
  },
  // Imports prohibidos por capa. Grupos de archivos sin solaparse (cada bloque reemplaza al anterior).
  {
    files: ["src/routes/**/*.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-restricted-imports": restricted(
        SUPABASE_SDK,
        SUPABASE_INFRA,
        SUPABASE_IMPLEMENTATION,
        {
          group: ["**/*.repository", "@/infrastructure/**"],
          message: "Las rutas consumen hooks de las features, no contratos ni infraestructura.",
        },
      ),
    },
  },
  {
    files: ["src/features/**/*.{ts,tsx}"],
    ignores: ["src/features/**/*.supabase.ts", "src/features/**/*.test.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-restricted-imports": restricted(
        SUPABASE_SDK,
        SUPABASE_INFRA,
        SUPABASE_IMPLEMENTATION,
        OTHER_FEATURE_INTERNALS,
      ),
    },
  },
  {
    files: ["src/features/**/*.supabase.ts", "src/features/**/*.test.{ts,tsx}"],
    rules: { "@typescript-eslint/no-restricted-imports": restricted(OTHER_FEATURE_INTERNALS) },
  },
  {
    files: ["src/shared/**/*.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-restricted-imports": restricted(SUPABASE_SDK, SUPABASE_INFRA, {
        group: [
          "@/features/**",
          "@/infrastructure/**",
          "@/app/**",
          "@/routes/**",
          "@/lib/**",
          "@/hooks/**",
          "@/components/**",
        ],
        message: "shared/ es genérico: no conoce features, infraestructura ni código legacy.",
      }),
    },
  },
  {
    files: ["src/infrastructure/**/*.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-restricted-imports": restricted({
        group: ["@/features/**", "@/app/**", "@/routes/**"],
        message: "infrastructure/ no conoce features, rutas ni la raíz de composición.",
      }),
    },
  },
  {
    files: ["src/infrastructure/browser-storage/**/*.{ts,tsx}"],
    rules: { "no-restricted-globals": "off", "no-restricted-properties": "off" },
  },
];
```
