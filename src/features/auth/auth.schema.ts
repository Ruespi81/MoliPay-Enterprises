import { z } from "zod";
import { passwordSchema } from "@/shared/validation/password";
import { emailSchema, requiredText } from "@/shared/validation/primitives";

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Ingresá tu contraseña."),
});
export type LoginValues = z.output<typeof loginSchema>;

/** Hoy (YYYY-MM-DD) en Argentina. */
const todayAr = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });

/** Fecha de nacimiento: valida, no futura y mayor de 18 (lo mismo controla registrar-cliente). */
const birthDateSchema = requiredText("Requerido").superRefine((v, ctx) => {
  const [y, m, d] = v.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  if (!y || date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Fecha inválida" });
    return;
  }
  const today = todayAr();
  const [ty, tm, td] = today.split("-");
  if (v > today) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "No puede ser futura" });
  else if (v > `${Number(ty) - 18}-${tm}-${td}`)
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Tenés que ser mayor de 18 años para abrir una cuenta",
    });
});

export const registerSchema = z
  .object({
    firstName: requiredText("Requerido"),
    lastName: requiredText("Requerido"),
    birthDate: birthDateSchema,
    email: emailSchema,
    password: passwordSchema,
    confirm: z.string(),
    terms: z.boolean().refine((v) => v, "Tenés que aceptar los Términos y Condiciones."),
  })
  .refine((v) => v.password === v.confirm, {
    path: ["confirm"],
    message: "Las contraseñas no coinciden",
  });
export type RegisterValues = z.output<typeof registerSchema>;

export const recoverPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, {
    path: ["confirm"],
    message: "Las contraseñas no coinciden.",
  });

/** Codigo de la app de autenticacion (TOTP): 6 digitos, con o sin espacio. */
export const mfaCodeSchema = z.object({
  code: z
    .string()
    .transform((v) => v.replace(/\s/g, ""))
    .pipe(z.string().regex(/^\d{6}$/, "Ingresá los 6 dígitos del código.")),
});
