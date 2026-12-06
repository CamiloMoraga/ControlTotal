import type { EstadoCamara } from "./validation";

type ConteoEstados = { ok: number; intermitentes: number; fallas: number };

function calcularResumen({ ok, intermitentes, fallas }: ConteoEstados) {
  const totalActivas = ok + intermitentes + fallas;
  const afectadas = intermitentes + fallas;
  return {
    totalActivas, ok, intermitentes, fallas, afectadas,
    porcentajeAfectacion: totalActivas === 0 ? 0 : Math.round(afectadas / totalActivas * 100),
  };
}

export type ResumenCamaras = ReturnType<typeof calcularResumen>;

export function resumirCamaras(camaras: readonly { estado: EstadoCamara }[]): ResumenCamaras {
  const conteo = { ok: 0, intermitentes: 0, fallas: 0 };
  for (const { estado } of camaras) {
    if (estado === "OK") conteo.ok++;
    else if (estado === "INTERMITENTE") conteo.intermitentes++;
    else conteo.fallas++;
  }
  return calcularResumen(conteo);
}

export function resumirCamarasGlobal(resumenes: readonly ConteoEstados[]): ResumenCamaras {
  const conteo = { ok: 0, intermitentes: 0, fallas: 0 };
  for (const resumen of resumenes) {
    conteo.ok += resumen.ok;
    conteo.intermitentes += resumen.intermitentes;
    conteo.fallas += resumen.fallas;
  }
  return calcularResumen(conteo);
}

export function duracionCamaraMinutos(inicio: Date | string, now: Date) {
  const inicioMs = typeof inicio === "string" ? Date.parse(inicio) : inicio.getTime();
  const minutos = Math.floor((now.getTime() - inicioMs) / 60_000);
  return Number.isFinite(minutos) ? Math.max(0, minutos) : 0;
}

export function formatearDuracionCamara(minutos: number) {
  const total = Number.isFinite(minutos) ? Math.max(0, Math.floor(minutos)) : 0;
  const dias = Math.floor(total / 1440);
  const horas = Math.floor(total / 60) % 24;
  return `${dias ? `${dias}d ` : ""}${horas}h ${total % 60}m`;
}
