// Passos de construção: o servidor (Fiore) grava e a tela reproduz. Aplicar duas vezes dá o mesmo resultado.
import { findNode, insertNode, removeNode, updateNode, type PageContent, type PageNode, type PageSettings } from './model.js';

export type BuildStep =
  | { op: 'insert'; parentId: string | null; index: number; node: PageNode }
  | { op: 'replace'; node: PageNode }
  | { op: 'move'; id: string; parentId: string | null; index: number }
  | { op: 'remove'; id: string }
  | { op: 'settings'; settings: PageSettings };

export const applyStep = (content: PageContent, step: BuildStep): PageContent => {
  switch (step.op) {
    case 'insert': {
      const list = removeNode(content.nodes, step.node.id);
      return { ...content, nodes: insertNode(list, step.parentId, step.index, step.node) };
    }
    case 'replace': return { ...content, nodes: updateNode(content.nodes, step.node.id, () => step.node) };
    case 'move': {
      const item = findNode(content.nodes, step.id);
      if (!item || (step.parentId && findNode([item], step.parentId))) return content;
      return { ...content, nodes: insertNode(removeNode(content.nodes, step.id), step.parentId, step.index, item) };
    }
    case 'remove': return { ...content, nodes: removeNode(content.nodes, step.id) };
    case 'settings': return { ...content, settings: step.settings };
    default: return content;
  }
};

