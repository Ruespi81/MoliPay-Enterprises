/**
 * Imprime el valor de `corsAllowAny` y sale. Se ejecuta en un subproceso para
 * poder verificar el comportamiento con distintos NODE_ENV: el modulo `env` se
 * cachea por proceso, asi que dentro del propio test deeriaeria no se puede.
 */
import { corsAllowAny } from "../../src/env";

console.log(corsAllowAny);