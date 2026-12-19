import js from "@eslint/js";
import eslintPluginPrettier from "eslint-plugin-prettier/recommended";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

// Reglas de arquitectura (docs/architecture/README.md).
const noDataInUi = {
  files: ["src/**/components/**/*.tsx", "src/routes/**/*.tsx"],
  rules: {
    "no-restricted-imports": [
      "error",
      {
        patterns: [
          {
            group: ["@supabase/*"],
            message: "Supabase solo se usa en infrastructure/ y *.supabase.ts.",
          },
          {
            group: ["@/infrastructure/supabase/client"],
            importNames: ["requireSupabase", "supabase"],
            message:
              "Las pantallas no llaman a Supabase: usá *.hooks.ts y *.supabase.ts de la feature.",
          },
        ],
      },
    ],
    "no-restricted-globals": [
      "error",
      { name: "confirm", message: "Usá useConfirm()." },
      { name: "alert", message: "Usá toast." },
    ],
  },
};
const noBarrelsNoLogs = {
  files: ["src/**/*.{ts,tsx}"],
  rules: {
    "no-console": ["error", { allow: ["warn", "error"] }],
    "@typescript-eslint/no-explicit-any": "warn",
  },
};

export default tseslint.config(
  { ignores: ["dist", ".output", ".vinxi"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "server-only",
              message:
                "TanStack Start does not use the Next.js `server-only` package. Rename the module to `*.server.ts` or mark it with `@tanstack/react-start/server-only`.",
            },
          ],
        },
      ],
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      "@typescript-eslint/no-unused-vars": "off",
    },
  },
  eslintPluginPrettier,
  noDataInUi,
  noBarrelsNoLogs,
  {
    // Edge Functions: corren en Deno (globals como `Deno` y respuestas de la API
    // sin tipos generados), por eso aqui se permite `any`.
    files: ["supabase/functions/**/*.ts"],
    rules: { "@typescript-eslint/no-explicit-any": "off" },
  },
);
