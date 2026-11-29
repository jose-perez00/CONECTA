
-- =========================================
-- CONECTA: SISTEMA DE MENSAJES PRIVADOS
-- =========================================

CREATE TABLE IF NOT EXISTS public.conversations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_one UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    user_two UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(user_one, user_two),
    CHECK (user_one <> user_two),
    CHECK (user_one < user_two)
);

CREATE TABLE IF NOT EXISTS public.messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
    sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    content TEXT,
    image_path TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    read_at TIMESTAMPTZ,
    CHECK (
        NULLIF(TRIM(content), '') IS NOT NULL
        OR image_path IS NOT NULL
    )
);

CREATE INDEX IF NOT EXISTS messages_conversation_date_idx
ON public.messages(conversation_id, created_at);

ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

-- Ver conversaciones propias
CREATE POLICY "Ver mis conversaciones"
ON public.conversations
FOR SELECT TO authenticated
USING (
    auth.uid() = user_one OR auth.uid() = user_two
);

-- Crear conversaciones propias
CREATE POLICY "Crear mis conversaciones"
ON public.conversations
FOR INSERT TO authenticated
WITH CHECK (
    auth.uid() = user_one OR auth.uid() = user_two
);

-- Ver mensajes de mis conversaciones
CREATE POLICY "Ver mensajes de mis conversaciones"
ON public.messages
FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.conversations c
        WHERE c.id = conversation_id
        AND auth.uid() IN (c.user_one, c.user_two)
    )
);

-- Enviar mensajes como usuario autenticado
CREATE POLICY "Enviar mis mensajes"
ON public.messages
FOR INSERT TO authenticated
WITH CHECK (
    sender_id = auth.uid()
    AND EXISTS (
        SELECT 1
        FROM public.conversations c
        WHERE c.id = conversation_id
        AND auth.uid() IN (c.user_one, c.user_two)
    )
);

-- Marcar mensajes recibidos como leídos
CREATE POLICY "Marcar mensajes como leidos"
ON public.messages
FOR UPDATE TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.conversations c
        WHERE c.id = conversation_id
        AND auth.uid() IN (c.user_one, c.user_two)
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1
        FROM public.conversations c
        WHERE c.id = conversation_id
        AND auth.uid() IN (c.user_one, c.user_two)
    )
);

-- Eliminar solo mensajes propios
CREATE POLICY "Eliminar mis mensajes"
ON public.messages
FOR DELETE TO authenticated
USING (sender_id = auth.uid());

-- Realtime
DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
EXCEPTION
    WHEN duplicate_object THEN NULL;
    WHEN undefined_object THEN NULL;
END $$;
