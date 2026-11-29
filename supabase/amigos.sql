
-- =========================================
-- CONECTA - SISTEMA DE AMISTADES
-- =========================================

CREATE TABLE IF NOT EXISTS public.friend_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    requester_id UUID NOT NULL
      REFERENCES public.profiles(id) ON DELETE CASCADE,

    receiver_id UUID NOT NULL
      REFERENCES public.profiles(id) ON DELETE CASCADE,

    message TEXT,

    status TEXT NOT NULL DEFAULT 'pending'
      CHECK (status IN ('pending', 'accepted', 'rejected')),

    created_at TIMESTAMPTZ DEFAULT NOW(),

    updated_at TIMESTAMPTZ DEFAULT NOW(),

    CONSTRAINT no_self_friend_request
      CHECK (requester_id <> receiver_id)
);

-- Evitar solicitudes pendientes o amistades duplicadas
CREATE UNIQUE INDEX IF NOT EXISTS friend_requests_unique_pair
ON public.friend_requests (
    LEAST(requester_id, receiver_id),
    GREATEST(requester_id, receiver_id)
)
WHERE status IN ('pending', 'accepted');

-- Índices
CREATE INDEX IF NOT EXISTS friend_requests_receiver_idx
ON public.friend_requests(receiver_id, status);

CREATE INDEX IF NOT EXISTS friend_requests_requester_idx
ON public.friend_requests(requester_id, status);

-- Seguridad RLS
ALTER TABLE public.friend_requests
ENABLE ROW LEVEL SECURITY;

-- Consultar solicitudes propias
CREATE POLICY "friend_requests_read_participant"
ON public.friend_requests
FOR SELECT TO authenticated
USING (
    auth.uid() = requester_id
    OR auth.uid() = receiver_id
);

-- Enviar solicitudes
CREATE POLICY "friend_requests_create"
ON public.friend_requests
FOR INSERT TO authenticated
WITH CHECK (
    auth.uid() = requester_id
    AND requester_id <> receiver_id
    AND status = 'pending'
);

-- Aceptar o rechazar solicitudes
CREATE POLICY "friend_requests_respond"
ON public.friend_requests
FOR UPDATE TO authenticated
USING (
    auth.uid() = receiver_id
    AND status = 'pending'
)
WITH CHECK (
    auth.uid() = receiver_id
    AND status IN ('accepted', 'rejected')
);

-- Cancelar solicitudes o eliminar amistades
CREATE POLICY "friend_requests_delete"
ON public.friend_requests
FOR DELETE TO authenticated
USING (
    (auth.uid() = requester_id AND status = 'pending')
    OR
    (status = 'accepted'
      AND (
        auth.uid() = requester_id
        OR auth.uid() = receiver_id
      )
    )
);

-- Proteger los participantes y cambios de estado
CREATE OR REPLACE FUNCTION public.guard_friend_request_update()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.requester_id <> OLD.requester_id
       OR NEW.receiver_id <> OLD.receiver_id
       OR NEW.id <> OLD.id THEN
        RAISE EXCEPTION 'No se pueden cambiar los participantes';
    END IF;

    IF OLD.status <> 'pending'
       OR NEW.status NOT IN ('accepted', 'rejected') THEN
        RAISE EXCEPTION 'Cambio de estado no permitido';
    END IF;

    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_friend_request_update_trigger
ON public.friend_requests;

CREATE TRIGGER guard_friend_request_update_trigger
BEFORE UPDATE ON public.friend_requests
FOR EACH ROW
EXECUTE FUNCTION public.guard_friend_request_update();

-- Activar actualizaciones en tiempo real
DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime
    ADD TABLE public.friend_requests;
EXCEPTION
    WHEN duplicate_object THEN NULL;
    WHEN undefined_object THEN NULL;
END;
$$;
