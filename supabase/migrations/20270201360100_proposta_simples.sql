-- Proposta só exige valor e validade: horário prometido, pré-reserva opcional e plano de pagamento.
ALTER TABLE public.proposals ADD COLUMN IF NOT EXISTS payment_plan JSONB;
ALTER TABLE public.proposals ADD COLUMN IF NOT EXISTS event_time TEXT;
ALTER TABLE public.proposals ADD COLUMN IF NOT EXISTS hold_date BOOLEAN NOT NULL DEFAULT TRUE;

CREATE OR REPLACE FUNCTION public.f5_proposal_hold() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_hold UUID;
BEGIN
  IF NEW.status = 'active' AND NEW.hold_date AND NEW.event_date IS NOT NULL AND NEW.valid_until IS NOT NULL AND NEW.valid_until >= f5_today_br() AND NEW.venue_id IS NOT NULL THEN
    INSERT INTO event_schedules (master_id, venue_id, proposal_id, lead_id, contact_id, title, event_type, event_date, shift, guest_count,
                                 status, blocks_venue_day, notes, created_by_name)
    VALUES (NEW.master_id, NEW.venue_id, NEW.id, NEW.lead_id, NEW.contact_id, left('Pré-reserva • ' || NEW.title, 200), COALESCE(NEW.event_type, '15_anos'),
            NEW.event_date, NEW.event_shift, COALESCE(NEW.guest_count, 150), 'pre_reserva', true,
            'Proposta ' || NEW.proposal_code || ' válida até ' || to_char(NEW.valid_until, 'DD/MM/YYYY') || '.', NEW.created_by_name)
    ON CONFLICT (proposal_id) WHERE proposal_id IS NOT NULL DO UPDATE SET
      venue_id = EXCLUDED.venue_id, lead_id = EXCLUDED.lead_id, contact_id = EXCLUDED.contact_id, title = EXCLUDED.title,
      event_type = EXCLUDED.event_type, event_date = EXCLUDED.event_date, shift = EXCLUDED.shift, guest_count = EXCLUDED.guest_count,
      status = 'pre_reserva', notes = EXCLUDED.notes, updated_at = now()
    RETURNING id INTO v_hold;
    -- espelho no calendario de eventos da unidade (venue_events), com o mesmo id da pre-reserva
    INSERT INTO venue_events (id, master_id, venue_id, title, event_type, event_date, start_time, end_time, guest_count, status, blocks_venue_day, notes, created_by_name, updated_at)
    VALUES (v_hold, NEW.master_id, NEW.venue_id, left('Pré-reserva • ' || NEW.title, 200), COALESCE(NEW.event_type, '15_anos'), NEW.event_date,
            COALESCE(NULLIF(NEW.event_time, ''), CASE NEW.event_shift WHEN 'manha' THEN '09:00' WHEN 'tarde' THEN '14:00' ELSE '20:00' END), NULL, COALESCE(NEW.guest_count, 0), 'scheduled', true,
            'Pré-reserva da proposta ' || NEW.proposal_code || ' até ' || to_char(NEW.valid_until, 'DD/MM/YYYY') || '.', NEW.created_by_name, now())
    ON CONFLICT (id) DO UPDATE SET venue_id = EXCLUDED.venue_id, title = EXCLUDED.title, event_type = EXCLUDED.event_type, event_date = EXCLUDED.event_date,
      start_time = EXCLUDED.start_time, guest_count = EXCLUDED.guest_count, status = 'scheduled', notes = EXCLUDED.notes, updated_at = now();
  ELSE
    DELETE FROM venue_events WHERE master_id = NEW.master_id AND id IN (SELECT id FROM event_schedules WHERE proposal_id = NEW.id);
    UPDATE event_schedules SET status = 'cancelado', updated_at = now()
     WHERE proposal_id = NEW.id AND master_id = NEW.master_id AND status = 'pre_reserva';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.f5_proposal_hold() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_f5_proposal_hold ON public.proposals;
CREATE TRIGGER trg_f5_proposal_hold AFTER INSERT OR UPDATE OF status, event_date, event_shift, event_time, hold_date, valid_until, venue_id, title ON public.proposals
  FOR EACH ROW EXECUTE FUNCTION public.f5_proposal_hold();

