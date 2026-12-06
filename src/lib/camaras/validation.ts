import { z } from "zod";

export const CAMARA_LIMITS = { nombre: 120, orden: 2_147_483_647, texto: 500 } as const;

export function normalizarNombreCamara(nombre: string) {
  return nombre.trim().replace(/\s+/gu, " ");
}

export function claveNombreCamara(nombre: string) {
  return normalizarNombreCamara(nombre).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export const estadoCamaraSchema = z.enum(["OK", "INTERMITENTE", "FALLA"]);
export type EstadoCamara = z.infer<typeof estadoCamaraSchema>;

const id = z.uuid().transform((value) => value.toLowerCase());
const nombre = z.string().transform(normalizarNombreCamara)
  .pipe(z.string().min(1, "Ingresa un nombre.").max(CAMARA_LIMITS.nombre, "Usa hasta 120 caracteres."));
const orden = z.number().int().min(0).max(CAMARA_LIMITS.orden).default(0);
const texto = z.string().trim().max(CAMARA_LIMITS.texto, "Usa hasta 500 caracteres.")
  .transform((value) => value || null).nullable().optional();
const camposCatalogo = { nombre, orden, nota: texto };

export const crearCamaraSchema = z.strictObject({ pisciculturaId: id, ...camposCatalogo });
export const editarCamaraSchema = z.strictObject({ camaraId: id, ...camposCatalogo });
export const cambiarEstadoActivoCamaraSchema = z.strictObject({ camaraId: id, activa: z.boolean() });
export const cambiarEstadoCamaraSchema = z.strictObject({
  camaraId: id, estado: estadoCamaraSchema, observacion: texto,
});
export const actualizarNotaCamaraSchema = z.strictObject({ camaraId: id, nota: texto });
export const actualizarNotaCentroCamarasSchema = z.strictObject({ pisciculturaId: id, notaCamaras: texto });
export const filtrosCamarasSchema = z.strictObject({
  pisciculturaId: id.optional(),
  estado: z.enum(["todas", "activas", "inactivas"]).default("todas"),
});

export type CrearCamaraInput = z.infer<typeof crearCamaraSchema>;
export type EditarCamaraInput = z.infer<typeof editarCamaraSchema>;
export type CambiarEstadoActivoCamaraInput = z.infer<typeof cambiarEstadoActivoCamaraSchema>;
export type CambiarEstadoCamaraInput = z.infer<typeof cambiarEstadoCamaraSchema>;
export type ActualizarNotaCamaraInput = z.infer<typeof actualizarNotaCamaraSchema>;
export type ActualizarNotaCentroCamarasInput = z.infer<typeof actualizarNotaCentroCamarasSchema>;
export type FiltrosCamarasInput = z.input<typeof filtrosCamarasSchema>;

export type CamaraFailure = {
  ok: false;
  code: "INVALID_INPUT" | "NOT_FOUND" | "INACTIVE_CENTER" | "INACTIVE_CAMERA" | "DUPLICATE" | "CONFLICT" | "UNAVAILABLE";
  message: string;
  field?: string;
};

export function camaraFailure(code: CamaraFailure["code"], message: string, field?: string): CamaraFailure {
  return { ok: false, code, message, ...(field ? { field } : {}) };
}

export function camaraUnavailable() {
  return camaraFailure("UNAVAILABLE", "No se pudo guardar el cambio. Inténtalo nuevamente.");
}

export function validarEntradaCamara<T>(schema: z.ZodType<T>, input: unknown) {
  const result = schema.safeParse(input);
  if (result.success) return { ok: true, data: result.data } as const;
  const campo = result.error.issues[0]?.path[0];
  // No devolver errores de Zod ni claves arbitrarias enviadas por el cliente.
  return camaraFailure("INVALID_INPUT", "Revisa los datos ingresados.", typeof campo === "string" ? campo : undefined);
}
