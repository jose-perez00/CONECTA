// Configuración pública del cliente Supabase.
// Sustituye estos dos valores por los de TU proyecto Supabase.
// Usa la clave publishable/anon. NUNCA coloques aquí la service_role key.
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

export const SUPABASE_URL = "https://cyioggrqwsspeozbeouk.supabase.co";
export const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImN5aW9nZ3Jxd3NzcGVvemJlb3VrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU5MTMyMzcsImV4cCI6MjExMTQ4OTIzN30.U7FipbkPXMePLEWS3UbjFLgAeQyls5JQt8jKorYlfo0";

export const isConfigured =
  SUPABASE_URL.startsWith("https://") &&
  !SUPABASE_URL.includes("PEGA_AQUI") &&
  !SUPABASE_ANON_KEY.includes("PEGA_AQUI");

export const supabase = isConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;
