import {
  AlignLeft,
  CalendarDays,
  CircleChevronDown,
  CircleDollarSign,
  Gauge,
  Hash,
  Link2,
  Waypoints,
  ListChecks,
  Mail,
  Phone,
  SquareCheck,
  Star,
  Type,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { FieldType } from "../lib/tasks-logic";

/** Catálogo dos tipos de campo personalizado (inspirado em ClickUp e Notion). */
export const FIELD_TYPES: Array<{ type: FieldType; label: string; description: string; icon: LucideIcon; hasOptions?: boolean }> = [
  { type: "select", label: "Seleção única", description: "Escolhe uma opção de uma lista (ex.: Classificação).", icon: CircleChevronDown, hasOptions: true },
  { type: "multiselect", label: "Seleção múltipla", description: "Marca várias opções ao mesmo tempo (ex.: Canais).", icon: ListChecks, hasOptions: true },
  { type: "text", label: "Texto curto", description: "Uma linha de texto.", icon: Type },
  { type: "longtext", label: "Texto longo", description: "Vários parágrafos, observações.", icon: AlignLeft },
  { type: "number", label: "Número", description: "Quantidades e métricas.", icon: Hash },
  { type: "money", label: "Dinheiro (R$)", description: "Valores em reais.", icon: CircleDollarSign },
  { type: "checkbox", label: "Caixa de seleção", description: "Sim ou não (ex.: Aprovado).", icon: SquareCheck },
  { type: "date", label: "Data", description: "Uma data (ex.: Data de entrega final).", icon: CalendarDays },
  { type: "people", label: "Pessoas", description: "Uma ou mais pessoas do workspace.", icon: Users },
  { type: "rating", label: "Avaliação", description: "Nota em estrelas.", icon: Star },
  { type: "progress", label: "Progresso", description: "Percentual de 0 a 100%.", icon: Gauge },
  { type: "relation", label: "Vínculo com tarefas", description: "Liga esta tarefa a tarefas de outras listas do mesmo Espaço (ex.: bug → funcionalidade).", icon: Waypoints },
  { type: "email", label: "E-mail", description: "Endereço de e-mail clicável.", icon: Mail },
  { type: "phone", label: "Telefone", description: "Telefone ou WhatsApp.", icon: Phone },
  { type: "url", label: "Link (URL)", description: "Endereço de site ou arquivo.", icon: Link2 },
];

export const fieldTypeMeta = (t: FieldType) => FIELD_TYPES.find((x) => x.type === t) ?? FIELD_TYPES[0];

export const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
