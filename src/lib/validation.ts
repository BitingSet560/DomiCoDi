import { z } from "zod";

export const phoneSchema = z
  .string()
  .transform((s) => s.replace(/\D/g, "").slice(-10))
  .pipe(z.string().regex(/^[0-9]{10}$/, "El celular debe tener 10 dígitos"));

/** CLABE de 18 dígitos con dígito verificador (pesos 3,7,1 módulo 10). */
export function isValidClabe(clabe: string): boolean {
  if (!/^[0-9]{18}$/.test(clabe)) return false;
  const weights = [3, 7, 1];
  let sum = 0;
  for (let i = 0; i < 17; i++) sum += (Number(clabe[i]) * weights[i % 3]) % 10;
  return (10 - (sum % 10)) % 10 === Number(clabe[17]);
}

export const clabeSchema = z
  .string()
  .transform((s) => s.replace(/\D/g, ""))
  .refine(isValidClabe, "La CLABE no es válida: revisa los 18 dígitos");

/** RFC de persona moral (12) o física (13). */
export const rfcSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$/, "El RFC no tiene un formato válido");

export function maskPhone(phone: string): string {
  return `•• •••• ${phone.slice(-4)}`;
}
