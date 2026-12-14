import React from 'react';
import { TriangleAlert } from 'lucide-react';
import { parsePlan } from '../../../utils/paymentPlan';

/** Nota de atencao do contrato: divergencia entre o documento e o total, para conferencia humana. */
export const PlanReviewNote: React.FC<{ terms: unknown }> = ({ terms }) => {
  const review = parsePlan(terms)?.review;
  if (!review) return null;
  return (
    <div role="alert" style={{ display: 'flex', gap: 8, border: '1px solid #B4530966', background: '#B4530914', color: '#B45309', borderRadius: 8, padding: '7px 10px', fontSize: '0.74rem', lineHeight: 1.4 }}>
      <TriangleAlert size={14} style={{ flexShrink: 0, marginTop: 2 }} />
      <span><strong>Atenção, verificar:</strong> {review}</span>
    </div>
  );
};
