import {
  Banknote, BarChart3, Bell, BookOpen, Briefcase, Bug, Building2, CalendarDays, CircleDollarSign, Cog, Contact, FileText, Flag, FolderClosed, Gift, Handshake,
  Headphones, Home, KeyRound, Layers, Lightbulb, List as ListGlyph, Mail, Megaphone, MessageCircle, MessagesSquare, Palette, PartyPopper, Phone, Rocket,
  ScrollText, Server, Settings, Shield, ShoppingCart, Star, Target, Ticket, Trophy, Users, Wrench, Zap, type LucideIcon,
} from "lucide-react";
import { cn } from "./cn";
import { tagColor } from "./tag-colors";

/** Ícones disponíveis para espaços, pastas e listas (chave estável gravada no banco). */
export const NODE_ICONS: Record<string, { label: string; Icon: LucideIcon }> = {
  folder: { label: "Pasta", Icon: FolderClosed },
  list: { label: "Lista", Icon: ListGlyph },
  lightbulb: { label: "Ideia", Icon: Lightbulb },
  target: { label: "Alvo", Icon: Target },
  rocket: { label: "Lançamento", Icon: Rocket },
  star: { label: "Estrela", Icon: Star },
  flag: { label: "Bandeira", Icon: Flag },
  bug: { label: "Bug", Icon: Bug },
  wrench: { label: "Correção", Icon: Wrench },
  shield: { label: "Segurança", Icon: Shield },
  key: { label: "Acesso", Icon: KeyRound },
  server: { label: "Servidor", Icon: Server },
  cog: { label: "Engrenagem", Icon: Cog },
  settings: { label: "Configurações", Icon: Settings },
  home: { label: "Início", Icon: Home },
  bell: { label: "Notificações", Icon: Bell },
  users: { label: "Equipe", Icon: Users },
  contact: { label: "Contatos", Icon: Contact },
  message: { label: "Mensagem", Icon: MessageCircle },
  messages: { label: "Conversas", Icon: MessagesSquare },
  mail: { label: "E-mail", Icon: Mail },
  phone: { label: "Telefone", Icon: Phone },
  megaphone: { label: "Comunicado", Icon: Megaphone },
  chart: { label: "Gráfico", Icon: BarChart3 },
  money: { label: "Dinheiro", Icon: Banknote },
  coins: { label: "Financeiro", Icon: CircleDollarSign },
  cart: { label: "Vendas", Icon: ShoppingCart },
  handshake: { label: "Negócio", Icon: Handshake },
  contract: { label: "Contrato", Icon: ScrollText },
  file: { label: "Documento", Icon: FileText },
  book: { label: "Livro", Icon: BookOpen },
  calendar: { label: "Agenda", Icon: CalendarDays },
  party: { label: "Festa", Icon: PartyPopper },
  gift: { label: "Presente", Icon: Gift },
  ticket: { label: "Ingresso", Icon: Ticket },
  trophy: { label: "Troféu", Icon: Trophy },
  building: { label: "Unidade", Icon: Building2 },
  briefcase: { label: "Trabalho", Icon: Briefcase },
  headphones: { label: "Suporte", Icon: Headphones },
  palette: { label: "Design", Icon: Palette },
  zap: { label: "Raio", Icon: Zap },
  layers: { label: "Camadas", Icon: Layers },
};

/** Ícone de um nó da árvore: usa o escolhido (ou o padrão) e a cor, quando houver. */
export function NodeIcon({ icon, color, fallback = "folder", size = 15, className }: { icon?: string | null; color?: string | null; fallback?: string; size?: number; className?: string }) {
  const Icon = (icon && NODE_ICONS[icon]?.Icon) || NODE_ICONS[fallback]?.Icon || FolderClosed;
  return <Icon size={size} className={cn("shrink-0", className)} style={color ? { color: tagColor(color).dot } : undefined} aria-hidden />;
}
