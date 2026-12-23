-- Aviso por e-mail quando o avatar fica pronto: a API lê os dados com o token da Gestão e registra o envio. Só admin da plataforma.
CREATE OR REPLACE FUNCTION public.platform_avatar_ready_info(p_id UUID) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN (SELECT jsonb_build_object('name', a.display_name, 'status', a.status, 'notified', a.ready_notified_at IS NOT NULL,
            'email', m.email, 'owner_name', m.name, 'account_name', s.name)
          FROM public.account_avatars a
          JOIN public.collaborators m ON m.id = a.master_id
          LEFT JOIN public.spaces s ON s.id = a.master_id
          WHERE a.id = p_id);
END $$;

CREATE OR REPLACE FUNCTION public.platform_avatar_mark_notified(p_id UUID) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  UPDATE public.account_avatars SET ready_notified_at = now() WHERE id = p_id AND ready_notified_at IS NULL;
END $$;
REVOKE ALL ON FUNCTION public.platform_avatar_ready_info(uuid), public.platform_avatar_mark_notified(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_avatar_ready_info(uuid), public.platform_avatar_mark_notified(uuid) TO authenticated;
