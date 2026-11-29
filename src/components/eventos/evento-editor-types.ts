import type { EventoDateValue } from "@/lib/eventos/datetime";
import type { EventoReferencia } from "@/lib/eventos/validation";

export type EventoOption = { id: string; nombre: string; activo?: boolean; unidad?: string | null; motivoId?: string };
export type EventoReferences = Record<EventoReferencia, EventoOption | null>;
export type EventoCatalogs = Record<EventoReferencia, EventoOption[]>;

type EventoContext = {
  id: string;
  expectedUpdatedAt: string;
  piscicultura: string;
  inicio: EventoDateValue;
  fin: EventoDateValue | null;
};

export type EventoEditorSource =
  | { mode: "nuevo"; catalogs: EventoCatalogs }
  | { mode: "cerrar" | "reabrir"; event: EventoContext }
  | { mode: "eliminar"; event: EventoContext & {
    tipo: string | null;
    subject: { label: "Parámetro" | "Motivo"; name: string } | null;
  } }
  | {
    mode: "editar";
    catalogs: EventoCatalogs;
    event: EventoContext & {
      references: EventoReferences;
      tipo: string | null;
      ocurrencias: number;
      personal: string | null;
      observacion: string | null;
      valor: string | null;
      estanques: string[];
    };
  };
