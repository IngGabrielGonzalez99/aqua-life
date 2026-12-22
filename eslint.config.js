import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/dist/**", "**/dist-archivo/**", ".tsbuild/**", "node_modules/**"] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  { files: ["**/*.ts"], rules: { "@typescript-eslint/consistent-type-imports": "error" } },
  {
    files: ["tools/style-frame/*", "tools/playtest/*"],
    languageOptions: { globals: { window: "readonly", document: "readonly", console: "readonly", process: "readonly", Buffer: "readonly", URL: "readonly" } }
  },
  {
    // El simulador debe ser determinista y ajeno al motor gráfico: ver docs/ARQUITECTURA.md.
    files: ["packages/sim/src/**/*.ts"],
    rules: {
      "no-restricted-imports": ["error", { patterns: ["three", "three/*", "node:*", "@aqua/web", "**/apps/**"] }],
      "no-restricted-properties": ["error",
        { object: "Math", property: "random", message: "Usa el Rng de la partida." },
        { object: "Date", property: "now", message: "Usa los minutos de juego." }],
      "no-restricted-syntax": ["error", { selector: "NewExpression[callee.name='Date']", message: "Usa los minutos de juego." }]
    }
  }
);
