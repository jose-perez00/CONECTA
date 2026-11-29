// Configuración pública del cliente Supabase.
// Sustituye estos dos valores por los de TU proyecto Supabase.
// Usa la clave publishable/anon. NUNCA coloques aquí la service_role key.
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

export const SUPABASE_URL = "PEGA_AQUI_TU_URL_DE_SUPABASE";
export const SUPABASE_ANON_KEY = "PEGA_AQUI_TU_CLAVE_PUBLICABLE";

export const isConfigured =
  SUPABASE_URL.startsWith("https://") &&
  !SUPABASE_URL.includes("PEGA_AQUI") &&
  !SUPABASE_ANON_KEY.includes("PEGA_AQUI");

export const supabase = isConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;
