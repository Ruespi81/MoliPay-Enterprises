/**
 * `requestId` del contexto.
 *
 * Existe un accessor aparte porque el callback de `zValidator` no recibe el
 * contexto con las variables de `AppEnv` tipadas; sin este helper, la
 * validacion de entrada seria el unico camino de error sin `requestId`, que es
 * justo el que mas se necesita cuando un campo viene mal formado. Se tipa de
 * forma estructural para servir a ambos contextos.
 */
export function requestIdDe(c: { get: (key: never) => unknown }): string {
  const v = (c.get as (k: string) => unknown)("requestId");
  return typeof v === "string" && v.length > 0 ? v : "sin-request-id";
}
